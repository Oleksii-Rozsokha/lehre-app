// What this browser keeps of his answers: the batch under way, the files of the finished ones until GitHub
// has them, and the sent ones until GitHub's listing names them. An answer is written here first.

import { GitHubError } from './github.js';
import { filesOf } from './quiz.js';

const RUN_KEY = 'lehre:quiz';
const WAITING_KEY = 'lehre:answers';
const SENT_KEY = 'lehre:sent';

/** a sent file that no listing has named for a day is let go: somebody has taken it out of the repository */
const SENT_MS = 24 * 60 * 60 * 1000;

/** A storage for one visit: the example base, or a browser that keeps nothing. */
export const memoryStorage = () => {
  const items = new Map();

  return {
    getItem: key => items.get(key) ?? null,
    setItem: (key, value) => {
      items.set(key, String(value));
    },
    removeItem: key => {
      items.delete(key);
    },
  };
};

const isRun = value =>
  value?.v === 1 && Array.isArray(value.items) && Array.isArray(value.answers) && value.answers.length < value.items.length;

const isFile = value => typeof value?.path === 'string' && typeof value.text === 'string' && Array.isArray(value.keys);

/**
 * @param {Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>} storage
 */
export const createAnswers = storage => {
  // storage that refuses (full, or switched off) is replaced for this visit, with what it held
  let kept = storage;
  let isKept = true;

  const read = key => {
    try {
      return JSON.parse(kept.getItem(key) ?? 'null');
    } catch (error) {
      return null;
    }
  };
  const write = (key, value) => {
    const put = () => (value === null ? kept.removeItem(key) : kept.setItem(key, JSON.stringify(value)));

    try {
      put();
    } catch (error) {
      const held = [RUN_KEY, WAITING_KEY, SENT_KEY].map(name => [name, read(name)]);

      kept = memoryStorage();
      isKept = false;
      held.filter(([, one]) => one !== null).forEach(([name, one]) => kept.setItem(name, JSON.stringify(one)));
      put();
    }
  };

  const filesAt = key => {
    const list = read(key);

    return Array.isArray(list) ? list.filter(isFile) : [];
  };
  const keepAt = (key, list) => write(key, list.length ? list : null);
  const files = () => filesAt(WAITING_KEY);
  const add = more => {
    // read anew before each change: another tab may have added its own
    const there = files();
    const paths = new Set(there.map(file => file.path));
    const fresh = more.filter(file => !paths.has(file.path));

    if (fresh.length) {
      write(WAITING_KEY, [...there, ...fresh]);
    }
  };

  /**
   * What lies here of a batch and is not in `run` becomes files before it is written over: a batch
   * of another repository, or the same one answered on in another tab.
   */
  const keepOther = run => {
    const there = read(RUN_KEY);
    const known = new Set(run.answers.map(({ line }) => line.id));

    if (isRun(there) && there.answers.some(({ line }) => !known.has(line.id))) {
      add(filesOf(there));
    }
  };

  return {
    /** false: the browser refused, the answers live only as long as this page is open */
    isKept: () => isKept,

    /** The batch under way for this repository, or null. */
    run: to => {
      const run = read(RUN_KEY);

      return isRun(run) && run.to === to ? run : null;
    },

    /** Keeps the batch after a start or an answer. */
    saveRun: run => {
      keepOther(run);
      write(RUN_KEY, run);
    },

    /** The batch is over: its files wait for sending, then the batch itself goes. */
    finishRun: run => {
      keepOther(run);
      add(filesOf(run));
      write(RUN_KEY, null);
    },

    /** The files meant for this repository that GitHub does not have yet, the oldest first. */
    waiting: to => files().filter(file => file.to === to),

    /** Every unsent answer in this browser, whatever repository it is meant for. */
    countAll: () => files().reduce((sum, file) => sum + file.keys.length, 0) + (read(RUN_KEY)?.answers?.length ?? 0),

    /** GitHub has the file: it waits no more, and is kept beside until a listing names it. */
    settle: path => {
      const there = files();
      const sent = filesAt(SENT_KEY);

      // out of the one list first: a full storage has room for it in the other one then
      keepAt(WAITING_KEY, there.filter(file => file.path !== path));
      keepAt(SENT_KEY, [
        ...sent,
        ...there.filter(file => file.path === path && !sent.some(one => one.path === path)).map(file => ({ ...file, at: Date.now() })),
      ]);
    },

    /** The files GitHub has said yes to and its listing may not name yet. */
    sent: to => filesAt(SENT_KEY).filter(file => file.to === to),

    /** Lets go of the sent files a listing names (`isNamed`), and of those it has had a day to name; with no listing, of all. */
    forgetSent: (to = null, isNamed = () => true) => {
      const there = filesAt(SENT_KEY);
      const left = to === null ? [] : there.filter(file => !(file.to === to && isNamed(file.path)) && Date.now() - file.at < SENT_MS);

      if (left.length < there.length) {
        keepAt(SENT_KEY, left);
      }
    },
  };
};

const isKind = (error, kind) => error instanceof GitHubError && error.kind === kind;

/**
 * Sends the waiting files of one repository, the oldest first, one after another (each is a commit).
 * A file leaves the browser only when GitHub has it. Returns null, or the error that stopped it.
 * A create that is refused (422) may mean that the reply to an earlier sending was lost: the file is
 * read, and the same text there counts as sent. Another text, or no file, is that one file's trouble:
 * it stays here, its error is returned, and the files after it still go.
 * @param {{ source: import('./base.js').Source, answers: ReturnType<typeof createAnswers>, to: string,
 *   onSent?: (file: { path: string, keys: string[], text: string, sha: string | null }) => void }} options sha: as
 *   GitHub names the new file, null when it was there already
 */
export const sendWaiting = async ({ source, answers, to, onSent = () => {} }) => {
  const refused = new Set();
  let trouble = null;

  for (;;) {
    // looked up anew each time: a quiz may end while an earlier one is on its way
    const file = answers.waiting(to).find(one => !refused.has(one.path));

    if (!file) {
      return trouble;
    }

    let sha = null;

    try {
      sha = (await source.create(file.path, file.text, `answers: ${file.keys.length}`))?.sha ?? null;
    } catch (error) {
      if (!isKind(error, 'exists')) {
        return error;
      }

      let there = null;

      try {
        there = await source.text(file.path);
      } catch (unread) {
        if (!isKind(unread, 'missing')) {
          return unread;
        }
      }

      if (there !== file.text) {
        refused.add(file.path);
        trouble ??= there === null ? error : new GitHubError('differs', `${file.path}: another text is there`);
        continue;
      }
    }

    answers.settle(file.path);
    onSent({ ...file, sha });
  }
};

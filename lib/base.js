// The base as the page holds it, and the two places it can be read from: the private repository
// on GitHub, or a folder beside the page (the example base of invented words).
// The files and their forms: vocabulary.json, instructions.json, lektion.json, books/<book>.json (the
// words a book prints), days/<day>.json, grading.json (his switches), grammar/<book>.md, and what this page itself adds:
// answers/<day>/<quiz>.jsonl, which the PC moves to taken/ when it has taken it in. Only vocabulary.json must be there; the rest may
// come later.

import { bookIdOf, parseBook } from './course.js';
import { GitHubError } from './github.js';
import { parseGrading } from './grading.js';
import { parseWords } from './words.js';

/** @typedef {{ json: (path: string) => Promise<any>, text: (path: string) => Promise<string>, names: (folder: string) => Promise<string[]>, folders: (folder: string) => Promise<{ name: string, sha?: string }[]>, create?: (path: string, text: string, message: string) => Promise<any> }} Source
 * folders: the folders inside one; a folder's sha stays the same as long as nothing in it changes
 * create: a new file, never over an old one; a source without it only reads (the example base) */

/** @returns {Source} */
export const githubSource = client => ({
  json: async path => (await client.readJson(path)).value,
  text: async path => (await client.readText(path)).text,
  names: async folder =>
    (await client.list(folder)).filter(item => item.type === 'file').map(item => item.name),
  folders: async folder =>
    (await client.list(folder)).filter(item => item.type === 'dir').map(({ name, sha }) => ({ name, sha })),
  create: client.create,
});

/**
 * A folder served beside the page. It cannot be listed, so each of its folders carries an
 * index.json: the names of its files.
 * @returns {Source}
 */
export const folderSource = (root, fetcher = globalThis.fetch) => {
  const text = async path => {
    let response;

    try {
      response = await fetcher(`${root}/${path}`, { cache: 'no-store' });
    } catch (error) {
      throw new GitHubError('network', String(error), { url: `${root}/${path}` });
    }

    if (!response.ok) {
      throw new GitHubError(
        response.status === 404 ? 'missing' : 'refused',
        `${path}: HTTP ${response.status}`,
        { url: `${root}/${path}`, status: response.status },
      );
    }

    return response.text();
  };
  const json = async path => {
    const body = await text(path);

    try {
      return JSON.parse(body);
    } catch (error) {
      throw new GitHubError('unreadable', `${path} is not JSON: ${error.message}`, { path });
    }
  };

  return {
    text,
    json,
    folders: async () => [],
    names: async folder => {
      try {
        return await json(`${folder}/index.json`);
      } catch (error) {
        if (error.kind === 'missing') {
          return [];
        }

        throw error;
      }
    },
  };
};

/** A file that may not be there yet gives `fallback`; any other failure stays a failure. */
const optional = async (reading, fallback) => {
  try {
    return await reading;
  } catch (error) {
    if (error instanceof GitHubError && error.kind === 'missing') {
      return fallback;
    }

    throw error;
  }
};

const unreadable = message => new GitHubError('unreadable', message);

const checked = (parse, raw, name) => {
  try {
    return parse(raw, name);
  } catch (error) {
    throw unreadable(error.message);
  }
};

const DAY_FILE = /^\d{4}-\d{2}-\d{2}\.json$/;

const keysOf = text =>
  text.split('\n').flatMap(line => {
    try {
      const { key } = JSON.parse(line);

      return typeof key === 'string' ? [key] : [];
    } catch (error) {
      // the end of the file, or a broken line: that one is the PC's to report
      return [];
    }
  });

const pathsIn = async (source, folder) =>
  (await source.names(folder)).filter(name => name.endsWith('.jsonl')).map(name => `${folder}/${name}`);

/** { path: keys }; `known` gives the keys of a file that need not be read */
const readKeys = async (source, paths, known) =>
  Object.fromEntries(
    await Promise.all(
      paths.map(async path => [path, known(path) ?? keysOf(await optional(source.text(path), ''))]),
    ),
  );

/**
 * The words already answered whose marks the PC has not set yet: { path: keys } of the files in
 * answers/. A file there never changes, so one read before (`seen`) is not read again; one the PC
 * has taken meanwhile is gone, and its words may be asked anew.
 */
export const loadAnswered = async (source, seen = {}) => {
  const days = await source.folders('answers');
  const paths = (await Promise.all(days.map(({ name }) => pathsIn(source, `answers/${name}`)))).flat();

  return readKeys(source, paths, path => seen[path]);
};

/**
 * The keys of the answers the PC has taken in: { days: { day: sha }, files: { path: keys } }. A load
 * asks for one listing, taken/ itself: a day whose sha is the one of the last load (`before`) is not
 * looked into again, and a file that came from answers/ keeps its name there, so what this browser
 * read or wrote (`seen`) is not read a second time.
 */
export const loadTaken = async (source, before = { days: {}, files: {} }, seen = {}) => {
  const days = await source.folders('taken');
  const isSame = ({ name, sha }) => Boolean(sha) && before.days[name] === sha;
  const kept = Object.entries(before.files).filter(([path]) => days.some(day => isSame(day) && path.startsWith(`taken/${day.name}/`)));
  const paths = (
    await Promise.all(days.filter(day => !isSame(day)).map(({ name }) => pathsIn(source, `taken/${name}`)))
  ).flat();
  const read = await readKeys(source, paths, path => before.files[path] ?? seen[path.replace(/^taken/, 'answers')]);

  return {
    days: Object.fromEntries(days.map(({ name, sha }) => [name, sha ?? ''])),
    files: { ...Object.fromEntries(kept), ...read },
  };
};

/**
 * The books' lists: { books: [{ id, lektionen }], booksProblem }. A list that is there and cannot be used
 * is said, and all the rest still shows: the page does not stand or fall with it.
 */
const loadBooks = async source => {
  const names = (await source.names('books')).filter(bookIdOf).sort();
  const read = await Promise.all(
    names.map(async name => {
      const text = await source.text(`books/${name}`);

      try {
        return { id: bookIdOf(name), lektionen: parseBook(JSON.parse(text), `books/${name}`) };
      } catch (error) {
        return new Error(error.message.startsWith('books/') ? error.message : `books/${name}: ${error.message}`);
      }
    }),
  );

  return {
    books: read.filter(one => !(one instanceof Error)),
    booksProblem: read.filter(one => one instanceof Error).map(one => one.message).join('\n') || null,
  };
};

/**
 * Everything the first screen needs, read at once. The day files and the grammar texts are read
 * when he opens them (loadDay, loadGrammar).
 * @param {Source} source
 * @param {{ answered?: Record<string, string[]>, taken?: object }} [before] what an earlier load gave
 */
export const loadBase = async (source, before = null) => {
  // answers/ first: a file moved to taken/ meanwhile is then seen in both, never in neither
  const loadMarksToCome = async () => {
    const answered = await loadAnswered(source, before?.answered);

    return { answered, taken: await loadTaken(source, before?.taken, { ...before?.answered, ...answered }) };
  };
  const [vocabulary, instructions, lektion, books, grading, days, grammar, drafts, toCome] = await Promise.all([
    source.json('vocabulary.json'),
    optional(source.json('instructions.json'), []),
    optional(source.json('lektion.json'), { v: 1, words: {} }),
    loadBooks(source),
    optional(source.text('grading.json'), undefined),
    source.names('days'),
    source.names('grammar'),
    source.names('grammar-draft'),
    loadMarksToCome(),
  ]);

  if (!lektion || typeof lektion !== 'object' || typeof lektion.words !== 'object' || !lektion.words) {
    throw unreadable('lektion.json: no «words»');
  }

  const switches = parseGrading(grading);

  return {
    words: checked(parseWords, vocabulary, 'vocabulary.json'),
    instructions: checked(parseWords, instructions, 'instructions.json'),
    lektion,
    ...books,
    /** his switches; null = there is no grading, and the quiz says why: never a default in its place */
    grading: switches instanceof Error ? null : switches,
    gradingProblem: switches instanceof Error ? switches.message : null,
    /** answered = { path: keys } of the answers the PC has not taken in · taken = of those it has */
    ...toCome,
    /** the newest day first */
    days: days.filter(name => DAY_FILE.test(name)).sort().reverse(),
    grammar: grammar.filter(name => name.endsWith('.md')).sort(),
    /** the books of grammar-draft/: written, not checked by a teacher yet */
    grammarDraft: drafts.filter(name => name.endsWith('.md')).sort(),
  };
};

/** The keys of one day file (days/2031-03-09.json). */
export const loadDay = async (source, name) => {
  const keys = await source.json(`days/${name}`);

  if (!Array.isArray(keys) || keys.some(key => typeof key !== 'string')) {
    throw unreadable(`days/${name}: not a list of keys`);
  }

  return keys;
};

export const loadGrammar = (source, name, draft = false) =>
  source.text(`${draft ? 'grammar-draft' : 'grammar'}/${name}`);

// --- the copy kept in the browser ---------------------------------------------------------

const CACHE_KEY = 'lehre:base';
/** 2 = with the grading and the answers; a copy of an older form is not read */
const CACHE_VERSION = 2;

/** Keeps the base for the next visit and for a visit with no network. A full storage is no failure. */
export const saveCache = (storage, base) => {
  try {
    storage.setItem(CACHE_KEY, JSON.stringify({ v: CACHE_VERSION, base }));

    return true;
  } catch (error) {
    return false;
  }
};

/** The kept base, or null: none kept, storage refused, or a copy of another form. */
export const readCache = storage => {
  try {
    const kept = JSON.parse(storage.getItem(CACHE_KEY) ?? 'null');

    if (kept?.v !== CACHE_VERSION || !Array.isArray(kept.base?.words)) {
      return null;
    }

    return kept.base;
  } catch (error) {
    return null;
  }
};

export const dropCache = storage => {
  try {
    storage.removeItem(CACHE_KEY);
  } catch (error) {
    // nothing kept, nothing to drop
  }
};

// The page: where the base comes from, which screen is open, and the menu. The screens are in
// views/; the rules they show are in lib/.

import { createAnswers, memoryStorage, sendWaiting } from '../lib/answers.js';
import { dropCache, folderSource, githubSource, isListed, loadBase, readCache, saveCache, withFile } from '../lib/base.js';
import { createChoice } from '../lib/choice.js';
import { courseOf, currentBook } from '../lib/course.js';
import { createClient } from '../lib/github.js';
import { localDay, localTime } from '../lib/grading.js';
import { markSource } from '../lib/mark-source.js';
import { createSpeech } from '../lib/speech.js';
import { dayLabel } from '../lib/words.js';
import { listenForDrags } from './drag.js';
import { levelCard } from './picker.js';
import { forgetKey, readSettings, writeSettings } from './settings.js';
import { errorTile, h, keepChosenInView, placeNodes, problemTile } from './ui.js';
import { grammarView } from './views/grammar.js';
import { progressView } from './views/progress.js';
import { freshQuizView, quizView } from './views/quiz.js';
import { settingsView } from './views/settings.js';
import { freshWordsView, wordsView } from './views/words.js';

const MENU = [
  { id: 'woerter', sign: 'Aa', label: 'Wörterbuch', view: wordsView, needsMarks: true },
  { id: 'quiz', sign: '?', label: 'Quiz', view: quizView, needsMarks: true },
  { id: 'grammatik', sign: '§', label: 'Grammatik', view: grammarView },
  { id: 'fortschritt', sign: '%', label: 'Fortschritt', view: progressView, needsMarks: true },
  { id: 'einstellungen', sign: '···', label: 'Einstellungen', view: settingsView },
];

/** A browser may refuse storage altogether; the page then works for this visit only. */
const storage = (() => {
  try {
    return window.localStorage;
  } catch (error) {
    return {
      getItem: () => null,
      // said aloud: his answers then live in memory, and the quiz warns him (lib/answers.js)
      setItem: () => {
        throw error;
      },
      removeItem: () => {},
    };
  }
})();

/** level, book, Lektion: one choice for the Wörterbuch, the Quiz and the Grammatik, kept in this browser */
const choice = createChoice(storage);

/** a German voice of this device, or why there is none */
const speech = createSpeech(window.speechSynthesis, () => render());

const freshMemo = () => ({
  words: freshWordsView(),
  quiz: freshQuizView(),
  days: new Map(),
  grammar: new Map(),
  /** the answers to the example base: gone with it, never among his */
  exampleAnswers: createAnswers(memoryStorage()),
  /** and so is what he picks in it: its books are not his */
  exampleChoice: createChoice(memoryStorage()),
  /** { base, levels, card, current }: the books of the base on the screen, and their level card */
  shelf: null,
  /** the level has just changed: its books slide in once */
  isLevelFresh: false,
  /** { base, own, day, marks, marked }: the marks as last counted, and the base with them */
  counted: null,
});

/** his answers, kept in this browser until GitHub has them */
const answers = createAnswers(storage);

const app = {
  settings: readSettings(),
  /** setup (nothing to read from) · loading · ready · error */
  status: 'setup',
  source: null,
  base: null,
  /** the base on the screen is the copy kept from an earlier visit */
  stale: false,
  error: null,
  /** one line for the settings screen: what the last save did */
  notice: null,
  menuOpen: false,
  memo: freshMemo(),
  /** his answers are on their way to GitHub */
  sending: false,
  /** why the last sending stopped, or null */
  sendError: null,
  /** when the base was last read whole (Date.now) */
  loadedAt: 0,
  /** every load has a number: an answer that comes after a newer load began is dropped */
  run: 0,
};

/** the repository his answers are meant for; GitHub takes a name in any case */
const target = () => (app.settings.demo ? 'example' : `${app.settings.owner}/${app.settings.repo}`.toLowerCase());

const routeOf = () => {
  const parts = location.hash
    .replace(/^#\/?/, '')
    .split('/')
    .map(part => {
      try {
        return decodeURIComponent(part);
      } catch (error) {
        return part;
      }
    });

  return MENU.some(item => item.id === parts[0]) ? parts : ['woerter'];
};

const load = async () => {
  const run = (app.run += 1);

  app.status = 'loading';
  render();

  try {
    const base = await loadBase(app.source, app.base);

    if (run !== app.run) {
      return;
    }

    app.base = base;
    app.loadedAt = Date.now();
    app.stale = false;
    app.status = 'ready';
    app.error = null;

    if (!app.settings.demo) {
      // GitHub's listing may be older than its own «yes» to a file: until it names the file, the page counts its own
      answers.forgetSent(target(), path => isListed(base, path));
      saveCache(storage, base);
      // what an earlier visit left
      send();
    }
  } catch (error) {
    if (run !== app.run) {
      return;
    }

    app.status = 'error';
    app.error = error;
  }

  render();
};

/** Sends his waiting answers; what cannot go now stays in the browser for the next time. */
const send = async () => {
  const { source, memo } = app;
  const to = target();

  if (app.sending || !source?.create || !answers.waiting(to).length) {
    return;
  }

  app.sending = true;
  app.sendError = null;
  render();

  const error = await sendWaiting({
    source,
    answers,
    to,
    onSent: ({ path, text, sha }) => {
      // another connection may have come meanwhile: its copy of the base is not this one's
      if (memo === app.memo && app.base) {
        app.base = withFile(app.base, path, { text, sha });
        saveCache(storage, app.base);
      }
    },
  });

  app.sending = false;

  if (memo !== app.memo) {
    send();

    return;
  }

  app.sendError = error;
  render();
};

/** Chooses where the base comes from by the settings, shows the kept copy at once, then reads anew. */
const connect = () => {
  const { token, owner, repo, demo } = app.settings;

  app.run += 1;
  app.error = null;
  app.base = null;
  app.stale = false;
  app.memo = freshMemo();
  app.sendError = null;

  if (demo) {
    app.source = folderSource('demo');
  } else if (token && owner) {
    app.source = githubSource(createClient({ token, owner, repo }));
    app.base = readCache(storage);
    app.stale = Boolean(app.base);
  } else {
    app.source = null;
    app.status = 'setup';
    render();

    return;
  }

  load();
};

const actions = {
  reload: load,
  send,
  connect: ({ owner, repo, token }) => {
    const refused = writeSettings({ owner, repo, token, demo: false });

    // another account or key: the copy kept from the old one must not show under the new
    dropCache(storage);
    app.settings = { ...readSettings(), ...(refused ? { owner, repo, token, demo: false } : {}) };
    app.notice = refused ? `Der Browser speichert den Schlüssel nicht: ${refused}` : null;

    if (!app.settings.token || !app.settings.owner) {
      app.notice = 'Es fehlt das Konto oder der Schlüssel.';
    }

    connect();
  },
  forget: () => {
    const refused = forgetKey();
    const unsent = answers.countAll();

    dropCache(storage);
    // they are on GitHub, and they are words of his
    answers.forgetSent();
    app.settings = readSettings();
    app.notice = refused
      ? `Der Browser hat den Schlüssel nicht gelöscht: ${refused}`
      : 'Der Schlüssel ist aus diesem Browser gelöscht.' +
        // his work is not the key: it stays, and he is told
        (unsent ? ` Noch nicht gesendete Antworten: ${unsent}. Sie bleiben hier und gehen los, wenn du wieder einen Schlüssel einträgst.` : '');
    connect();
  },
  setTheme: theme => {
    writeSettings({ theme });
    app.settings = { ...app.settings, theme };

    if (theme) {
      document.documentElement.dataset.theme = theme;
    } else {
      delete document.documentElement.dataset.theme;
    }

    render();
  },
  setDemo: on => {
    writeSettings({ demo: on });
    app.settings = { ...app.settings, demo: on };
    app.notice = null;
    connect();

    if (on) {
      location.hash = '#/woerter';
    }
  },
};

const renderRail = current => {
  const rail = document.getElementById('rail');

  rail.className = `rail${app.menuOpen ? ' rail--open' : ''}`;
  rail.replaceChildren(
    h(
      'button',
      {
        type: 'button',
        class: 'rail__toggle',
        'aria-label': 'Deutsch. Menü',
        'aria-expanded': String(app.menuOpen),
        onclick: () => {
          app.menuOpen = !app.menuOpen;
          renderRail(routeOf()[0]);
        },
      },
      'De',
    ),
    ...MENU.map(item =>
      h(
        'a',
        {
          class: 'rail__item',
          href: `#/${item.id}`,
          'aria-current': item.id === current ? 'page' : null,
          onclick: () => {
            app.menuOpen = false;
            renderRail(item.id);
          },
        },
        h('span', { class: 'rail__sign', 'aria-hidden': 'true' }, item.sign),
        h('span', {}, item.label),
      ),
    ),
  );
};

/**
 * The marks as they stand now (lib/mark-source.js) and the base with them, what every screen gets:
 * counted anew only when the base, his own answers or the day have changed.
 */
const countedNow = kept => {
  const { base, memo } = app;
  const own = [...kept.sent(target()), ...kept.waiting(target())];
  const paths = own.map(({ path }) => path).join();
  const day = localDay(new Date());

  if (memo.counted?.base !== base || memo.counted.paths !== paths || memo.counted.day !== day) {
    const marks = markSource({ base, own, day });
    const marked = list => list.map(entry => ({ ...entry, mark: marks.of(entry) }));

    memo.counted = {
      base,
      paths,
      day,
      marks,
      marked: {
        ...base,
        words: marked(base.words),
        instructions: marked(base.instructions),
        grading: marks.grading,
        gradingProblem: marks.gradingProblem,
        markOf: marks.of,
      },
    };
  }

  return memo.counted;
};

/**
 * The books of the base on the screen, put together once for each state of the marks; the level card
 * lives as long as the levels are the same.
 */
const shelfOf = (base, kept) => {
  const { memo } = app;

  if (memo.shelf?.base !== base) {
    const levels = courseOf(base);
    const sightOf = list => JSON.stringify(list.map(one => [one.level, one.books.length]));
    const isSame = Boolean(memo.shelf) && sightOf(memo.shelf.levels) === sightOf(levels);
    const card = isSame
      ? memo.shelf.card
      : levelCard({
          levels,
          onPick: level => {
            kept.pickLevel(level);
            // from his whole database back to the books
            memo.words.mine = null;
            memo.isLevelFresh = true;

            const [screen, book] = routeOf();

            // the address still names a book of the level he has left
            if (screen === 'grammatik' && book) {
              location.hash = '#/grammatik';
            } else {
              render();
            }
          },
        });

    memo.shelf = { base, levels, card, current: currentBook(levels) };
  }

  return memo.shelf;
};

/** «Stand von 14:05», «Stand von 13.12, 21:40»: when the base on the screen was read, after a later reading failed. */
const readAt = () => {
  const then = new Date(app.loadedAt);
  const day = localDay(then);

  return `Stand von ${day === localDay(new Date()) ? '' : `${dayLabel(day)}, `}${localTime(then).slice(0, 5)}`;
};

/** What stands in place of a screen while there is no base to show. */
const gate = title => {
  const head = h('h1', { class: 'title' }, title);

  if (app.status === 'loading') {
    return [head, h('section', { class: 'tile' }, h('p', { class: 'muted', role: 'status' }, 'Lade …'))];
  }

  if (app.status === 'error') {
    return [head, errorTile(app.error, { onRetry: load })];
  }

  return [
    head,
    h(
      'section',
      { class: 'tile' },
      h('h2', { class: 'tile__title' }, 'Noch keine Verbindung'),
      h(
        'p',
        {},
        'Trag in den Einstellungen dein GitHub-Konto und den Schlüssel ein. Oder sieh dir zuerst ein Beispiel mit erfundenen Wörtern an.',
      ),
      h(
        'div',
        { class: 'row' },
        h('a', { class: 'btn', href: '#/einstellungen' }, 'Einstellungen'),
        h('button', { type: 'button', class: 'btn btn--ghost', onclick: () => actions.setDemo(true) }, 'Beispiel ansehen'),
      ),
    ),
  ];
};

function render() {
  const route = routeOf();
  const item = MENU.find(one => one.id === route[0]);
  const kept = app.settings.demo ? app.memo.exampleAnswers : answers;
  const picked = app.settings.demo ? app.memo.exampleChoice : choice;
  const { marks, marked: base } = app.base ? countedNow(kept) : { marks: null, marked: null };
  const context = {
    app,
    actions,
    base,
    marks,
    source: app.source,
    memo: app.memo,
    route,
    rerender: render,
    answers: kept,
    choice: picked,
    speech,
    shelf: base && shelfOf(base, picked),
    to: target(),
  };
  let nodes;

  if (item.id === 'einstellungen') {
    nodes = item.view(context);
  } else if (!app.base) {
    nodes = gate(item.label);
  } else {
    nodes = [
      app.settings.demo
        ? h(
            'p',
            { class: 'banner' },
            'Beispiel mit erfundenen Wörtern.',
            h('button', { type: 'button', class: 'btn', onclick: () => actions.setDemo(false) }, 'Beenden'),
          )
        : null,
      app.stale && app.status === 'loading' ? h('p', { class: 'muted small', role: 'status' }, 'Aktualisiere …') : null,
      app.stale && app.status === 'error'
        ? [h('p', { class: 'banner' }, 'Du siehst den Stand vom letzten Besuch.'), errorTile(app.error, { onRetry: load })]
        : null,
      // a quiet reading has failed (the settings say why); not over a question: the row would push the field down
      !app.stale && app.status === 'error' && !(item.id === 'quiz' && app.memo.quiz.screen)
        ? h('p', { class: 'muted small', role: 'status' }, readAt())
        : null,
      marks.problem && item.needsMarks
        ? [
            h('h1', { class: 'title' }, item.label),
            problemTile(
              'Die Noten sind nicht lesbar',
              'Solange eine Datei fehlt oder nicht lesbar ist, zeigt die Seite keine Wörter: ihre Noten wären falsch. Deine Antworten sind nicht verloren.',
              marks.problem,
              { onRetry: load },
            ),
          ]
        : item.view(context),
    ];
  }

  const main = document.getElementById('main');
  // the screen is built anew: what he was typing into keeps the focus and the caret
  const active = document.activeElement;
  const typing = active?.id ? { id: active.id, start: active.selectionStart, end: active.selectionEnd } : null;

  renderRail(item.id);
  document.title = `${item.label} · Deutsch`;

  const shown = nodes.flat(Infinity).filter(node => node !== null && node !== undefined && node !== false);

  placeNodes(main, shown);
  keepChosenInView(main);

  if (context.shelf && shown.includes(context.shelf.card.node)) {
    context.shelf.card.place(picked.of(context.shelf.levels)?.level);
    app.memo.isLevelFresh = false;
  }

  const again = typing ? document.getElementById(typing.id) : null;

  // also when the node is the same one: taken out and put back, it has lost the focus
  if (again && again !== document.activeElement) {
    again.focus();

    try {
      again.setSelectionRange(typing.start, typing.end);
    } catch (error) {
      // a checkbox has no caret
    }
  }
}

listenForDrags(document, (row, shift) => {
  const card = app.memo.shelf?.card;

  if (row === card?.strip) {
    card.drop(shift);
  }
});

window.addEventListener('hashchange', () => {
  app.menuOpen = false;
  window.scrollTo(0, 0);
  render();
});

/** a base older than this is read again when he comes back to the page */
const OLD_MS = 60 * 60 * 1000;

// the page may stay open for days on a phone: back on the screen or back on the net, it sends, and
// it reads the base again, quietly (the old one stays on the screen, also when the reading fails)
window.addEventListener('online', send);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') {
    return;
  }

  send();
  // a voice may have been loaded meanwhile, in the device's own settings
  speech.look();

  if (app.source && !app.settings.demo && app.status !== 'loading' && Date.now() - app.loadedAt > OLD_MS) {
    load();
  }
});

connect();

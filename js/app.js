// The page: where the base comes from, which screen is open, and the menu. The screens are in
// views/; the rules they show are in lib/.

import { dropCache, folderSource, githubSource, loadBase, readCache, saveCache } from '../lib/base.js';
import { createClient } from '../lib/github.js';
import { forgetKey, readSettings, writeSettings } from './settings.js';
import { errorTile, h, keepChosenInView } from './ui.js';
import { grammarView } from './views/grammar.js';
import { progressView } from './views/progress.js';
import { settingsView } from './views/settings.js';
import { freshWordsView, wordsView } from './views/words.js';

const MENU = [
  { id: 'woerter', sign: 'Aa', label: 'Wörterbuch', view: wordsView },
  { id: 'grammatik', sign: '§', label: 'Grammatik', view: grammarView },
  { id: 'fortschritt', sign: '%', label: 'Fortschritt', view: progressView },
  { id: 'einstellungen', sign: '···', label: 'Einstellungen', view: settingsView },
];

/** A browser may refuse storage altogether; the page then works for this visit only. */
const storage = (() => {
  try {
    return window.localStorage;
  } catch (error) {
    return { getItem: () => null, setItem: () => {}, removeItem: () => {} };
  }
})();

const freshMemo = () => ({ words: freshWordsView(), days: new Map(), grammar: new Map() });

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
  /** every load has a number: an answer that comes after a newer load began is dropped */
  run: 0,
};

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
    const base = await loadBase(app.source);

    if (run !== app.run) {
      return;
    }

    app.base = base;
    app.stale = false;
    app.status = 'ready';
    app.error = null;

    if (!app.settings.demo) {
      saveCache(storage, base);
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

/** Chooses where the base comes from by the settings, shows the kept copy at once, then reads anew. */
const connect = () => {
  const { token, owner, repo, demo } = app.settings;

  app.run += 1;
  app.error = null;
  app.base = null;
  app.stale = false;
  app.memo = freshMemo();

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

    dropCache(storage);
    app.settings = readSettings();
    app.notice = refused
      ? `Der Browser hat den Schlüssel nicht gelöscht: ${refused}`
      : 'Der Schlüssel ist aus diesem Browser gelöscht.';
    connect();
  },
  rememberBook: name => {
    writeSettings({ grammarBook: name });
    app.settings = { ...app.settings, grammarBook: name };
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
  const context = { app, actions, base: app.base, source: app.source, memo: app.memo, route, rerender: render };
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
      item.view(context),
    ];
  }

  const main = document.getElementById('main');
  // the screen is built anew: what he was typing into keeps the focus and the caret
  const active = document.activeElement;
  const typing = active?.id ? { id: active.id, start: active.selectionStart, end: active.selectionEnd } : null;

  renderRail(item.id);
  document.title = `${item.label} · Deutsch`;
  main.replaceChildren(...nodes.flat(Infinity).filter(node => node !== null && node !== undefined && node !== false));
  keepChosenInView(main);

  const again = typing ? document.getElementById(typing.id) : null;

  if (again && again !== active) {
    again.focus();

    try {
      again.setSelectionRange(typing.start, typing.end);
    } catch (error) {
      // a checkbox has no caret
    }
  }
}

window.addEventListener('hashchange', () => {
  app.menuOpen = false;
  window.scrollTo(0, 0);
  render();
});

connect();

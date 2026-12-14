// «Einstellungen»: whose repository the page reads and with which key, the theme, the example
// base, and the way to take the key out of this browser.

import { parseRepo } from '../../lib/github.js';
import { soundTile } from '../sound.js';
import { errorTile, h } from '../ui.js';

/** the «delete the key» block asks twice; the second step shows only after the first tap */
let asking = false;
/**
 * What he typed into a field and has not saved: the screen is built anew at any time (a theme
 * tap, a load that ends while he types), and the fields are then filled from here.
 */
const draft = {};
let showing = false;

export const settingsView = ({ app, actions, rerender, speech }) => {
  const { settings } = app;
  const field = (id, label, value, extra = {}) => {
    const input = h('input', {
      class: 'field__input',
      id,
      type: 'text',
      autocomplete: 'off',
      autocapitalize: 'off',
      autocorrect: 'off',
      spellcheck: 'false',
      value: draft[id] ?? value,
      ...extra,
      oninput: () => {
        draft[id] = input.value;
      },
    });

    return { input, node: h('div', { class: 'field' }, h('label', { class: 'field__label', for: id }, label), input) };
  };
  const owner = field('owner', 'GitHub-Konto (Name)', settings.owner, { placeholder: 'dein-konto' });
  const repo = field('repo', 'Repository', settings.repo);
  const token = field('token', 'Schlüssel (Token)', settings.token, { type: showing ? 'text' : 'password' });
  const show = h('input', {
    type: 'checkbox',
    id: 'show',
    checked: showing,
    onchange: () => {
      showing = show.checked;
      token.input.type = showing ? 'text' : 'password';
    },
  });
  const save = () => {
    // «konto/repository» or the whole address pasted into the first field fills both
    const pasted = parseRepo(owner.input.value);
    const typed = {
      owner: pasted ? pasted.owner : owner.input.value,
      repo: pasted ? pasted.repo : repo.input.value,
      token: token.input.value,
    };

    // saved: the fields show the kept values again
    for (const id of Object.keys(draft)) {
      delete draft[id];
    }

    actions.connect(typed);
  };
  const connected = app.status === 'ready' && !settings.demo && app.base;
  const stateLine =
    app.notice ??
    (settings.demo
      ? 'Gerade siehst du das Beispiel, nicht deine Datenbank.'
      : connected
        ? `Verbunden · ${app.base.words.length} Wörter geladen.`
        : app.status === 'loading'
          ? 'Verbinde …'
          : app.status === 'error'
            ? null
            : 'Noch nicht verbunden.');
  const themePart = (theme, label) =>
    h(
      'button',
      {
        type: 'button',
        class: `seg__part${settings.theme === theme ? ' seg__part--on' : ''}`,
        'aria-pressed': String(settings.theme === theme),
        onclick: () => actions.setTheme(theme),
      },
      label,
    );

  return [
    h('h1', { class: 'title' }, 'Einstellungen'),
    h(
      'form',
      {
        class: 'tile',
        onsubmit: event => {
          event.preventDefault();
          save();
        },
      },
      h('h2', { class: 'tile__title' }, 'Verbindung zur Datenbank'),
      h(
        'p',
        { class: 'muted' },
        'Die Seite liest dein privates Repository auf GitHub. Der Schlüssel bleibt in diesem Browser.',
      ),
      owner.node,
      repo.node,
      token.node,
      h('label', { class: 'check', for: 'show' }, show, 'Schlüssel zeigen'),
      h('div', { class: 'row' }, h('button', { type: 'submit', class: 'btn' }, 'Speichern und verbinden')),
      stateLine ? h('p', { role: 'status' }, stateLine) : null,
      h('p', { class: 'small' }, h('a', { href: 'probe/' }, 'Verbindung einzeln prüfen (Probe)')),
    ),
    app.status === 'error' && !settings.demo ? errorTile(app.error, { onRetry: actions.reload }) : null,
    h(
      'section',
      { class: 'tile' },
      h('h2', { class: 'tile__title' }, 'Aussehen'),
      h(
        'div',
        { class: 'seg', role: 'group', 'aria-label': 'Farben' },
        themePart('', 'System'),
        themePart('light', 'Hell'),
        themePart('dark', 'Dunkel'),
      ),
    ),
    soundTile(speech),
    h(
      'section',
      { class: 'tile' },
      h('h2', { class: 'tile__title' }, 'Beispiel'),
      h('p', { class: 'muted' }, 'Eine kleine Datenbank mit erfundenen Wörtern, um die Seite anzusehen.'),
      h(
        'div',
        { class: 'row' },
        settings.demo
          ? h('button', { type: 'button', class: 'btn', onclick: () => actions.setDemo(false) }, 'Beispiel beenden')
          : h('button', { type: 'button', class: 'btn btn--ghost', onclick: () => actions.setDemo(true) }, 'Beispiel ansehen'),
      ),
    ),
    h(
      'section',
      { class: 'tile tile--bad' },
      h('h2', { class: 'tile__title' }, 'Schlüssel löschen'),
      h(
        'p',
        { class: 'muted' },
        'Entfernt den Schlüssel und die gespeicherten Wörter aus diesem Browser. Auf GitHub gilt der Schlüssel weiter, bis du ihn dort widerrufst.',
      ),
      h(
        'div',
        { class: 'row' },
        asking
          ? [
              h(
                'button',
                {
                  type: 'button',
                  class: 'btn btn--bad',
                  onclick: () => {
                    asking = false;
                    delete draft.token;
                    actions.forget();
                  },
                },
                'Ja, wirklich löschen',
              ),
              h(
                'button',
                {
                  type: 'button',
                  class: 'btn btn--ghost',
                  onclick: () => {
                    asking = false;
                    rerender();
                  },
                },
                'Abbrechen',
              ),
            ]
          : h(
              'button',
              {
                type: 'button',
                class: 'btn btn--ghost',
                onclick: () => {
                  asking = true;
                  rerender();
                },
              },
              'Schlüssel löschen …',
            ),
      ),
    ),
  ];
};

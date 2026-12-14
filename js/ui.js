// Small parts every screen uses. Elements are built with textContent only: no text of the base
// is ever read as HTML.

import { spokenOf } from '../lib/speech.js';
import { stateOfWord } from '../lib/words.js';

/** h('a', { class: 'chip', href: '#/x', onclick: fn }, 'text', child) */
export const h = (tag, props = {}, ...children) => {
  const node = document.createElement(tag);

  for (const [name, value] of Object.entries(props)) {
    if (value === false || value === null || value === undefined) {
      continue;
    }

    if (name === 'class') {
      node.className = value;
    } else if (name.startsWith('on')) {
      node.addEventListener(name.slice(2), value);
    } else {
      node.setAttribute(name, value === true ? '' : value);
    }
  }

  // children may be lists inside lists (a row of chips between two single chips)
  node.append(...children.flat(Infinity).filter(child => child !== false && child !== null && child !== undefined));

  return node;
};

/**
 * Puts the screen's nodes into place. A node that stood there before is not touched: taken out and put
 * back, a field would drop the phone's keyboard and a row its place.
 */
export const placeNodes = (parent, nodes) => {
  const wanted = new Set(nodes);

  [...parent.children].filter(node => !wanted.has(node)).forEach(node => parent.removeChild(node));
  nodes.forEach((node, index) => {
    if (parent.children[index] !== node) {
      parent.insertBefore(node, parent.children[index] ?? null);
    }
  });
};

export const STATE_NAMES = {
  known: 'Kann ich',
  learning: 'Lerne ich',
  missed: 'Fehler',
  fresh: 'Ohne Note',
  unmet: 'Neu',
};

const MARK_SIGNS = { '✓✓✓': '●●●', '✓✓': '●●○', '✓': '●○○', '✗': '✗', '': '○○○' };
const MARK_WORDS = {
  '✓✓✓': 'kann ich',
  '✓✓': 'lerne ich, zwei von drei',
  '✓': 'lerne ich, eins von drei',
  '✗': 'Fehler',
  '': 'ohne Note',
};

/** @param {object} word @param {boolean} [waits] an answer of his is there that the PC has to count first */
export const markPill = (word, waits = false) =>
  waits
    ? h(
        'span',
        { class: 'mark mark--unmet', role: 'img', 'aria-label': `wartet auf den PC; bis dahin: ${MARK_WORDS[word.mark]}` },
        'wartet',
      )
    : word.isNew && !word.mark
    ? h('span', { class: 'mark mark--unmet', role: 'img', 'aria-label': 'neu, noch nicht in deiner Datenbank' }, 'neu')
    : h(
        'span',
        { class: `mark mark--${stateOfWord(word)}`, role: 'img', 'aria-label': MARK_WORDS[word.mark] },
        MARK_SIGNS[word.mark],
      );

/**
 * The tile with the big number, the bar and the chips that filter by state. The fifth part, the
 * book's words he has not met, stands only where there are any.
 * @param {{ total: number, known: number, learning: number, missed: number, fresh: number, unmet?: number }} sum
 * @param {{ caption: string, picked?: string, onPick?: (state: string) => void }} options
 */
export const stateTile = (sum, { caption, picked, onPick }) => {
  const states = ['known', 'learning', 'missed', 'fresh', ...(sum.unmet ? ['unmet'] : [])];
  const bar = h(
    'div',
    {
      class: 'state__bar',
      role: 'img',
      'aria-label': states.map(state => `${sum[state]} ${STATE_NAMES[state]}`).join(', '),
    },
    states
      .filter(state => sum[state] > 0)
      .map(state => {
        const part = h('span', { class: `state__part state__part--${state}` });

        part.style.flex = `${sum[state]} 1 0`;

        return part;
      }),
  );
  const chip = (state, label, count) =>
    h(
      'button',
      {
        type: 'button',
        class: `chip${picked === state ? ' chip--on' : ''}`,
        'aria-pressed': String(picked === state),
        onclick: () => onPick(state),
      },
      state === 'all' ? null : h('span', { class: `dot dot--${state}` }),
      `${label} ${count}`,
    );

  return h(
    'section',
    { class: 'tile', 'aria-label': 'Stand der Wörter' },
    h(
      'div',
      { class: 'state__head' },
      h('span', { class: 'state__number' }, String(sum.total)),
      h('span', { class: 'muted' }, caption),
    ),
    sum.total > 0 ? bar : null,
    onPick
      ? h(
          'div',
          // they wrap: «Ohne Note», his queue, must never be out of sight at the row's end
          { class: 'chips chips--wrap', role: 'group', 'aria-label': 'Nach Stand' },
          chip('all', 'Alle', sum.total),
          states.map(state => chip(state, STATE_NAMES[state], sum[state])),
        )
      : h(
          'div',
          { class: 'row' },
          states.map(state =>
            h('span', { class: 'chip' }, h('span', { class: `dot dot--${state}` }), `${STATE_NAMES[state]} ${sum[state]}`),
          ),
        ),
  );
};

/**
 * After a screen is built anew its scrolling rows stand at their start: each is moved so that its
 * chosen chip is in view (a Lektion at the row's end stays where he tapped it).
 */
export const keepChosenInView = root => {
  for (const row of root.querySelectorAll('.chips, .books')) {
    const chosen = row.querySelector('.chip--on, .book--on');

    if (chosen) {
      row.scrollLeft = Math.max(0, chosen.offsetLeft - (row.clientWidth - chosen.offsetWidth) / 2);
    }
  }
};

/** The ▶ beside a word, or null on a device with no German voice: a dead button is worse than none. */
export const speakButton = (speech, word) => {
  if (!speech?.canSpeak()) {
    return null;
  }

  const text = spokenOf(word);
  const onState = isOn => {
    button.className = `speak${isOn ? ' speak--on' : ''}`;
    button.setAttribute('aria-pressed', String(isOn));
  };
  const button = h('button', {
    type: 'button',
    'aria-label': `Anhören: ${text}`,
    // the field keeps the focus, and with it the phone's keyboard
    onmousedown: event => event.preventDefault(),
    onclick: () => speech.toggle(text, onState),
  }, h('span', { class: 'speak__sign', 'aria-hidden': 'true' }));

  onState(false);

  return button;
};

/** A file of the base that is there and cannot be used; its whole reason stands folded under it. */
export const problemTile = (title, text, reason, { onRetry } = {}) =>
  h(
    'section',
    { class: 'tile tile--bad', role: 'alert' },
    h('h2', { class: 'tile__title' }, title),
    h('p', {}, text),
    onRetry ? h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn', onclick: onRetry }, 'Noch einmal')) : null,
    h('details', {}, h('summary', {}, 'Einzelheiten'), h('pre', { class: 'detail' }, reason)),
  );

const KIND_TEXT = {
  unauthorized: 'Der Schlüssel ist falsch, abgelaufen oder widerrufen. Trag in den Einstellungen einen neuen ein.',
  forbidden: 'Der Schlüssel darf dieses Repository nicht lesen. Er braucht: Contents — Read and write.',
  limit: 'Zu viele Anfragen in dieser Stunde. Versuch es später noch einmal.',
  missing:
    'Nicht gefunden. Entweder ist das Konto oder das Repository falsch geschrieben, oder der Schlüssel hat keinen Zugriff darauf.',
  network: 'Keine Verbindung zu GitHub. Prüf das Internet und versuch es noch einmal.',
  timeout: 'GitHub antwortet nicht. Versuch es noch einmal.',
  unreadable: 'Eine Datei der Datenbank ist nicht lesbar.',
  exists: 'GitHub nimmt eine Datei mit Antworten nicht an. Sie bleibt in diesem Browser; zeig die Einzelheiten dem Chat.',
  differs: 'Auf GitHub liegt unter diesem Namen schon eine andere Datei. Deine Antworten bleiben in diesem Browser; zeig die Einzelheiten dem Chat.',
  conflict: 'Die Datenbank wurde in diesem Moment geändert. Versuch es noch einmal.',
  server: 'GitHub hat gerade einen Fehler. Versuch es später noch einmal.',
};

/** What went wrong, in his words, with the whole answer folded under it. */
export const errorTile = (error, { onRetry } = {}) => {
  const detail = error?.detail ?? {};
  const lines = [
    error?.message,
    detail.method && detail.url ? `${detail.method} ${detail.url}` : null,
    detail.status ? `HTTP ${detail.status}` : null,
    detail.body,
  ].filter(Boolean);

  return h(
    'section',
    { class: 'tile tile--bad', role: 'alert' },
    h('h2', { class: 'tile__title' }, 'Das hat nicht geklappt'),
    h('p', {}, KIND_TEXT[error?.kind] ?? 'GitHub hat die Anfrage abgelehnt.'),
    h(
      'div',
      { class: 'row' },
      onRetry ? h('button', { type: 'button', class: 'btn', onclick: onRetry }, 'Noch einmal') : null,
      h('a', { class: 'btn btn--ghost', href: '#/einstellungen' }, 'Einstellungen'),
    ),
    h('details', {}, h('summary', {}, 'Einzelheiten'), h('pre', { class: 'detail' }, lines.join('\n'))),
  );
};

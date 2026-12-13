// «Wörterbuch»: his words by Lektion or by day, filtered by state and by the search field.

import { loadDay } from '../../lib/base.js';
import { NO_LEKTION, byGroup, byLektion, counts, dayLabel, ofDay, search, stateOf } from '../../lib/words.js';
import { errorTile, h, markPill, stateTile } from '../ui.js';

export const GROUP_NAMES = {
  noun: 'Nomen',
  verb: 'Verben',
  adj: 'Adjektive',
  adv: 'Adverbien',
  pron: 'Pronomen und Artikel',
  prep: 'Präpositionen',
  num: 'Zahlen',
  quest: 'Fragewörter',
  small: 'Konjunktionen und Partikeln',
  name: 'Namen',
  phrase: 'Sätze',
  instr: 'Arbeitsanweisungen',
};

const ALL = '*';
const INSTRUCTIONS = 'instr';

/** What he chose on this screen; it stays while he looks at another one (kept in the app's memo). */
export const freshWordsView = () => ({ mode: 'lektion', shelf: ALL, state: 'all', query: '' });

const ARTICLE = /^(der|die|das)\s+(.*)$/;

const wordRow = (word, homes) => {
  const article = word.group === 'noun' ? ARTICLE.exec(word.de) : null;
  const sub = [word.forms, homes.join(', ')].filter(Boolean).join(' · ');

  return h(
    'li',
    { class: 'word' },
    h(
      'div',
      { class: 'word__body' },
      h(
        'div',
        { class: 'word__german', lang: 'de' },
        h(
          'span',
          { class: 'word__de' },
          article ? h('span', { class: `word__article--${article[1]}` }, article[1]) : null,
          article ? ` ${article[2]}` : word.de,
        ),
        sub ? h('span', { class: 'word__sub' }, sub) : null,
      ),
      h('span', { class: 'word__uk', lang: 'uk' }, word.uk),
    ),
    markPill(word.mark),
  );
};

export const wordsView = ({ base, source, rerender, memo }) => {
  const view = memo.words;
  /** day file → its keys, read once (or the error of that read) */
  const dayKeys = memo.days;
  const shelves = byLektion(base.words, base.lektion);
  const isDay = view.mode === 'tag';
  let failure = null;
  let waiting = false;

  // the words of the chosen shelf, before the state filter and the search
  let shelfWords = base.words;

  if (isDay) {
    const day = base.days.includes(view.shelf) ? view.shelf : base.days[0];

    view.shelf = day ?? ALL;

    if (day && dayKeys.has(day)) {
      const kept = dayKeys.get(day);

      if (kept instanceof Error) {
        failure = kept;
        shelfWords = [];
      } else {
        shelfWords = ofDay([...base.words, ...base.instructions], kept);
      }
    } else if (day) {
      waiting = true;
      shelfWords = [];
      loadDay(source, day)
        .then(keys => dayKeys.set(day, keys))
        .catch(error => dayKeys.set(day, error))
        .then(rerender);
    } else {
      shelfWords = [];
    }
  } else if (view.shelf === INSTRUCTIONS) {
    shelfWords = base.instructions;
  } else if (view.shelf !== ALL) {
    shelfWords = shelves.find(shelf => shelf.lektion === view.shelf)?.words ?? base.words;
  }

  const sum = counts(shelfWords);
  const list = h('ul', { class: 'words' });

  const fill = () => {
    const stated = view.state === 'all' ? shelfWords : shelfWords.filter(word => stateOf(word.mark) === view.state);
    const found = search(stated, view.query);
    const homesOf = word => (view.shelf === ALL || isDay ? (base.lektion.words[word.key] ?? []) : []);
    // the whole database is long: it is cut by kind of word; a shelf or a search result is not
    const grouped = !isDay && view.shelf === ALL && !view.query.trim();

    list.replaceChildren(
      ...(grouped
        ? byGroup(found).flatMap(({ group, words }) => [
            h('li', { class: 'words__group' }, `${GROUP_NAMES[group]} · ${words.length}`),
            ...words.map(word => wordRow(word, homesOf(word))),
          ])
        : found.map(word => wordRow(word, homesOf(word)))),
    );

    if (found.length === 0) {
      list.append(
        h('li', { class: 'muted' }, waiting ? 'Lade …' : shelfWords.length ? 'Nichts gefunden.' : 'Hier sind noch keine Wörter.'),
      );
    }
  };

  const pick = patch => () => {
    Object.assign(view, patch);
    rerender();
  };
  const chip = (shelf, label) =>
    h(
      'button',
      {
        type: 'button',
        class: `chip${view.shelf === shelf ? ' chip--on' : ''}`,
        role: 'tab',
        'aria-selected': String(view.shelf === shelf),
        onclick: pick({ shelf, state: 'all' }),
      },
      label,
    );
  const part = (mode, label) =>
    h(
      'button',
      {
        type: 'button',
        class: `seg__part${view.mode === mode ? ' seg__part--on' : ''}`,
        'aria-pressed': String(view.mode === mode),
        onclick: pick({ mode, shelf: ALL, state: 'all' }),
      },
      label,
    );
  const input = h('input', {
    class: 'search__input',
    id: 'search',
    type: 'search',
    'aria-label': 'Suche auf Deutsch oder Ukrainisch',
    placeholder: 'Suche: Kurs oder курс',
    autocomplete: 'off',
    autocapitalize: 'off',
    spellcheck: 'false',
    value: view.query,
    oninput: () => {
      view.query = input.value;
      fill();
    },
  });

  fill();

  return [
    h('h1', { class: 'title' }, 'Wörterbuch'),
    h('div', { class: 'seg', role: 'group', 'aria-label': 'Ordnen nach' }, part('lektion', 'Lektion'), part('tag', 'Tag')),
    h(
      'div',
      { class: 'chips', role: 'tablist', 'aria-label': isDay ? 'Tag' : 'Lektion' },
      isDay
        ? base.days.map(day => chip(day, dayLabel(day)))
        : [
            chip(ALL, 'Alle'),
            shelves.map(shelf => chip(shelf.lektion, shelf.lektion === NO_LEKTION ? 'Ohne Lektion' : shelf.lektion)),
            base.instructions.length ? chip(INSTRUCTIONS, 'Anweisungen') : null,
          ],
    ),
    isDay && base.days.length === 0
      ? h('section', { class: 'tile' }, h('p', { class: 'muted' }, 'Noch keine Tage in der Datenbank.'))
      : null,
    failure ? errorTile(failure, { onRetry: () => (dayKeys.delete(view.shelf), rerender()) }) : null,
    stateTile(sum, {
      caption: isDay ? 'Wörter von diesem Tag' : view.shelf === ALL ? 'Wörter in der Datenbank' : 'Wörter hier',
      picked: view.state,
      onPick: state => pick({ state })(),
    }),
    h('section', { class: 'tile', 'aria-label': 'Wörter' }, h('div', { class: 'search' }, input), list),
  ];
};

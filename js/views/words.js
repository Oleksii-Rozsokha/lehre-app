// «Wörterbuch»: the words of a book by Lektion, his whole database, or a day; filtered by state, by
// kind of word, by article and by the search field, in four orders.

import { loadDay } from '../../lib/base.js';
import { wordsOfBook } from '../../lib/course.js';
import {
  articleOf,
  byGroup,
  counts,
  dayLabel,
  filterWords,
  ofDay,
  search,
  sortWords,
  stateOfWord,
} from '../../lib/words.js';
import { bookRow } from '../picker.js';
import { soundLine, speakButton } from '../sound.js';
import { errorTile, h, markPill, problemTile, stateTile } from '../ui.js';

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

const ARTICLES = ['der', 'die', 'das'];
const ORDERS = ['book', 'az', 'weak', 'strong'];
const ORDER_NAMES = { az: 'A–Z', weak: 'Schwache zuerst', strong: 'Starke zuerst' };

/** The shelves of his whole database. */
const MINE = { all: 'Alle', none: 'Ohne Lektion', instr: 'Anweisungen' };

/**
 * What he chose on this screen; it stays while he looks at another one (kept in the app's memo). The
 * level, the book and the Lektion are not here: they are one choice with the Quiz (lib/choice.js).
 */
export const freshWordsView = () => ({
  mode: 'buch',
  /** a shelf of MINE while his whole database is open, else null */
  mine: null,
  day: null,
  state: 'all',
  query: '',
  groups: new Set(),
  articles: new Set(),
  order: 'book',
  /** filter · order · null: which of the two panels is open */
  panel: null,
});

const wordRow = (word, home, { speech, marks }) => {
  const article = articleOf(word);
  const sub = [word.forms, home].filter(Boolean).join(' · ');
  const speak = speakButton(speech, word);

  return h(
    'li',
    { class: `word${speak ? ' word--spoken' : ''}` },
    speak,
    h(
      'div',
      { class: 'word__body' },
      h(
        'div',
        { class: 'word__german', lang: 'de' },
        h(
          'span',
          { class: 'word__de' },
          article ? h('span', { class: `word__article--${article}` }, article) : null,
          article ? word.de.slice(article.length) : word.de,
        ),
        sub ? h('span', { class: 'word__sub' }, sub) : null,
      ),
      h('span', { class: 'word__uk', lang: 'uk' }, word.uk),
    ),
    markPill(word, marks.waiting.has(word.key)),
  );
};

const lektionName = ({ n, title }, between = ' ') => (title ? `L${n}${between}${title}` : `L${n}`);

/** The words of the book or the Lektion chosen: { caption, words, homeOf, parts }. */
const ofBook = ({ book, n }) => {
  const lektion = book.lektionen.find(one => one.n === n);

  if (!lektion) {
    const homes = new Map();

    book.lektionen.forEach(one =>
      [...one.words, ...one.extra].forEach(word => homes.set(word.key, homes.get(word.key) ?? lektionName(one, ' · '))),
    );

    return { caption: `Wörter in ${book.title}`, words: wordsOfBook(book), homeOf: word => homes.get(word.key) };
  }

  return {
    caption: `Wörter in Lektion ${n}`,
    words: [...lektion.words, ...lektion.extra],
    homeOf: () => null,
    parts: lektion.extra.length
      ? [
          { name: 'Im Buch', words: lektion.words },
          { name: '+ Extra · deine Wörter dazu', words: lektion.extra },
        ]
      : null,
  };
};

/** The words of one day; they are read once: { words } or { waiting } or { failure, again }. */
const ofOneDay = ({ base, source, memo, rerender }, day) => {
  const kept = memo.days.get(day);

  if (kept instanceof Error) {
    return { words: [], failure: kept, again: () => (memo.days.delete(day), rerender()) };
  }

  if (kept) {
    return { words: ofDay([...base.words, ...base.instructions], kept) };
  }

  if (day) {
    loadDay(source, day)
      .catch(error => error)
      .then(keys => {
        memo.days.set(day, keys);
        rerender();
      });
  }

  return { words: [], waiting: Boolean(day) };
};

export const wordsView = context => {
  const { base, choice, memo, rerender, shelf } = context;
  const view = memo.words;
  const chosen = choice.of(shelf.levels);
  const isDay = view.mode === 'tag';
  // with no book at all there is only his database
  const isMine = !isDay && (!chosen || view.mine !== null);
  const homesOf = word => (base.lektion.words[word.key] ?? []).join(', ');
  const none = base.words.filter(word => !base.lektion.words[word.key]?.length);

  /** the words of the chosen shelf, before the filters and the search */
  const here = (() => {
    if (isDay) {
      view.day = base.days.includes(view.day) ? view.day : base.days[0];

      return { caption: 'Wörter von diesem Tag', homeOf: homesOf, ...ofOneDay(context, view.day) };
    }

    if (isMine) {
      const of = { all: base.words, none, instr: base.instructions };

      return {
        caption: view.mine === 'instr' ? 'Arbeitsanweisungen' : view.mine === 'none' ? 'Wörter ohne Lektion' : 'Wörter in der Datenbank',
        words: of[view.mine ?? 'all'],
        homeOf: homesOf,
        parts: (view.mine ?? 'all') === 'all'
          ? byGroup(base.words).map(({ group, words }) => ({ name: GROUP_NAMES[group], words }))
          : null,
      };
    }

    return ofBook(chosen);
  })();

  const pick = patch => () => {
    Object.assign(view, patch);
    rerender();
  };
  /** another shelf: the state filter begins anew, the kind of word and the order stay */
  const open = act => () => {
    act();
    view.state = 'all';
    rerender();
  };
  const orderName = order =>
    ORDER_NAMES[order] ?? (isDay ? 'Wie in der Stunde' : !isMine ? 'Wie im Buch' : here.parts ? 'Nach Wortart' : 'Wie notiert');

  const list = h('ul', { class: 'words' });
  const found = h('p', { class: 'muted small', role: 'status' });

  const fill = () => {
    const stated = view.state === 'all' ? here.words : here.words.filter(word => stateOfWord(word) === view.state);
    const shown = sortWords(search(filterWords(stated, view), view.query), view.order);
    const keys = new Set(shown.map(word => word.key));
    const row = word => wordRow(word, here.homeOf(word), context);

    list.replaceChildren(
      ...(here.parts && view.order === 'book'
        ? here.parts.flatMap(({ name, words }) => {
            const left = words.filter(word => keys.has(word.key));

            return left.length ? [h('li', { class: 'words__group' }, `${name} · ${left.length}`), ...left.map(row)] : [];
          })
        : shown.map(row)),
    );
    found.textContent = here.waiting
      ? 'Lade …'
      : shown.length
        ? `${shown.length} ${shown.length === 1 ? 'Wort' : 'Wörter'}`
        : here.words.length
          ? 'Nichts gefunden.'
          : 'Hier sind noch keine Wörter.';
  };

  const chip = (label, isOn, onclick) =>
    h('button', { type: 'button', class: `chip${isOn ? ' chip--on' : ''}`, role: 'tab', 'aria-selected': String(isOn), onclick }, label);
  const part = (mode, label) =>
    h(
      'button',
      {
        type: 'button',
        class: `seg__part${view.mode === mode ? ' seg__part--on' : ''}`,
        'aria-pressed': String(view.mode === mode),
        onclick: open(() => {
          view.mode = mode;
        }),
      },
      label,
    );

  const chips = (() => {
    if (isDay) {
      return base.days.map(day => chip(dayLabel(day), view.day === day, open(() => (view.day = day))));
    }

    if (isMine) {
      return Object.entries(MINE)
        .filter(([name]) => name === 'all' || (name === 'none' ? none : base.instructions).length)
        .map(([name, label]) => chip(label, (view.mine ?? 'all') === name, open(() => (view.mine = name))));
    }

    return [
      chip('Alle', chosen.n === null, open(() => choice.pickLektion(chosen.book, null))),
      chosen.book.lektionen.map(one =>
        chip(lektionName(one), chosen.n === one.n, open(() => choice.pickLektion(chosen.book, one.n))),
      ),
    ];
  })();

  const pills = (label, children) => h('div', { class: 'picks' }, h('span', { class: 'picks__name' }, label), h('div', { class: 'picks__row drag-x', role: 'group', 'aria-label': label }, children));
  const pill = (label, isOn, onclick) =>
    h('button', { type: 'button', class: `pill${isOn ? ' pill--on' : ''}`, 'aria-pressed': String(isOn), onclick }, label);
  const toggle = (set, value) => () => {
    set.has(value) ? set.delete(value) : set.add(value);
    rerender();
  };
  const tag = (set, value, label) =>
    h(
      'button',
      { type: 'button', class: 'pill pill--on', 'aria-label': `${label} entfernen`, onclick: toggle(set, value) },
      label,
      h('span', { class: 'pill__x', 'aria-hidden': 'true' }, '×'),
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
      clear.hidden = !view.query;
      fill();
    },
  });
  const clear = h(
    'button',
    {
      type: 'button',
      class: 'search__clear',
      'aria-label': 'Suche löschen',
      onclick: () => {
        input.value = '';
        view.query = '';
        clear.hidden = true;
        fill();
        input.focus();
      },
    },
    '×',
  );

  clear.hidden = !view.query;
  /** only the kinds of word that stand on this shelf, and those already picked */
  const groups = Object.keys(GROUP_NAMES).filter(
    group => view.groups.has(group) || here.words.some(word => word.group === group),
  );
  const tools = [
    h('div', { class: 'search' }, input, clear),
    h(
      'div',
      { class: 'tools' },
      [...view.groups].map(group => tag(view.groups, group, GROUP_NAMES[group])),
      [...view.articles].map(article => tag(view.articles, article, article)),
      h(
        'button',
        {
          type: 'button',
          class: 'pill pill--dashed',
          'aria-expanded': String(view.panel === 'filter'),
          onclick: pick({ panel: view.panel === 'filter' ? null : 'filter' }),
        },
        '+ Filter',
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'tools__order',
          'aria-expanded': String(view.panel === 'order'),
          onclick: pick({ panel: view.panel === 'order' ? null : 'order' }),
        },
        orderName(view.order),
        h('span', { class: 'tools__sign', 'aria-hidden': 'true' }),
      ),
    ),
    view.panel === 'filter'
      ? h(
          'div',
          { class: 'panel' },
          pills('Gruppe', groups.map(group => pill(GROUP_NAMES[group], view.groups.has(group), toggle(view.groups, group)))),
          pills('Artikel', ARTICLES.map(article => pill(article, view.articles.has(article), toggle(view.articles, article)))),
        )
      : null,
    view.panel === 'order'
      ? h(
          'div',
          { class: 'panel panel--wrap', role: 'group', 'aria-label': 'Sortierung' },
          ORDERS.map(order => pill(orderName(order), view.order === order, pick({ order, panel: null }))),
        )
      : null,
    soundLine(context.speech),
    found,
  ];

  fill();

  const sum = counts(here.words);

  return [
    h(
      'div',
      { class: 'head' },
      h('h1', { class: 'title' }, 'Wörterbuch'),
      h('div', { class: 'seg', role: 'group', 'aria-label': 'Ordnen nach' }, part('buch', 'Buch'), part('tag', 'Tag')),
    ),
    !isDay && chosen
      ? [
          shelf.card.node,
          bookRow({
            shelf: shelf.levels.find(one => one.level === chosen.level),
            book: isMine ? null : chosen.book,
            current: shelf.current,
            isFresh: memo.isLevelFresh,
            onPick: book =>
              open(() => {
                view.mine = null;
                choice.pickBook(book);
              })(),
            more: [
              { title: 'Meine Wörter', sub: 'Ganze Datenbank', isOn: isMine, onPick: open(() => (view.mine = 'all')) },
            ],
          }),
        ]
      : null,
    !isDay && base.booksProblem ? problemTile('Die Wörter der Bücher fehlen', 'Die Liste ist da, aber nicht lesbar. Du siehst nur deine eigenen Wörter.', base.booksProblem) : null,
    h('div', { class: 'chips drag-x', role: 'tablist', 'aria-label': isDay ? 'Tag' : 'Lektion' }, chips),
    isDay && base.days.length === 0
      ? h('section', { class: 'tile' }, h('p', { class: 'muted' }, 'Noch keine Tage in der Datenbank.'))
      : null,
    here.failure ? errorTile(here.failure, { onRetry: here.again }) : null,
    stateTile(sum, {
      caption: sum.unmet ? `${here.caption} · ${sum.unmet} neu, noch nicht in deiner Datenbank` : here.caption,
      picked: view.state,
      onPick: state => pick({ state })(),
    }),
    h('section', { class: 'tile', 'aria-label': 'Wörter' }, tools, list),
  ];
};

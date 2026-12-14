// «Grammatik»: the level card and the books, as in the Wörterbuch; a book's topics (grammar/<book>.md of
// the base), one topic on its page.

import { loadGrammar } from '../../lib/base.js';
import { bookShelves, defaultShelf } from '../../lib/books.js';
import { parseMarkdown, topicsOf } from '../../lib/markdown.js';
import { bookRow } from '../picker.js';
import { errorTile, h } from '../ui.js';

/** The mark of a book nobody has checked yet: on its shelf and on each of its pages. */
const draftBadge = () => h('span', { class: 'badge' }, 'Entwurf · nicht geprüft');

const spans = list => list.map(span => (span.bold ? h('strong', {}, span.text) : span.text));
const textOf = list => list.map(span => span.text).join('');
const CYRILLIC = /[Ѐ-ӿ]/;

/** An example pair: two lines, the first German (no Cyrillic letter), the second Ukrainian. */
const isPair = lines =>
  lines.length === 2 && !CYRILLIC.test(textOf(lines[0])) && CYRILLIC.test(textOf(lines[1]));

const blockNode = block => {
  if (block.type === 'heading') {
    return h('h3', {}, spans(block.spans));
  }

  if (block.type === 'rule') {
    return h('hr', {});
  }

  if (block.type === 'list') {
    return h('ul', {}, block.items.map(item => h('li', {}, spans(item))));
  }

  if (block.type === 'table') {
    return h(
      'div',
      { class: 'table-scroll', tabindex: '0', role: 'group', 'aria-label': 'Tabelle, seitlich verschiebbar' },
      h(
        'table',
        {},
        h('thead', {}, h('tr', {}, block.head.map(cell => h('th', { scope: 'col' }, spans(cell))))),
        h('tbody', {}, block.rows.map(row => h('tr', {}, row.map(cell => h('td', {}, spans(cell)))))),
      ),
    );
  }

  if (isPair(block.lines)) {
    return h(
      'p',
      { class: 'prose__pair' },
      h('span', { lang: 'de' }, spans(block.lines[0])),
      h('span', { lang: 'uk' }, spans(block.lines[1])),
    );
  }

  // a paragraph broken over lines in the file is one running text
  return h('p', {}, block.lines.flatMap((line, index) => (index ? [' ', ...spans(line)] : spans(line))));
};

const read = text => {
  const blocks = parseMarkdown(text);
  const first = blocks.findIndex(block => block.type === 'heading' && block.level === 2);
  const intro = (first < 0 ? blocks : blocks.slice(0, first)).filter(block => block.type !== 'rule');
  const title = intro.find(block => block.type === 'heading' && block.level === 1);

  return {
    title: title ? textOf(title.spans) : '',
    intro: intro.filter(block => block !== title),
    topics: topicsOf(blocks),
  };
};

const MAIN = '#/grammatik';
const linkOf = (name, number) => [MAIN, encodeURIComponent(name), number].filter(Boolean).join('/');

/** Opens a page of the grammar; the one that is open already is only drawn anew. */
const open = (hash, rerender) => {
  if (location.hash === hash) {
    rerender();
  } else {
    location.hash = hash;
  }
};

export const grammarView = ({ base, choice, source, route, rerender, memo, shelf: course }) => {
  const head = h('h1', { class: 'title' }, 'Grammatik');

  // a copy of the base kept before drafts existed has no list of them
  const shelves = bookShelves(base.grammar, base.grammarDraft ?? []);

  if (shelves.length === 0) {
    return [head, h('section', { class: 'tile' }, h('p', { class: 'muted' }, 'Noch keine Grammatik in der Datenbank.'))];
  }

  const books = course.levels.flatMap(one => one.books);
  const ofBook = book => shelves.find(one => one.book === book.id) ?? null;
  const asked = shelves.find(one => one.name === route[1]) ?? null;
  const askedBook = asked && books.find(one => one.id === asked.book);

  // a link to a book is a choice like a tap on it
  if (askedBook && choice.of(course.levels).book !== askedBook) {
    choice.pickBook(askedBook);
  }

  const chosen = choice.of(course.levels);
  /** the address names a text that is not there: an old link, or one mistyped */
  const isGone = Boolean(route[1]) && !asked;
  /** what the address names, else the chosen book's; null = that book has no grammar yet, or the text is not there */
  const shelf = isGone ? null : (asked ?? (chosen ? ofBook(chosen.book) : defaultShelf(shelves)));
  const top = [
    head,
    chosen ? course.card.node : null,
    bookRow({
      shelf: course.levels.find(one => one.level === chosen?.level) ?? { books: [] },
      // «Extra» open, or a text that is not there: no book of the level is
      book: route[1] && !askedBook ? null : chosen?.book,
      current: course.current,
      isFresh: memo.isLevelFresh,
      onPick: book => {
        choice.pickBook(book);
        open(MAIN, rerender);
      },
      noteOf: book => {
        const found = ofBook(book);

        return found ? (found.draft ? 'Entwurf' : null) : 'noch keine Grammatik';
      },
      // what no book of the course holds: «Extra», a text of another name
      more: shelves
        .filter(one => !books.some(book => book.id === one.book))
        .map(one => ({
          title: one.label,
          sub: one.draft ? 'Entwurf' : 'Nicht aus den Büchern',
          isOn: one === shelf,
          onPick: () => open(linkOf(one.name), rerender),
        })),
    }),
  ];

  if (!shelf) {
    const why = isGone ? `„${route[1]}“ gibt es hier nicht.` : `Zu ${chosen.book.title} gibt es noch keine Grammatik.`;

    return [...top, h('section', { class: 'tile' }, h('p', { class: 'muted' }, why))];
  }

  const { name } = shelf;
  // a draft and the checked book that takes its place have one name, but they are two texts
  const textKey = `${shelf.draft ? 'draft' : 'checked'}/${name}`;
  const kept = memo.grammar.get(textKey);

  if (!kept) {
    loadGrammar(source, name, shelf.draft)
      .then(text => memo.grammar.set(textKey, read(text)))
      .catch(error => memo.grammar.set(textKey, error))
      .then(rerender);

    return [...top, h('section', { class: 'tile' }, h('p', { class: 'muted' }, 'Lade …'))];
  }

  if (kept instanceof Error) {
    return [...top, errorTile(kept, { onRetry: () => (memo.grammar.delete(textKey), rerender()) })];
  }

  const at = Number(route[2]);
  const topic = kept.topics[at - 1];

  if (topic) {
    return [
      h('a', { class: 'chip', href: linkOf(name) }, `‹ ${shelf.label} · alle Themen`),
      h('h1', { class: 'title', lang: 'uk' }, topic.title),
      shelf.draft ? h('p', {}, draftBadge()) : null,
      h('article', { class: 'tile prose', lang: 'uk' }, topic.blocks.map(blockNode)),
      h(
        'div',
        { class: 'row' },
        at > 1 ? h('a', { class: 'btn btn--ghost', href: linkOf(name, at - 1) }, '‹ Zurück') : null,
        at < kept.topics.length ? h('a', { class: 'btn', href: linkOf(name, at + 1) }, 'Weiter ›') : null,
      ),
    ];
  }

  return [
    ...top,
    shelf.draft
      ? h('p', { class: 'row' }, draftBadge(), h('span', { class: 'muted small' }, 'Hier können noch Fehler sein.'))
      : null,
    kept.intro.length
      ? h(
          'section',
          { class: 'tile prose', lang: 'uk' },
          kept.title ? h('h2', { class: 'tile__title' }, kept.title) : null,
          kept.intro.map(blockNode),
        )
      : null,
    h(
      'section',
      { class: 'tile', 'aria-label': 'Themen' },
      kept.topics.length
        ? kept.topics.map((one, index) =>
            h(
              'a',
              { class: 'topic', href: linkOf(name, index + 1), lang: 'uk' },
              h('span', { class: 'topic__number' }, String(index + 1)),
              h('span', {}, one.title),
            ),
          )
        : h('p', { class: 'muted' }, 'In dieser Datei sind noch keine Themen.'),
    ),
  ];
};

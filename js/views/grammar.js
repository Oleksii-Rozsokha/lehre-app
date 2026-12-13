// «Grammatik»: the books of the base (grammar/<book>.md), a book's topics, one topic on its page.

import { loadGrammar } from '../../lib/base.js';
import { bookShelves } from '../../lib/books.js';
import { parseMarkdown, topicsOf } from '../../lib/markdown.js';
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

export const grammarView = ({ base, source, route, rerender, memo }) => {
  const head = h('h1', { class: 'title' }, 'Grammatik');

  // a copy of the base kept before drafts existed has no list of them
  const shelves = bookShelves(base.grammar, base.grammarDraft ?? []);

  if (shelves.length === 0) {
    return [head, h('section', { class: 'tile' }, h('p', { class: 'muted' }, 'Noch keine Grammatik in der Datenbank.'))];
  }

  const shelf = shelves.find(one => one.name === route[1]) ?? shelves[0];
  const { name } = shelf;
  const books = h(
    'div',
    { class: 'chips', 'aria-label': 'Buch' },
    shelves.map(one =>
      h(
        'a',
        {
          class: `chip${one.name === name ? ' chip--on' : ''}`,
          href: `#/grammatik/${encodeURIComponent(one.name)}`,
          'aria-current': one.name === name ? 'true' : null,
        },
        one.label,
        one.draft ? draftBadge() : null,
      ),
    ),
  );
  const kept = memo.grammar.get(name);

  if (!kept) {
    loadGrammar(source, name, shelf.draft)
      .then(text => memo.grammar.set(name, read(text)))
      .catch(error => memo.grammar.set(name, error))
      .then(rerender);

    return [head, books, h('section', { class: 'tile' }, h('p', { class: 'muted' }, 'Lade …'))];
  }

  if (kept instanceof Error) {
    return [head, books, errorTile(kept, { onRetry: () => (memo.grammar.delete(name), rerender()) })];
  }

  const at = Number(route[2]);
  const topic = kept.topics[at - 1];
  const link = number => `#/grammatik/${encodeURIComponent(name)}/${number}`;

  if (topic) {
    return [
      h('a', { class: 'chip', href: `#/grammatik/${encodeURIComponent(name)}` }, `‹ ${shelf.label} · alle Themen`),
      h('h1', { class: 'title', lang: 'uk' }, topic.title),
      shelf.draft ? h('p', {}, draftBadge()) : null,
      h('article', { class: 'tile prose', lang: 'uk' }, topic.blocks.map(blockNode)),
      h(
        'div',
        { class: 'row' },
        at > 1 ? h('a', { class: 'btn btn--ghost', href: link(at - 1) }, '‹ Zurück') : null,
        at < kept.topics.length ? h('a', { class: 'btn', href: link(at + 1) }, 'Weiter ›') : null,
      ),
    ];
  }

  return [
    head,
    books,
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
              { class: 'topic', href: link(index + 1), lang: 'uk' },
              h('span', { class: 'topic__number' }, String(index + 1)),
              h('span', {}, one.title),
            ),
          )
        : h('p', { class: 'muted' }, 'In dieser Datei sind noch keine Themen.'),
    ),
  ];
};

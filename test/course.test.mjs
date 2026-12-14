// The books (lib/course.js), the one choice of the two screens (lib/choice.js), the filters and orders
// of the word list, and the one place a mark comes from. Every word here is invented.

import assert from 'node:assert/strict';
import test from 'node:test';

import { folderSource, loadBase } from '../lib/base.js';
import { createChoice } from '../lib/choice.js';
import { bookIdOf, courseOf, currentBook, parseBook, wordsOfBook } from '../lib/course.js';
import { markSource } from '../lib/mark-source.js';
import { articleOf, filterWords, sortWords } from '../lib/words.js';

const mine = (key, mark = '', group = 'noun') => ({ key, de: `${key}, -e`, uk: `мій ${key}`, note: '', mark, group, section: '' });
const printed = (key, group = 'noun') => ({ key, de: `${key}, -en`, uk: `книжка ${key}`, uk_src: 'book', group, page: 3 });
const keysOf = words => words.map(word => word.key);

const WORDS = [mine('der Flurb', '✓✓'), mine('die Mönze', '✗'), mine('plimmen', '', 'verb'), mine('der Zwirbel'), mine('das Extra')];
const LEKTION = {
  v: 1,
  words: {
    'der Flurb': ['A1.1 L1', 'A1.1 L10'],
    'das Extra': ['A1.1 L1'],
    'die Mönze': ['A1.2 L9'],
    plimmen: ['A1.1 L2'],
    'der Zwirbel': ['Anderswo'],
  },
};
const BOOK = [
  { n: 1, title: 'Eins', words: [printed('der Flurb'), printed('der Neuling'), printed('der Flurb')] },
  { n: 10, title: 'Zehn', words: [printed('der Neuling'), printed('neuern', 'verb')] },
];
const BASE = { words: WORDS, lektion: LEKTION, books: [{ id: 'a1-1', lektionen: BOOK }, { id: 'a2-1', lektionen: [{ n: 1, title: 'A', words: [printed('spät', 'adj')] }] }] };

// --- the books ----------------------------------------------------------------------------

test('the books: level by level; a word of his stands there with his mark, the others as new ones', () => {
  const levels = courseOf(BASE);

  assert.deepEqual(levels.map(one => [one.level, one.books.map(book => book.title)]), [
    ['A1', ['Hier! A1.1', 'Hier! A1.2']],
    ['A2', ['Hier! A2.1']],
  ]);

  const [first, second] = levels[0].books;

  assert.deepEqual(first.lektionen.map(one => one.n), [1, 2, 10], 'by number, the printed ones and his together');

  const [one, two, ten] = first.lektionen;

  assert.deepEqual(keysOf(one.words), ['der Flurb', 'der Neuling'], 'a word printed twice stands once');
  assert.deepEqual([one.words[0].mark, one.words[0].uk], ['✓✓', 'мій der Flurb'], 'his own entry, not the book\'s');
  assert.deepEqual([one.words[1].isNew, one.words[1].mark, one.words[1].uk], [true, '', 'книжка der Neuling']);
  assert.equal(one.words[0].isNew, undefined);
  assert.deepEqual(keysOf(one.extra), ['das Extra'], 'his words of the Lektion that the book does not print');
  assert.deepEqual([keysOf(two.words), keysOf(two.extra)], [[], ['plimmen']], 'a Lektion the list does not know');
  assert.deepEqual(keysOf(ten.words), ['der Neuling', 'neuern']);
  assert.deepEqual(keysOf(ten.extra), ['der Flurb']);

  // no list for this book: his words alone, and the page says so
  assert.deepEqual([first.hasList, second.hasList], [true, false]);
  assert.deepEqual([keysOf(second.lektionen[0].words), second.lektionen[0].extra], [['die Mönze'], []]);

  assert.deepEqual(keysOf(wordsOfBook(first)), ['der Flurb', 'der Neuling', 'neuern', 'das Extra', 'plimmen']);
  // no list at all, as the base is today
  assert.deepEqual(courseOf({ words: WORDS, lektion: LEKTION }).flatMap(level => level.books.map(book => book.id)), ['a1-1', 'a1-2']);
});

test('the book he learns from now: the last one with a word of his', () => {
  assert.equal(currentBook(courseOf(BASE)).id, 'a1-2');
  assert.equal(currentBook(courseOf({ ...BASE, words: [] })).id, 'a1-1', 'no word of his anywhere: the first book');
  assert.equal(currentBook([]), null);
});

test('a book\'s list the page cannot trust is refused with the place named', () => {
  const refuse = (raw, pattern) => assert.throws(() => parseBook(raw, 'books/a1-1.json'), pattern);

  assert.equal(parseBook(BOOK, 'x'), BOOK);
  refuse({}, /books\/a1-1\.json: not a list of Lektionen/);
  refuse([{ n: 0, title: '', words: [] }], /without n, title or words/);
  refuse([BOOK[0], BOOK[0]], /Lektion 1 stands twice/);
  refuse([{ n: 1, title: '', words: [{ ...printed('a'), key: null }] }], /L1, word 1: no key, de or uk/);
  refuse([{ n: 1, title: '', words: [printed('a', 'thing')] }], /L1, word 1 \(a\): an unknown group «thing»/);
  assert.deepEqual(['a1-1.json', 'a1-1', 'index.json', 'b2-1.json'].map(bookIdOf), ['a1-1', null, null, 'b2-1']);
});

test('the base: every book\'s list is read; a broken one is said and costs nothing else', async () => {
  const files = {
    'vocabulary.json': WORDS,
    'books/index.json': ['a1-1.json', 'a2-1.json', 'notes.json'],
    'books/a1-1.json': BOOK,
    'books/a2-1.json': [{ n: 1 }],
  };
  const load = over =>
    loadBase(
      folderSource('x', async url => {
        const body = { ...files, ...over }[url.slice(2)];

        return { ok: body !== undefined, status: body === undefined ? 404 : 200, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) };
      }),
    );
  const base = await load({});

  assert.deepEqual(base.books.map(book => book.id), ['a1-1']);
  assert.match(base.booksProblem, /^books\/a2-1\.json: a Lektion without n/);
  assert.equal(base.words.length, 5);
  assert.match((await load({ 'books/a2-1.json': 'not json' })).booksProblem, /^books\/a2-1\.json: /);

  const none = await load({ 'books/index.json': undefined });

  assert.deepEqual([none.books, none.booksProblem], [[], null], 'no books in the base is no trouble');
});

// --- the choice ---------------------------------------------------------------------------

test('the choice: a book for each level and a Lektion for each book are remembered, also at the next visit', () => {
  const items = new Map();
  const storage = { getItem: key => items.get(key) ?? null, setItem: (key, value) => items.set(key, value) };
  const levels = courseOf(BASE);
  const [first, second] = levels[0].books;
  const choice = createChoice(storage);
  const now = (from = choice) => {
    const { level, book, n } = from.of(levels);

    return [level, book.id, n];
  };

  assert.deepEqual(now(), ['A1', 'a1-2', null], 'nothing chosen yet: the book he learns from now, the whole of it');
  assert.equal(items.size, 0, 'and nothing is written down for him');

  choice.pickBook(first);
  choice.pickLektion(first, 10);
  assert.deepEqual(now(), ['A1', 'a1-1', 10]);
  choice.pickLevel('A2');
  assert.deepEqual(now(), ['A2', 'a2-1', null]);
  choice.pickLevel('A1');
  assert.deepEqual(now(), ['A1', 'a1-1', 10], 'back on the level: its book and its Lektion');
  choice.pickBook(second);
  assert.deepEqual(now(), ['A1', 'a1-2', null]);
  choice.pickBook(first);
  assert.deepEqual(now(), ['A1', 'a1-1', 10]);

  assert.deepEqual([...items.keys()], ['lehre:choice']);
  assert.deepEqual(now(createChoice(storage)), ['A1', 'a1-1', 10], 'the next visit');

  choice.pickLektion(second, 9);
  choice.pickBook(first);
  assert.deepEqual(now(), ['A1', 'a1-1', 10], 'a Lektion picked in another book leaves this one\'s alone');
  choice.pickLektion(first, null);
  assert.deepEqual(now(), ['A1', 'a1-1', null]);
});

test('the choice: what is no longer there, a broken note and a browser that keeps nothing do no harm', () => {
  const levels = courseOf(BASE);
  const over = text => createChoice({ getItem: () => text, setItem: () => {} }).of(levels);

  for (const broken of ['{', '5', '{"v":2,"books":{},"lektionen":{}}', '{"v":1}']) {
    assert.equal(over(broken).book.id, 'a1-2', broken);
  }

  const gone = over(JSON.stringify({ v: 1, level: 'C1', books: { A1: 'a1-9' }, lektionen: { 'a1-2': 77 } }));

  assert.deepEqual([gone.level, gone.book.id, gone.n], ['A1', 'a1-2', null]);
  assert.equal(over(null) === null, false);
  assert.equal(createChoice({ getItem: () => null, setItem: () => {} }).of([]), null);

  const refusing = () => {
    throw new Error('no storage');
  };
  const choice = createChoice({ getItem: refusing, setItem: refusing });

  choice.pickLektion(levels[0].books[0], 2);
  assert.equal(choice.of(levels).n, 2, 'it holds for this visit');
});

// --- the word list ------------------------------------------------------------------------

test('the filter: «or» inside a set, «and» between the two', () => {
  const words = [mine('der Flurb'), mine('die Mönze'), mine('das Krapfel'), mine('plimmen', '', 'verb'), mine('die da', '', 'phrase')];
  const keys = (groups, articles) => keysOf(filterWords(words, { groups: new Set(groups), articles: new Set(articles) }));

  assert.equal(keys([], []).length, 5);
  assert.deepEqual(keys(['noun', 'verb'], []), ['der Flurb', 'die Mönze', 'das Krapfel', 'plimmen']);
  assert.deepEqual(keys([], ['der', 'die']), ['der Flurb', 'die Mönze'], 'a sentence that begins with «die» has no article');
  assert.deepEqual(keys(['verb'], ['die']), []);
  assert.equal(articleOf(words[2]), 'das');
});

test('the four orders: equals stay as they came; the list itself is not touched', () => {
  const words = [
    mine('die Öse', '✓✓✓'),
    mine('der Zwirbel', '✗'),
    { ...mine('das Neue'), isNew: true },
    mine('oben', '', 'adv'),
    mine('der Apfel', '✓'),
    mine('die Pause', '✓✓'),
    mine('der Anfang', '✗'),
  ];
  const before = keysOf(words);
  const keys = order => keysOf(sortWords(words, order));

  assert.deepEqual(keys('book'), before);
  assert.deepEqual(keys('az'), ['der Anfang', 'der Apfel', 'das Neue', 'oben', 'die Öse', 'die Pause', 'der Zwirbel'], 'by the noun, not by its article');
  assert.deepEqual(keys('weak'), ['der Zwirbel', 'der Anfang', 'oben', 'das Neue', 'der Apfel', 'die Pause', 'die Öse']);
  assert.deepEqual(keys('strong'), ['die Öse', 'die Pause', 'der Apfel', 'das Neue', 'oben', 'der Zwirbel', 'der Anfang']);
  assert.deepEqual(keysOf(words), before);
});

// --- the marks ----------------------------------------------------------------------------

test('a mark comes from the entry; the answered words are known, those of today apart', () => {
  const marks = markSource({
    answered: { 'answers/2031-04-01/x.jsonl': ['a', 'b'], 'answers/2031-04-02/y.jsonl': ['c'] },
    waiting: [{ path: 'answers/2031-04-02/z.jsonl', keys: ['d'] }],
    taken: { 'taken/2031-03-30/v.jsonl': ['e', 'a'], 'taken/2031-04-02/w.jsonl': ['f'] },
    day: '2031-04-02',
  });

  assert.equal(marks.of({ mark: '✓✓' }), '✓✓');
  assert.equal(marks.isLive, false);
  assert.deepEqual([...marks.unmarked], ['a', 'b', 'c', 'd'], 'what the PC has taken in has its mark');
  assert.deepEqual([...marks.asked], ['a', 'b', 'c', 'd', 'e', 'f']);
  assert.deepEqual([...marks.today], ['c', 'd', 'f']);
  assert.equal(markSource({ day: '2031-04-02' }).unmarked.size, 0);
});

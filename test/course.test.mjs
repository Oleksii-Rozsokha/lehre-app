// The books (lib/course.js), the one choice of the two screens (lib/choice.js), the filters and orders
// of the word list, and the one place a mark comes from. Every word here is invented.

import assert from 'node:assert/strict';
import test from 'node:test';

import { loadBase } from '../lib/base.js';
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
  const files = { 'vocabulary.json': WORDS, 'books/a1-1.json': BOOK, 'books/a2-1.json': [{ n: 1 }], 'books/notes.json': 'x' };
  const load = over => {
    const all = Object.fromEntries(Object.entries({ ...files, ...over }).filter(([, body]) => body !== undefined));

    return loadBase({
      tree: async () => Object.keys(all).map(path => ({ path, sha: null })),
      readListed: async ({ path }) => (typeof all[path] === 'string' ? all[path] : JSON.stringify(all[path])),
    });
  };
  const base = await load({});

  assert.deepEqual(base.books.map(book => book.id), ['a1-1']);
  assert.match(base.booksProblem, /^books\/a2-1\.json: a Lektion without n/);
  assert.equal(base.words.length, 5);
  assert.match((await load({ 'books/a2-1.json': 'not json' })).booksProblem, /^books\/a2-1\.json is not JSON/);

  const none = await load({ 'books/a1-1.json': undefined, 'books/a2-1.json': undefined });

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

const DAY = '2031-04-02';
const SWITCHES = JSON.stringify({ v: 1, case: 'slip', article: 'slip', umlaut: 'right', near: 'slip', other: 'mistake', slip: 'hold' });
const kept = files => Object.fromEntries(Object.entries(files).map(([path, text]) => [path, { sha: 's', text }]));
const ID = '1b4e28ba-2fa1-4d1b-883f-0016d3cca4';
/** an answer as the page writes it */
const line = (key, { t = '09:00:00', cls = 'match', id = key.length } = {}) =>
  `${JSON.stringify({ v: 4, id: `${ID}${String(id).padStart(2, '0')}`, t, lesson: 'vocabulary', ex: 'quiz-database', type: 'quiz', ev: 'quiz', batch: 1, key, q: 'щось', typed: 'x', want: [key], cls, sit: `${ID}00` })}\n`;

test('the older form: the mark stands in the row; the answers only say which words had one', () => {
  const files = kept({
    'grading.json': SWITCHES,
    'answers/2031-04-01/x.jsonl': `${line('a')}${line('b')}torn`,
    'answers/2031-04-02/y.jsonl': line('c'),
    'taken/2031-03-30/v.jsonl': `${line('e')}${line('a')}`,
    'taken/2031-04-02/w.jsonl': line('f'),
  });
  const marks = markSource({ base: { files, isCounted: false }, own: [{ path: 'answers/2031-04-02/z.jsonl', text: line('d') }], day: DAY });

  assert.equal(marks.of({ key: 'x', mark: '✓✓' }), '✓✓');
  assert.deepEqual([marks.isLive, marks.problem, marks.waiting.size], [false, null, 0]);
  assert.deepEqual([...marks.unmarked], ['a', 'b', 'c', 'd'], 'what the PC has taken in has its mark');
  assert.deepEqual([...marks.asked].sort(), ['a', 'b', 'c', 'd', 'e', 'f']);
  assert.deepEqual([...marks.today].sort(), ['c', 'd', 'f']);
  assert.equal(marks.grading.article, 'slip');
  assert.match(markSource({ base: { files: {}, isCounted: false }, day: DAY }).gradingProblem, /^grading\.json: /);
});

test('the counted form: the book, the days after it, and this browser\'s own answers at once', () => {
  const files = {
    'marks/2031-03-31.json': JSON.stringify({ a: '✓✓', b: '✓' }),
    'grading/2031-03-31.json': SWITCHES,
    'grading/2031-04-02.json': SWITCHES.replace('"article":"slip"', '"article":"mistake"'),
    'grading/2031-04-03.json': 'the switches of tomorrow are none of today\'s business'.replace(/.*/, SWITCHES),
    'answers/2031-04-01/x.jsonl': line('a'),
    'answers/2031-03-30/late.jsonl': line('b'),
  };
  const of = (own, over = {}) => markSource({ base: { files: kept({ ...files, ...over }), isCounted: true }, own, day: DAY });
  const marks = of([{ path: 'answers/2031-04-02/z.jsonl', text: `${line('c')}${line('a', { t: '10:00:00', cls: 'dontknow', id: 9 })}` }]);

  assert.deepEqual(['a', 'b', 'c', 'd'].map(key => marks.of({ key, mark: 'the row has no say' })), ['✗', '✓', '✓', '']);
  assert.equal(marks.isLive, true);
  assert.deepEqual([...marks.waiting], ['b'], 'an answer of a day that is closed: the PC counts it');
  assert.deepEqual([...marks.today].sort(), ['a', 'c']);
  assert.deepEqual([...marks.unmarked].sort(), ['a', 'b', 'c']);
  assert.equal(marks.grading.article, 'mistake', 'the newest switches that are not after today');
  assert.equal(of([]).of({ key: 'a' }), '✓✓✓', 'the answers of yesterday');
});

test('the counted form: no book, a file that was not read, no switches: the reason with the file\'s name, no mark', () => {
  const files = kept({ 'marks/2031-03-31.json': '{"a":"✓✓"}', 'grading/2031-03-31.json': SWITCHES });
  const of = over => markSource({ base: { files: { ...files, ...over }, isCounted: true }, day: DAY });

  assert.equal(of({}).problem, null);
  assert.equal(of({ 'answers/2031-04-01/x.jsonl': { sha: null, text: null } }).problem, 'answers/2031-04-01/x.jsonl: not read');
  assert.match(of({ 'marks/2031-03-31.json': { sha: 's', text: '{' } }).problem, /^marks\/2031-03-31\.json /);
  assert.match(markSource({ base: { files: {}, isCounted: true }, day: DAY }).problem, /no book of marks/);

  const none = markSource({ base: { files: kept({ 'marks/2031-03-31.json': '{}' }), isCounted: true }, own: [{ path: 'answers/2031-04-02/z.jsonl', text: line('c') }], day: DAY });

  assert.match(none.problem, /no grading\/ for 2031-04-02/);
  assert.match(none.gradingProblem, /^grading\/: /);
});

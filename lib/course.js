// The books as the page shows them: level → book → Lektion → words. Two things of the private base
// meet here: books/<book>.json (every word a book prints) and his own words (vocabulary.json, placed
// by lektion.json). A book word that is his too is shown as his entry, with his mark.
//
// books/a1-1.json = [{ n, title, words: [{ key, de, uk, group, page, uk_src }] }]. A word of a book and
// the same word in his database have one key.

import { GROUPS } from './words.js';

const BOOK_ID = /^([abc]\d)-(\d)$/;
const HOME = /^([ABC]\d)\.(\d) L(\d+)$/;

/** the course's books carry this name before «A1.1» */
const SERIES = 'Hier!';

const isText = value => typeof value === 'string' && value !== '';
const isCount = value => Number.isInteger(value) && value > 0;

/** «a1-1.json» → «a1-1»; a name that is no book gives null */
export const bookIdOf = name => {
  const id = name.replace(/\.json$/, '');

  return BOOK_ID.test(id) && id !== name ? id : null;
};

/**
 * One book's list, checked: a file the page cannot trust is an Error naming the first bad place.
 * @returns {Array<{ n: number, title: string, words: Array<{ key: string, de: string, uk: string, group: string }> }>}
 */
export const parseBook = (raw, name) => {
  const fail = where => {
    throw new Error(`${name}: ${where}`);
  };

  if (!Array.isArray(raw)) {
    fail('not a list of Lektionen');
  }

  const numbers = new Set();

  for (const lektion of raw) {
    if (!isCount(lektion?.n) || typeof lektion.title !== 'string' || !Array.isArray(lektion.words)) {
      fail('a Lektion without n, title or words');
    }

    if (numbers.has(lektion.n)) {
      fail(`Lektion ${lektion.n} stands twice`);
    }

    numbers.add(lektion.n);
    lektion.words.forEach((word, index) => {
      const where = `L${lektion.n}, word ${index + 1}`;

      if (!isText(word?.key) || !isText(word.de) || typeof word.uk !== 'string') {
        fail(`${where}: no key, de or uk`);
      }

      if (!GROUPS.includes(word.group)) {
        fail(`${where} (${word.key}): an unknown group «${word.group}»`);
      }
    });
  }

  return raw;
};

/** A book word that is not in his database, in the form of his own entries; it may have a mark all the same. */
const unmet = ({ key, de, uk, group }, markOf) => ({
  key,
  de,
  uk,
  note: '',
  mark: markOf({ key, mark: '' }),
  group,
  section: '',
  isNew: true,
});

/** one word once: the first place it stands at */
const once = words => [...new Map(words.map(word => [word.key, word])).values()];

/**
 * [{ level: «A1», books: [{ id, level, title, hasList, lektionen: [{ n, title, words, extra }] }] }],
 * in the books' order. words = what the Lektion asks: every word the book prints; extra = his own
 * words of that Lektion which the book does not print. A book with no list stands here too when he has
 * words in it (hasList false): its words are his alone.
 * @param {{ words: object[], lektion: { words: Record<string, string[]> }, books?: { id: string, lektionen: object[] }[],
 *   markOf?: (entry: { key: string, mark: string }) => string }} base his words carry their marks; markOf: the mark of a
 *   word with no entry
 */
export const courseOf = ({ words, lektion, books: lists = [], markOf = () => '' }) => {
  const mine = new Map(words.map(word => [word.key, word]));
  /** book id → { n → his words there } */
  const homes = new Map();

  for (const word of words) {
    for (const home of lektion?.words?.[word.key] ?? []) {
      const found = HOME.exec(home);

      if (found) {
        const id = `${found[1].toLowerCase()}-${found[2]}`;
        const book = homes.get(id) ?? homes.set(id, new Map()).get(id);
        const n = Number(found[3]);

        book.set(n, [...(book.get(n) ?? []), word]);
      }
    }
  }

  const printedOf = new Map(lists.map(book => [book.id, book.lektionen]));
  const books = [...new Set([...printedOf.keys(), ...homes.keys()])].sort().map(id => {
    const [, level, part] = BOOK_ID.exec(id);
    const list = printedOf.get(id);
    const label = `${level.toUpperCase()}.${part}`;
    const his = homes.get(id) ?? new Map();
    const printed = new Map((list ?? []).map(one => [one.n, one]));
    const numbers = [...new Set([...printed.keys(), ...his.keys()])].sort((a, b) => a - b);

    return {
      id,
      level: level.toUpperCase(),
      title: `${SERIES} ${label}`,
      label,
      hasList: Boolean(list),
      lektionen: numbers.map(n => {
        const own = his.get(n) ?? [];

        if (!list) {
          return { n, title: '', words: own, extra: [] };
        }

        const asked = once((printed.get(n)?.words ?? []).map(word => mine.get(word.key) ?? unmet(word, markOf)));
        const keys = new Set(asked.map(word => word.key));

        return { n, title: printed.get(n)?.title ?? '', words: asked, extra: own.filter(word => !keys.has(word.key)) };
      }),
    };
  });
  const levels = [...new Set(books.map(book => book.level))];

  return levels.map(level => ({ level, books: books.filter(book => book.level === level) }));
};

/** Every word of a book once, the printed ones before his own. */
export const wordsOfBook = book =>
  once([...book.lektionen.flatMap(one => one.words), ...book.lektionen.flatMap(one => one.extra)]);

/** The book he learns from now: the last one that holds a word of his; with none, the first book. */
export const currentBook = levels => {
  const books = levels.flatMap(one => one.books);

  return (
    books.filter(book => book.lektionen.some(one => [...one.words, ...one.extra].some(word => !word.isNew))).at(-1) ??
    books[0] ??
    null
  );
};

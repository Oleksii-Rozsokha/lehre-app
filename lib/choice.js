// The choice «level, book, Lektion»: one for the Wörterbuch, the Quiz and the Grammatik (which has no
// Lektionen), kept in this browser.
// A book is remembered for each level and a Lektion for each book, so going back finds it again.

import { currentBook } from './course.js';

const KEY = 'lehre:choice';

const isMap = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const parse = text => {
  try {
    const kept = JSON.parse(text ?? 'null');

    if (kept?.v === 1 && isMap(kept.books) && isMap(kept.lektionen)) {
      return kept;
    }
  } catch (error) {
    // not ours, or broken: as if nothing had been chosen
  }

  return { v: 1, level: null, books: {}, lektionen: {} };
};

/** @param {Pick<Storage, 'getItem' | 'setItem'>} storage */
export const createChoice = storage => {
  let kept = null;

  const read = () => {
    if (!kept) {
      let text = null;

      try {
        text = storage.getItem(KEY);
      } catch (error) {
        // a browser that keeps nothing: the choice lives as long as the page
      }

      kept = parse(text);
    }

    return kept;
  };
  const write = next => {
    kept = next;

    try {
      storage.setItem(KEY, JSON.stringify(next));
    } catch (error) {
      // the same: it still holds for this visit
    }
  };

  return {
    /**
     * What is chosen among the levels there are: { level, book, n }; n null = the whole book. With
     * nothing chosen yet, the book he learns from now. null when there is no book at all.
     * @param {ReturnType<typeof import('./course.js').courseOf>} levels
     */
    of: levels => {
      const { level, books, lektionen } = read();
      const now = currentBook(levels);
      const shelf = levels.find(one => one.level === level) ?? levels.find(one => one.level === now?.level);

      if (!shelf) {
        return null;
      }

      const book =
        shelf.books.find(one => one.id === books[shelf.level]) ??
        shelf.books.find(one => one.id === now?.id) ??
        shelf.books[0];
      const n = lektionen[book.id];

      return { level: shelf.level, book, n: book.lektionen.some(one => one.n === n) ? n : null };
    },
    pickLevel: level => write({ ...read(), level }),
    pickBook: book => write({ ...read(), level: book.level, books: { ...read().books, [book.level]: book.id } }),
    /** n null = the whole book */
    pickLektion: (book, n) =>
      write({
        ...read(),
        level: book.level,
        books: { ...read().books, [book.level]: book.id },
        lektionen: { ...read().lektionen, [book.id]: n },
      }),
  };
};

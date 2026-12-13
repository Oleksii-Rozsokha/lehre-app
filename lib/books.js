// The grammar's shelves: the books the base holds, in the order he reads them (the course's books,
// then «Extra», then anything of another name), each with the name the page shows for it.
// The base keeps checked books in grammar/ and drafts nobody has checked yet in grammar-draft/.

const LEVEL = /^([abc])(\d)-(\d)\.md$/i;
/** grammar outside the books */
const EXTRA = 'outside-books.md';

/** a2-1.md → «A2.1» · outside-books.md → «Extra» · another name as it is, without «.md» */
export const bookLabel = name => {
  const found = LEVEL.exec(name);

  if (found) {
    return `${found[1].toUpperCase()}${found[2]}.${found[3]}`;
  }

  return name === EXTRA ? 'Extra' : name.replace(/\.md$/, '');
};

const rank = name => {
  const found = LEVEL.exec(name);

  if (found) {
    return [0, `${found[1].toLowerCase()}${found[2]}${found[3]}`];
  }

  return name === EXTRA ? [1, ''] : [2, name];
};

/**
 * The shelf that opens when none is asked for: the one he opened last; before any, the book of the
 * highest level (where he is learning now), never «Extra»; with no such book, the first shelf.
 * @param {{ name: string }[]} shelves in the shelves' order (bookShelves)
 * @param {string} last the name he opened last, as the browser kept it
 */
export const defaultShelf = (shelves, last) =>
  shelves.find(shelf => shelf.name === last) ??
  shelves.filter(shelf => LEVEL.test(shelf.name)).at(-1) ??
  shelves[0] ??
  null;

/**
 * [{ name, label, draft }] in the shelves' order. A file that stands in both folders is the
 * checked one: its draft is left out.
 * @param {string[]} checked the names in grammar/
 * @param {string[]} drafts the names in grammar-draft/
 */
export const bookShelves = (checked, drafts = []) => {
  const taken = new Set(checked);

  return [
    ...checked.map(name => ({ name, label: bookLabel(name), draft: false })),
    ...drafts.filter(name => !taken.has(name)).map(name => ({ name, label: bookLabel(name), draft: true })),
  ].sort((a, b) => {
    const [x, y] = [rank(a.name), rank(b.name)];

    return x[0] - y[0] || x[1].localeCompare(y[1]);
  });
};

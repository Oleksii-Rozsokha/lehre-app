// His words as the page shows them: the lists, the counts, the shelves. Pure functions over the
// files of the private base (base-contract §1): vocabulary.json and instructions.json (arrays of
// { key, de, uk, note, mark, group, section, forms? }), lektion.json ({ v: 1, words: { key: [«A1.1 L7»] } })
// and days/<day>.json (an array of keys). The rules are those of tools/phone_pages.py.

export const MARKS = ['', '✓', '✓✓', '✓✓✓', '✗'];

/** vocabulary.json's groups in the order of the «all words» list (phone_pages.py GROUPS). */
export const GROUPS = [
  'noun',
  'verb',
  'adj',
  'adv',
  'pron',
  'prep',
  'num',
  'quest',
  'small',
  'name',
  'phrase',
  'instr',
];

const isText = value => typeof value === 'string';

/**
 * The rows of vocabulary.json or instructions.json, checked: a file the page cannot trust is an
 * Error naming the first bad row, never a half-shown list. `isCounted`: the rows carry no mark, it is
 * counted from the base (lib/mark-source.js).
 * @returns {Array<{key: string, de: string, uk: string, note: string, mark: string, group: string, section: string, forms?: string}>}
 */
export const parseWords = (raw, name = 'the word file', isCounted = false) => {
  if (!Array.isArray(raw)) {
    throw new Error(`${name}: not a list`);
  }

  const seen = new Set();

  raw.forEach((row, index) => {
    const where = `${name}, row ${index + 1}`;

    if (!row || typeof row !== 'object') {
      throw new Error(`${where}: not an entry`);
    }

    for (const field of ['key', 'de', 'uk', 'note', 'group', ...(isCounted ? [] : ['mark'])]) {
      if (!isText(row[field])) {
        throw new Error(`${where}: «${field}» is missing`);
      }
    }

    if (!row.key) {
      throw new Error(`${where}: an empty key`);
    }

    // a mark in one file and none in the other: neither form
    if (isCounted ? row.mark !== undefined : !MARKS.includes(row.mark)) {
      throw new Error(`${where} (${row.key}): an unknown mark «${row.mark}»`);
    }

    if (!GROUPS.includes(row.group)) {
      throw new Error(`${where} (${row.key}): an unknown group «${row.group}»`);
    }

    if (seen.has(row.key)) {
      throw new Error(`${where}: the key «${row.key}» stands twice`);
    }

    seen.add(row.key);
  });

  return raw;
};

/** known = ✓✓✓ · learning = ✓ or ✓✓ · missed = ✗ · fresh = no mark yet */
export const stateOf = mark =>
  mark === '✓✓✓' ? 'known' : mark === '✗' ? 'missed' : mark === '' ? 'fresh' : 'learning';

/** The same for a word of a Lektion; unmet = a book word that is not in his database and has no mark. */
export const stateOfWord = word => (word.isNew && !word.mark ? 'unmet' : stateOf(word.mark));

/** The parts of the state bar; they always add up to `total`. */
export const counts = words => {
  const sum = { total: words.length, known: 0, learning: 0, missed: 0, fresh: 0, unmet: 0 };

  for (const word of words) {
    sum[stateOfWord(word)] += 1;
  }

  return sum;
};

/** [{ group, words }] in GROUPS' order; a group with no word is left out. */
export const byGroup = words =>
  GROUPS.map(group => ({ group, words: words.filter(word => word.group === group) })).filter(
    shelf => shelf.words.length > 0,
  );

/** The words of one day file, in the file's order; a key with no entry any more is skipped. */
export const ofDay = (words, keys) => {
  const byKey = new Map(words.map(word => [word.key, word]));

  return keys.map(key => byKey.get(key)).filter(Boolean);
};

/** days/2026-12-11.json → «11.12»; another name comes back as it is. */
export const dayLabel = name => {
  const found = /^(\d{4})-(\d{2})-(\d{2})(?:\.json)?$/.exec(name);

  return found ? `${found[3]}.${found[2]}` : name;
};

/** der · die · das, or '' for a word that has none */
export const articleOf = word => (word.group === 'noun' ? (/^(der|die|das) /.exec(word.de)?.[1] ?? '') : '');

/**
 * The filter: inside one set «or», between the sets «and»; an empty set holds nothing back.
 * @param {{ groups: Set<string>, articles: Set<string> }} filter
 */
export const filterWords = (words, { groups, articles }) =>
  words.filter(
    word => (!groups.size || groups.has(word.group)) && (!articles.size || articles.has(articleOf(word))),
  );

/** weakest first; a word he has not met comes after the ones waiting for their first mark */
const STRENGTH = { missed: 0, fresh: 1, unmet: 2 };
const strengthOf = word => STRENGTH[stateOfWord(word)] ?? 2 + word.mark.length;
const byLetters = word => word.de.replace(/^(der|die|das) /, '');

/** The four orders: book (as they come) · az · weak · strong; equals keep the order they came in. */
export const sortWords = (words, order) => {
  if (order === 'az') {
    return [...words].sort((a, b) => byLetters(a).localeCompare(byLetters(b), 'de'));
  }

  if (order === 'weak') {
    return [...words].sort((a, b) => strengthOf(a) - strengthOf(b));
  }

  return order === 'strong' ? [...words].sort((a, b) => strengthOf(b) - strengthOf(a)) : words;
};

const fold = text =>
  text
    .normalize('NFC')
    .toLowerCase()
    .replace(/ä/g, 'a')
    .replace(/ö/g, 'o')
    .replace(/ü/g, 'u')
    .replace(/ß/g, 'ss');

/**
 * The search field: a word stays when its German or its Ukrainian holds the typed text, capitals
 * aside; a German letter typed without its umlaut still finds the word («schon» finds «schön»).
 */
export const search = (words, typed) => {
  const wanted = fold(typed.trim());

  return wanted
    ? words.filter(word => fold(word.de).includes(wanted) || fold(word.uk).includes(wanted))
    : words;
};

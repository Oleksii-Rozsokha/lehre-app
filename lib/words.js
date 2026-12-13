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

/** The shelf of words that stand in no Lektion. */
export const NO_LEKTION = '';

const isText = value => typeof value === 'string';

/**
 * The rows of vocabulary.json or instructions.json, checked: a file the page cannot trust is an
 * Error naming the first bad row, never a half-shown list.
 * @returns {Array<{key: string, de: string, uk: string, note: string, mark: string, group: string, section: string, forms?: string}>}
 */
export const parseWords = (raw, name = 'the word file') => {
  if (!Array.isArray(raw)) {
    throw new Error(`${name}: not a list`);
  }

  const seen = new Set();

  raw.forEach((row, index) => {
    const where = `${name}, row ${index + 1}`;

    if (!row || typeof row !== 'object') {
      throw new Error(`${where}: not an entry`);
    }

    for (const field of ['key', 'de', 'uk', 'note', 'mark', 'group']) {
      if (!isText(row[field])) {
        throw new Error(`${where}: «${field}» is missing`);
      }
    }

    if (!row.key) {
      throw new Error(`${where}: an empty key`);
    }

    if (!MARKS.includes(row.mark)) {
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

/** The four parts of the state bar; they always add up to `total`. */
export const counts = words => {
  const sum = { total: words.length, known: 0, learning: 0, missed: 0, fresh: 0 };

  for (const word of words) {
    sum[stateOf(word.mark)] += 1;
  }

  return sum;
};

/**
 * The queue: words with no mark at all, in the file's order. `sent` = the keys already answered
 * on this device and not yet taken in by the PC: hidden, so one word is not asked twice.
 */
export const queue = (words, sent = new Set()) =>
  words.filter(word => word.mark === '' && !sent.has(word.key));

export const missed = words => words.filter(word => word.mark === '✗');

/** [{ group, words }] in GROUPS' order; a group with no word is left out. */
export const byGroup = words =>
  GROUPS.map(group => ({ group, words: words.filter(word => word.group === group) })).filter(
    shelf => shelf.words.length > 0,
  );

/** «A1.1 L7» → [1, 1, 7], for the order of the shelves; a name of another form goes last. */
const lektionOrder = name => {
  const found = /^A(\d)\.(\d) L(\d+)$/.exec(name);

  return found ? found.slice(1).map(Number) : [99, 99, 99];
};

const compareLektion = (a, b) => {
  const [x, y] = [lektionOrder(a), lektionOrder(b)];

  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2] || a.localeCompare(b);
};

/**
 * [{ lektion, words }]: every Lektion that lists a word gets it (a word may stand on several
 * shelves); the words of no Lektion come last, under NO_LEKTION.
 * @param {{ v: number, words: Record<string, string[]> }} file lektion.json
 */
export const byLektion = (words, file) => {
  const shelves = new Map();
  const none = [];

  for (const word of words) {
    const homes = file?.words?.[word.key] ?? [];

    if (homes.length === 0) {
      none.push(word);
    }

    for (const home of homes) {
      shelves.set(home, [...(shelves.get(home) ?? []), word]);
    }
  }

  return [
    ...[...shelves.keys()].sort(compareLektion).map(lektion => ({ lektion, words: shelves.get(lektion) })),
    ...(none.length ? [{ lektion: NO_LEKTION, words: none }] : []),
  ];
};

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

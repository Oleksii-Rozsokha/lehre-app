// His marks, counted from the private base: the newest book of marks (the state at the end of a finished
// day) and what came after it, the page's answers and the chat's marks. Nothing is written back: an
// answer is the record, the mark follows from it, so two devices cannot overwrite each other.
// The PC counts the same way (tools/phone_marks.py there): both run test/mark-cases.json and
// test/base-cases.json, whose answers come from the PC's own records. Pure functions.
//
//   marks/<day>.json             a book: { key: '✓✓' }, marked words only; the first one and the newest
//   grading/<day>.json           his switches from that day on
//   chat/<day>.jsonl             { t, key, res: ok | miss | slip, by: chat | chat-fix }, lines only added
//   answers/<day>/<quiz>.jsonl   this page's answers; the PC moves them to taken/<day>/ with the book that holds their
//                                day. A file of a later day there is counted like the others

import { isLine, parseGrading, validateEvent, verdictOf } from './grading.js';

const PLACES = [
  ['marks', /^marks\/([^/]+)\.json$/],
  ['grading', /^grading\/([^/]+)\.json$/],
  ['chat', /^chat\/([^/]+)\.jsonl$/],
  ['answers', /^answers\/([^/]+)\/([^/]+)\.jsonl$/],
  ['taken', /^taken\/([^/]+)\/([^/]+)\.jsonl$/],
];
const ANSWER_FIELDS = new Set(
  'v id t lesson ex type ev sit batch key q typed want cls notes repeat learn'.split(' '),
);
const CHAT_FIELDS = 'by,key,res,t';
const TIME = /^\d{2}:\d{2}:\d{2}$/;
/** a character cut in two: the PC could not print it, so such a line counts nowhere */
const HALF = /\p{Surrogate}/u;

const UP = { '': '✓', '✗': '✓', '✓': '✓✓', '✓✓': '✓✓✓', '✓✓✓': '✓✓✓' };
const RESULT = { right: 'ok', slip: 'slip', mistake: 'miss' };

/** One day's result on a mark: a miss crosses any mark, a slip holds it, a clean answer is one step up. */
const moved = (mark, result) => (result === 'miss' ? '✗' : result === 'slip' ? mark : UP[mark]);

const isDay = text => {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(text) ? new Date(`${text}T00:00:00Z`) : new Date(NaN);

  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(text);
};

/** A path of the base that a count reads: { kind, day, name }, or null. */
const placeOf = path => {
  for (const [kind, form] of PLACES) {
    const found = form.exec(path);

    if (found) {
      return isDay(found[1]) ? { kind, day: found[1], name: found[2] ?? '' } : null;
    }
  }

  return null;
};

const newestBook = places =>
  places.filter(({ kind }) => kind === 'marks').map(({ day }) => day).sort().at(-1);

/**
 * Of all the paths of the base, those the page must read for its marks: the newest book, every grading/ and
 * answers/ file, what chat/ and taken/ hold of the days after the book. (A file in answers/ of a day the book has
 * closed only says which words are waiting.)
 */
export const filesToCount = paths => {
  const placed = paths.map(path => ({ path, ...placeOf(path) })).filter(({ kind }) => kind);
  const book = newestBook(placed);

  return placed
    .filter(({ kind, day }) =>
      kind === 'marks' ? day === book : kind === 'chat' || kind === 'taken' ? day > (book ?? '') : true,
    )
    .map(({ path }) => path);
};

const isAnswer = line =>
  line?.ev === 'quiz' &&
  line.v === 4 &&
  line.sit !== undefined &&
  Object.keys(line).every(field => ANSWER_FIELDS.has(field)) &&
  validateEvent(line).ok &&
  ![line.key, line.q, line.typed, ...line.want].some(text => HALF.test(text));

const isChatLine = line =>
  Object.keys(line ?? {}).sort().join() === CHAT_FIELDS &&
  typeof line.key === 'string' &&
  TIME.test(line.t) &&
  ['ok', 'miss', 'slip'].includes(line.res) &&
  ['chat', 'chat-fix'].includes(line.by);

/** The good lines of a file, in its order; a torn or foreign one is passed over (the PC names it). */
const linesOf = (text, isGood) =>
  text.split('\n').flatMap(raw => {
    try {
      const line = JSON.parse(raw);

      return isGood(line) ? [line] : [];
    } catch (error) {
      return [];
    }
  });

const readBook = ({ day, text }) => {
  const name = `marks/${day}.json`;
  let raw;

  try {
    raw = JSON.parse(text);
  } catch (error) {
    throw new Error(`${name} is not JSON (${error.message})`);
  }

  const isMark = mark => Boolean(mark) && Object.hasOwn(UP, mark);

  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || !Object.values(raw).every(isMark)) {
    throw new Error(`${name}: not a book of marks`);
  }

  return new Map(Object.entries(raw));
};

/** day → his switches on that day: the newest grading/ not after it */
const switchesOf = places => {
  const all = places.filter(({ kind }) => kind === 'grading').sort((a, b) => (a.day < b.day ? -1 : 1));

  return day => {
    const last = all.filter(one => one.day <= day).at(-1);

    if (!last) {
      throw new Error(`no grading/ for ${day}`);
    }

    const switches = parseGrading(last.text);

    if (switches instanceof Error) {
      throw new Error(`grading/${last.day}.json: ${switches.message}`);
    }

    return switches;
  };
};

/**
 * One day: key → its result (ok | miss | slip). The first one by the clock decides, so a line that stands in two
 * files (two tabs, a reply that was lost) changes nothing; a whole sentence only the chat can judge closes
 * the word for the page's later answers, until the chat's line. The chat's last correction (the last LINE, whatever
 * its time) stands above all.
 * answers: the lines in their files' order · chat: the lines of the chat's file
 */
const resultsOf = ({ answers, chat }, gradingOf) => {
  const results = new Map();
  const closed = new Set();
  // equal times keep this order: the files', the chat's lines after them
  const inTime = [...answers, ...chat.filter(({ by }) => by === 'chat')].sort((a, b) =>
    a.t === b.t ? 0 : a.t < b.t ? -1 : 1,
  );

  for (const { key, res, cls, notes = [] } of inTime) {
    const isChat = res !== undefined;

    if (results.has(key) || (closed.has(key) && !isChat)) {
      continue;
    }

    const result = isChat ? res : RESULT[verdictOf(cls, notes, gradingOf(), isLine(key))];

    if (result) {
      results.set(key, result);
    } else {
      closed.add(key);
    }
  }

  for (const { key, res, by } of chat) {
    if (by === 'chat-fix') {
      results.set(key, res);
    }
  }

  return results;
};

/**
 * The marks as they stand.
 * @param {{ files: Record<string, string>, unsent?: { path: string, text: string }[], today: string }} state
 *   files: path → text, every path filesToCount names: undefined for one that could not be read, never left out ·
 *   unsent: the answer files still in this browser · today: its day
 * @returns {{ book: string, marks: Map<string, string>, waiting: Set<string>, today: Set<string> }}
 *   marks: the marked words only · waiting: words with an answer of a day the book has closed already, or of a
 *   day that has not come: it moves no mark until the PC counts it · today: words answered or marked today,
 *   whose mark moves no more until tomorrow (but for a sentence the chat still has to judge)
 * Throws an Error that names the file when one was not read, when there is no book to count from, or no switches
 * to judge by: never «no mark», nor a mark without that file, instead.
 */
export const countMarks = ({ files, unsent = [], today }) => {
  const all = { ...files, ...Object.fromEntries(unsent.map(({ path, text }) => [path, text])) };
  const placed = Object.entries(all)
    .map(([path, text]) => ({ ...placeOf(path), text }))
    .filter(({ kind }) => kind)
    .sort((a, b) => (a.name === b.name ? 0 : a.name < b.name ? -1 : 1));
  const lost = Object.keys(all).find(path => placeOf(path) && typeof all[path] !== 'string');
  const book = newestBook(placed);

  if (lost) {
    throw new Error(`${lost}: not read`);
  }

  if (!book) {
    throw new Error('no book of marks (marks/<day>.json)');
  }

  const marks = readBook(placed.find(({ kind, day }) => kind === 'marks' && day === book));
  const gradingOf = switchesOf(placed);
  const days = new Map();
  const waiting = new Set();

  for (const { kind, day, text } of placed) {
    if (kind === 'marks' || kind === 'grading') {
      continue;
    }

    const lines = linesOf(text, kind === 'chat' ? isChatLine : isAnswer);

    if (day <= book || day > today) {
      // what chat/ and taken/ hold of such a day is in the book, or comes with it
      (kind === 'answers' ? lines : []).forEach(({ key }) => waiting.add(key));
      continue;
    }

    const held = days.get(day) ?? { answers: [], chat: [] };

    held[kind === 'chat' ? 'chat' : 'answers'].push(...lines);
    days.set(day, held);
  }

  for (const day of [...days.keys()].sort()) {
    for (const [key, result] of resultsOf(days.get(day), () => gradingOf(day))) {
      marks.set(key, moved(marks.get(key) ?? '', result));
    }
  }

  const { answers = [], chat = [] } = days.get(today) ?? {};

  return {
    book,
    marks: new Map([...marks].filter(([, mark]) => mark)),
    waiting,
    today: new Set([...answers, ...chat].map(({ key }) => key)),
  };
};

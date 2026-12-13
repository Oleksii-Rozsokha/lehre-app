// The quiz of the queue: which words a batch asks, one answer with its verdict, and a finished
// batch as the file the PC takes in. Pure functions; the grading itself is the site's
// (lib/grading.js), so the page and the PC's reader judge an answer alike.

import {
  ATTEMPT_LOG_VERSION,
  classify,
  dbItems,
  isLine,
  localDay,
  localTime,
  quizEvent,
  retypeMatches,
  validateEvent,
  verdictOf,
} from './grading.js';
import { queue } from './words.js';

export const BATCH_SIZE = 15;

/** A quiz he starts himself over the whole database: what its lines are logged under. */
const OPEN = { n: 0, level: 'database' };

const newId = () => crypto.randomUUID();

const lineOf = (item, typed, result, { sit, batch, now }) =>
  validateEvent({
    v: ATTEMPT_LOG_VERSION,
    id: newId(),
    t: localTime(now),
    ...quizEvent(OPEN, batch, item, typed, result, sit),
  });

/**
 * The words the quiz may ask, as questions: the queue without the hidden ones. A word whose answer
 * could not be written down (too long a key, no Ukrainian) is left out here, before it is asked.
 */
export const questionsOf = (words, hidden = new Set()) =>
  dbItems(new Map(queue(words, hidden).map(word => [word.key, word])), 0).filter(
    item => lineOf(item, 'x', classify('x', item), { sit: newId(), batch: 1, now: new Date() }).ok,
  );

/** key → the place of its day, 0 = the newest. `days`: the keys of each day read, the newest first. */
const placesOf = days => {
  const places = new Map();

  days.forEach((keys, index) =>
    keys.forEach(key => {
      if (!places.has(key)) {
        places.set(key, index);
      }
    }),
  );

  return places;
};

/** True when a batch can be filled from the days read so far: an older day would add nothing. */
export const isFilled = (questions, days, size = BATCH_SIZE) => {
  const places = placesOf(days);

  return questions.filter(item => !item.learn && places.has(item.key)).length >= size;
};

/**
 * The batch: the newest days first (what his last lessons brought), inside a day by chance; a word
 * of no day after them; the words flagged for learning last of all.
 */
export const pickBatch = (questions, days, { size = BATCH_SIZE, random = Math.random } = {}) => {
  const places = placesOf(days);

  return questions
    .map(item => ({ item, place: places.get(item.key) ?? days.length, draw: random() }))
    .sort((a, b) => Number(a.item.learn) - Number(b.item.learn) || a.place - b.place || a.draw - b.draw)
    .slice(0, size)
    .map(({ item }) => item);
};

/**
 * A batch under way. It holds its questions whole, so it can go on at the next visit whatever the
 * base says by then. `to` = the repository its answers are meant for.
 */
export const startRun = ({ items, to, sit = newId(), batch = 1 }) => ({ v: 1, to, sit, batch, items, answers: [] });

/** The question on the screen, or null: every one is answered. */
export const currentItem = run => run.items[run.answers.length] ?? null;

/**
 * His answer to the current question: the run with one more line. Only this first answer is ever
 * written down; what he types after a miss is practice.
 */
export const answerRun = (run, typed, { dontKnow = false, now = new Date() } = {}) => {
  const item = currentItem(run);
  const checked = lineOf(item, typed, classify(typed, item, dontKnow), { sit: run.sit, batch: run.batch, now });

  if (!checked.ok) {
    throw new Error(`«${item.key}»: ${checked.reason}`);
  }

  return { ...run, answers: [...run.answers, { day: localDay(now), line: checked.value }] };
};

const MATCH_NOTES = ['article', 'umlaut', 'case'];

/**
 * What the screen says of an answer, by his switches (grading.json):
 * verdict right · slip · mistake · chat (a whole sentence that is not right: no page can judge it);
 * notes = what was off, for a right answer and a slip; needsRetype = the right form is typed again.
 */
export const gradeOf = ({ key, cls, notes = [] }, grading) => {
  const verdict = verdictOf(cls, notes, grading, isLine(key));
  const isPassed = verdict === 'right' || verdict === 'slip';

  return {
    verdict,
    isDontKnow: cls === 'dontknow',
    notes: isPassed ? [...MATCH_NOTES, 'near'].filter(note => notes.includes(note)) : [],
    needsRetype: !isPassed,
    // what his switches call a mistake must be right in the retyped form too
    exact: MATCH_NOTES.filter(
      note => grading[note] === 'mistake' || (grading[note] === 'slip' && grading.slip === 'cross'),
    ),
  };
};

export const isRetyped = (typed, item, grade) => retypeMatches(typed, item, grade.exact);

/** How a batch went: { right, slip, mistake, dontknow, chat, total }, the answered ones only. */
export const countsOf = (run, grading) => {
  const sum = { right: 0, slip: 0, mistake: 0, dontknow: 0, chat: 0, total: run.answers.length };

  for (const { line } of run.answers) {
    const { verdict, isDontKnow } = gradeOf(line, grading);

    sum[isDontKnow ? 'dontknow' : verdict] += 1;
  }

  return sum;
};

/**
 * A batch as the files it becomes, each created once and never changed. The day stands in the
 * folder's name only, so a batch over midnight gives a file in each of the two days. The name ends in
 * the id of the file's last line: the same batch answered on in two tabs gives two files, and neither
 * hides the other (the PC takes a line that stands in both once, by its id).
 * @returns {Array<{ to: string, path: string, keys: string[], text: string }>}
 */
export const filesOf = run => {
  const byDay = new Map();

  for (const { day, line } of run.answers) {
    byDay.set(day, [...(byDay.get(day) ?? []), line]);
  }

  return [...byDay].map(([day, lines]) => ({
    to: run.to,
    path: `answers/${day}/${run.sit}-b${run.batch}-${lines.at(-1).id}.jsonl`,
    keys: lines.map(line => line.key),
    text: lines.map(line => `${JSON.stringify(line)}\n`).join(''),
  }));
};

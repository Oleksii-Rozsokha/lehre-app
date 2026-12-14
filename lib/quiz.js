// The quiz: which words a batch asks and in what order, one answer with its verdict, and a finished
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

export const BATCH_SIZE = 15;

/**
 * The site's classify, asked for each accepted form by itself. Asked for all of them at once it stops
 * at the first form whose article is another one, and «der X» of a word kept as «das X / der X» came out
 * wrong. The form that fits best counts: a match before a miss, then the one with the fewest notes.
 */
const classifyBest = (typed, item, dontKnow = false) => {
  const tried = item.want.map(form => classify(typed, { ...item, want: [form] }, dontKnow));
  const [match] = tried.filter(one => one.cls === 'match').sort((a, b) => a.notes.length - b.notes.length);

  // no form fits: «near» when any of them is near
  return match ?? tried.find(one => one.notes.includes('near')) ?? tried[0];
};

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
 * A word as a question, or null when its answer could not be written down (too long a key, no
 * Ukrainian): it is left out before it is asked.
 */
const questionOf = word => {
  const [item] = dbItems(new Map([[word.key, word]]), 0);

  return lineOf(item, 'x', classifyBest('x', item), { sit: newId(), batch: 1, now: new Date() }).ok ? item : null;
};

/** Every word that can be asked, learned or not, each once. */
export const questionsOf = words => [...new Map(words.map(word => [word.key, word])).values()].map(questionOf).filter(Boolean);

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

const isFresh = item => item.mark === '';

/** True when a batch can be filled from the days read so far: an older day would add nothing. */
export const isFilled = (questions, days, size = BATCH_SIZE) => {
  const places = placesOf(days);
  const fresh = questions.filter(isFresh);

  return (
    fresh.length <= size || fresh.filter(item => !item.learn && places.has(item.key)).length >= size
  );
};

const STRENGTH = { '': 0, '✗': 1, '✓': 2, '✓✓': 3, '✓✓✓': 4 };

/**
 * The questions in the order they are asked: the words with no mark (the newest day first, a word of
 * no day after them, those flagged for learning last), then the marked ones from the weakest up; by
 * chance among equals. `answered` = the words whose answer is still on its way to a mark: last of all ·
 * `asked` = those that had an answer and can have no mark yet: no longer among the first.
 */
export const orderOf = (
  questions,
  { days = [], answered = new Set(), asked = new Set(), random = Math.random } = {},
) => {
  const places = placesOf(days);
  const rank = item => [
    Number(answered.has(item.key)),
    asked.has(item.key) ? STRENGTH['✗'] : STRENGTH[item.mark],
    isFresh(item) ? Number(item.learn) : 0,
    isFresh(item) ? (places.get(item.key) ?? days.length) : 0,
    random(),
  ];

  return questions
    .map(item => ({ item, rank: rank(item) }))
    .sort((a, b) => a.rank.map((value, index) => value - b.rank[index]).find(Boolean) ?? 0)
    .map(({ item }) => item);
};

/**
 * A batch under way. It holds its questions whole, so it can go on at the next visit whatever the
 * base says by then. `to` = the repository its answers are meant for · plan = what the quiz is over
 * (js/views/quiz.js), for its next batch · asked = the keys answered in its earlier batches · again = the keys
 * already answered that day, in whichever quiz: such an answer does not move the mark.
 */
export const startRun = ({ items, to, plan = null, asked = [], again = [], sit = newId(), batch = 1 }) => ({
  v: 1,
  to,
  sit,
  batch,
  plan,
  asked,
  again,
  items,
  answers: [],
});

/** The keys a quiz has had an answer to, this batch and the ones before it; a question he left is not one. */
export const askedOf = run => [...(run.asked ?? []), ...run.answers.map(({ line }) => line.key)];

/** What the quiz still has to ask after this batch. */
export const leftOf = (questions, run) => {
  const asked = new Set(askedOf(run));

  return questions.filter(item => !asked.has(item.key));
};

/** The question on the screen, or null: every one is answered. */
export const currentItem = run => run.items[run.answers.length] ?? null;

/**
 * His answer to the current question: the run with one more line. Only this first answer is ever
 * written down; what he types after a miss is practice.
 */
export const answerRun = (run, typed, { dontKnow = false, now = new Date() } = {}) => {
  const item = currentItem(run);
  const checked = lineOf(item, typed, classifyBest(typed, item, dontKnow), { sit: run.sit, batch: run.batch, now });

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

/** The right form is typed again: any of the accepted ones will do. */
export const isRetyped = (typed, item, grade) =>
  item.want.some(form => retypeMatches(typed, { ...item, want: [form] }, grade.exact));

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

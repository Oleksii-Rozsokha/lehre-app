// Where a word's mark comes from: the ONE place that knows it. Everything that shows a mark (the pills,
// the counts, what a quiz asks first, the result's «✓ → ✓✓») reads what this gives.
// Two forms of the base. The older one: the mark stands in the word's row and the PC sets it; an answer
// given here moves nothing until then. The other one (base.isCounted): the rows carry no mark, it is
// counted from the base's files and this browser's own answers (lib/marks.js), so it moves at once.

import { parseGrading } from './grading.js';
import { countMarks } from './marks.js';

const ANSWERS = /^(answers|taken)\/(\d{4}-\d{2}-\d{2})\//;
const SWITCHES = /^grading\/(\d{4}-\d{2}-\d{2})\.json$/;

const keysOf = text =>
  text.split('\n').flatMap(line => {
    try {
      const { key } = JSON.parse(line);

      return typeof key === 'string' ? [key] : [];
    } catch (error) {
      // the end of the file, or a broken line: that one is the PC's to report
      return [];
    }
  });

/** His switches for an answer given today: { grading, gradingProblem }; never a default in their place. */
const switchesOf = ({ files, isCounted }, day) => {
  const path = isCounted
    ? Object.keys(files).filter(one => SWITCHES.exec(one)?.[1] <= day).sort().at(-1)
    : 'grading.json';
  const switches = parseGrading(files[path]?.text ?? undefined);

  return switches instanceof Error
    ? { grading: null, gradingProblem: `${path ?? 'grading/'}: ${switches.message}` }
    : { grading: switches, gradingProblem: null };
};

/** The older form: marks from the rows; the answers only say which words had one. */
const fromRows = ({ files }, own, day) => {
  const read = Object.entries(files).filter(([path, { text }]) => ANSWERS.test(path) && typeof text === 'string');
  const all = [...read.map(([path, { text }]) => [path, text]), ...own.map(({ path, text }) => [path, text])].map(
    ([path, text]) => ({ place: ANSWERS.exec(path), keys: keysOf(text) }),
  );
  const keysWhere = isWanted => new Set(all.filter(({ place }) => isWanted(place)).flatMap(({ keys }) => keys));

  return {
    isLive: false,
    problem: null,
    of: entry => entry.mark ?? '',
    waiting: new Set(),
    unmarked: keysWhere(([, folder]) => folder === 'answers'),
    asked: keysWhere(() => true),
    today: keysWhere(([, , of]) => of === day),
  };
};

/**
 * @param {{ base: object, own?: { path: string, text: string }[], day: string }} state
 *   base: lib/base.js · own: this browser's answer files, the unsent ones and those sent since the base was
 *   read · day: today
 * @returns {{ isLive: boolean, problem: string | null, of: (entry: { key: string }) => string,
 *   waiting: Set<string>, unmarked: Set<string>, asked: Set<string>, today: Set<string>,
 *   grading: object | null, gradingProblem: string | null }}
 *   isLive: a mark moves with the answer · problem: the marks cannot be told, and why: then nothing is shown as
 *   a mark · waiting: an answer of a day that is closed already; its mark comes with the PC · unmarked: answered,
 *   and not to be asked again today · asked: had an answer here · today: answered today, the next answer moves nothing
 */
export const markSource = ({ base, own = [], day }) => {
  const switches = switchesOf(base, day);

  if (!base.isCounted) {
    return { ...fromRows(base, own, day), ...switches };
  }

  try {
    const { marks, waiting, today } = countMarks({
      // a file that could not be read goes in as undefined: the count stops there and names it
      files: Object.fromEntries(Object.entries(base.files).map(([path, { text }]) => [path, text ?? undefined])),
      unsent: own,
      today: day,
    });
    const unmarked = new Set([...waiting, ...today]);

    return {
      isLive: true,
      problem: null,
      of: ({ key }) => marks.get(key) ?? '',
      waiting,
      unmarked,
      asked: unmarked,
      today,
      ...switches,
    };
  } catch (error) {
    const none = new Set();

    return { isLive: true, problem: error.message, of: () => '', waiting: none, unmarked: none, asked: none, today: none, ...switches };
  }
};

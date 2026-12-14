// Where a word's mark comes from: the ONE place to change when the marks move into a book of their own
// in the base. Everything that shows a mark (the pills, the counts, what a quiz asks first, the
// result's «✓ → ✓✓») reads what this gives.
// Today: the field `mark` of vocabulary.json and instructions.json, set by the PC.

const DAY = /^(?:answers|taken)\/(\d{4}-\d{2}-\d{2})\//;

/**
 * @param {{ answered?: Record<string, string[]>, taken?: Record<string, string[]>,
 *   waiting?: { path: string, keys: string[] }[], day: string }} state
 *   answered: the answer files GitHub has · taken: those the PC has taken in · waiting: those still in this
 *   browser · day: today
 */
export const markSource = ({ answered = {}, taken = {}, waiting = [], day }) => {
  const files = [...Object.entries(answered), ...waiting.map(({ path, keys }) => [path, keys])];
  const all = [...files, ...Object.entries(taken)];

  return {
    /** true = a mark moves as soon as an answer is given, and the result may show from what to what */
    isLive: false,
    /** @param {{ mark: string }} entry of vocabulary.json or instructions.json */
    of: entry => entry.mark,
    /** answered, and the PC has not set the mark yet */
    unmarked: new Set(files.flatMap(([, keys]) => keys)),
    /** answered at least once on the page; a word with no entry in his database shows it nowhere else yet */
    asked: new Set(all.flatMap(([, keys]) => keys)),
    /** answered today, as far as the page can see: only a word's first answer of a day moves its mark */
    today: new Set(all.filter(([path]) => DAY.exec(path)?.[1] === day).flatMap(([, keys]) => keys)),
  };
};

// Where a word's mark comes from: the ONE place to change when the marks move into a book of their own
// in the base. Everything that shows a mark (the pills, the counts, what a quiz asks first, the
// result's «✓ → ✓✓») reads what this gives.
// Today: the field `mark` of vocabulary.json and instructions.json, set by the PC.

const DAY = /^answers\/(\d{4}-\d{2}-\d{2})\//;

/**
 * @param {{ answered?: Record<string, string[]>, waiting?: { path: string, keys: string[] }[], day: string }} state
 *   answered: the answer files GitHub has · waiting: those still in this browser · day: today
 */
export const markSource = ({ answered = {}, waiting = [], day }) => {
  const files = [...Object.entries(answered), ...waiting.map(({ path, keys }) => [path, keys])];

  return {
    /** true = a mark moves as soon as an answer is given, and the result may show from what to what */
    isLive: false,
    /** @param {{ mark: string }} entry of vocabulary.json or instructions.json */
    of: entry => entry.mark,
    /** answered, and the PC has not set the mark yet */
    unmarked: new Set(files.flatMap(([, keys]) => keys)),
    /** answered today, as far as the page can see: only a word's first answer of a day moves its mark */
    today: new Set(files.filter(([path]) => DAY.exec(path)?.[1] === day).flatMap(([, keys]) => keys)),
  };
};

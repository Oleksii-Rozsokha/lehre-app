// The marks as the page counts them, from a clone of the private repository: JSON, key → mark.
//   node tools/marks-of.mjs <the clone's folder> [<day>]     (the day: today unless given)
// The PC holds it against its own: records.py marks-from <that file> says what is apart and writes nothing.
// It only reads the folder.

import fs from 'node:fs';
import path from 'node:path';

import { localDay } from '../lib/grading.js';
import { countMarks, filesToCount } from '../lib/marks.js';

const [folder, today = localDay(new Date())] = process.argv.slice(2);

if (!folder || !fs.existsSync(folder)) {
  console.error('usage: node tools/marks-of.mjs <the clone\'s folder> [<day>]');
  process.exit(2);
}

const paths = fs
  .readdirSync(folder, { recursive: true, withFileTypes: true })
  .filter(entry => entry.isFile())
  .map(entry => path.relative(folder, path.join(entry.parentPath ?? entry.path, entry.name)).split(path.sep).join('/'));
const files = Object.fromEntries(
  filesToCount(paths).map(name => [name, fs.readFileSync(path.join(folder, name), 'utf8')]),
);
const { book, marks, waiting } = countMarks({ files, today });

console.log(JSON.stringify(Object.fromEntries(marks)));
console.error(`book ${book} · files read ${Object.keys(files).length} · marks ${marks.size} · words waiting ${waiting.size}`);

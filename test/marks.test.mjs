// The marks counted from the base (lib/marks.js). The cases are the PC's: every mark in them was given by
// its own records on invented words, and its twin runs the same two files.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { countMarks, filesToCount } from '../lib/marks.js';

const read = name => JSON.parse(fs.readFileSync(new URL(name, import.meta.url), 'utf8'));
const days = read('./mark-cases.json');
const base = read('./base-cases.json');

const plain = marks => Object.fromEntries(marks);
const dayOf = number => `2031-03-${String(number).padStart(2, '0')}`;
/** the first book of these cases stands on the day before their first */
const START = '2031-02-28';
const textOf = lines => lines.map(line => `${JSON.stringify(line)}\n`).join('');

/** The base after the first `count` days of a case: its first book, and a file of answers a day. */
const treeOf = ({ before, days: list }, count) => {
  const files = {
    [`marks/${START}.json`]: JSON.stringify(before),
    [`grading/${START}.json`]: JSON.stringify(days.base),
  };
  let switches = days.base;

  list.slice(0, count).forEach(({ answers, chat, grading }, index) => {
    const day = dayOf(index + 1);

    files[`answers/${day}/a.jsonl`] = textOf(answers);
    files[`chat/${day}.jsonl`] = textOf(chat);

    if (grading) {
      switches = { ...switches, ...grading };
      files[`grading/${day}.json`] = JSON.stringify(switches);
    }
  });

  return files;
};

test('the marks after each day: every case the PC answered', () => {
  assert.equal(days.cases.length, 40);
  assert.equal(days.ruled.length, 3);

  for (const one of [...days.cases, ...days.ruled]) {
    one.days.forEach(({ after }, index) => {
      const { marks, waiting } = countMarks({ files: treeOf(one, index + 1), today: dayOf(index + 1) });

      assert.deepEqual(plain(marks), after, `${one.name}, day ${index + 1}`);
      assert.equal(waiting.size, 0, one.name);
    });
  }
});

test('the base as it lies: the marks, the words waiting, the words answered today', () => {
  assert.equal(base.cases.length, 38);

  for (const { name, today, files, unsent, marks, waiting, answered } of base.cases.filter(one => !one.error)) {
    const inBrowser = Object.entries(unsent).map(([path, text]) => ({ path, text }));
    const said = countMarks({ files, unsent: inBrowser, today });

    assert.deepEqual(plain(said.marks), marks, name);
    assert.deepEqual([...said.waiting].sort(), [...waiting].sort(), name);
    assert.deepEqual([...said.today].sort(), [...answered].sort(), name);
  }
});

test('no book, a broken one, no switches: an error that names the file, never «no mark»', () => {
  for (const { name, today, files, error } of base.cases.filter(one => one.error)) {
    assert.throws(() => countMarks({ files, today }), thrown => thrown.message.startsWith(error), name);
  }
});

test('a file of the base that was not read: an error with its path, never a mark without it', () => {
  const { files, today } = base.cases.find(({ name }) => name === "the chat's marks of today");

  for (const path of filesToCount(Object.keys(files))) {
    const lost = { ...files, [path]: undefined };

    assert.throws(() => countMarks({ files: lost, today }), { message: `${path}: not read` });
  }

  // another file of the base is none of its business
  assert.doesNotThrow(() => countMarks({ files: { ...files, 'lektion.json': undefined }, today }));
});

test('the files a count needs are enough for it; a closed day of chat/ and taken/ is not one of them', () => {
  for (const { name, today, files } of base.cases.filter(one => !one.error)) {
    const others = ['vocabulary.json', 'books/a1-1.json', 'answers/README.md', 'marks/x.json'];
    const needed = filesToCount([...Object.keys(files), ...others]);
    const some = Object.fromEntries(needed.map(path => [path, files[path]]));
    const daysOf = kind =>
      needed.filter(path => path.startsWith(`${kind}/`)).map(path => path.slice(kind.length + 1, kind.length + 11));
    const [book, ...more] = daysOf('marks');

    assert.ok(needed.every(path => path in files), name);
    assert.deepEqual(more, [], `${name}: one book is enough`);
    assert.ok([...daysOf('chat'), ...daysOf('taken')].every(day => day > book), `${name}: closed days are in the book`);
    assert.deepEqual(countMarks({ files: some, today }).marks, countMarks({ files, today }).marks, name);
  }

  assert.deepEqual(filesToCount(['vocabulary.json', 'days/2031-03-01.json']), []);
});

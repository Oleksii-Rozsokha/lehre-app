// lib/grading.js is generated from the learning site's source (tools/make-grading.mjs). These
// tests hold what the page relies on: the classes, the verdicts, the line of the answer file.
// Every word here is invented.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import {
  ATTEMPT_LOG_VERSION,
  classify,
  dbItems,
  isLine,
  localDay,
  localTime,
  parseGrading,
  quizEvent,
  retypeMatches,
  validateEvent,
  verdictOf,
} from '../lib/grading.js';

const { base, cases } = JSON.parse(fs.readFileSync(new URL('./verdict-cases.json', import.meta.url), 'utf8'));
const entry = (key, group, rest = {}) => ({ key, de: key, uk: 'щось', note: '', mark: '', group, section: '', ...rest });
const itemOf = (key, group, rest) => dbItems(new Map([[key, entry(key, group, rest)]]), 0)[0];

test('the verdict of an answer: every case the site and the PC\'s reader share', () => {
  assert.equal(cases.length, 68);

  for (const { name, cls, notes, grading, line, verdict } of cases) {
    assert.equal(verdictOf(cls, notes, { ...base, ...grading }, line), verdict, name);
  }
});

test('a line = three words and more in one of the accepted forms; a #sense does not count', () => {
  for (const key of ['Plimmen Sie den Flurb', 'Plimmen Sie … ab', 'fnorz / Mir plimmt es fnorz', 'Wie flurbt das#скільки']) {
    assert.equal(isLine(key), true, key);
  }

  for (const key of ['der Flurb', 'fnorz#до чогось там', 'fnorz / fnorze', '  der   Flurb  ', 'der/die Flurbende']) {
    assert.equal(isLine(key), false, key);
  }
});

test('the class of a typed answer', () => {
  const flurb = itemOf('der Flürb', 'noun', { de: 'der Flürb', forms: 'die Flürbe' });
  const verb = itemOf('plimmen', 'verb');
  const short = itemOf('fnorz', 'adv');
  const rows = [
    // [typed, the question, cls, notes]
    ['der Flürb', flurb, 'match', []],
    ['  der   Flürb. ', flurb, 'match', []],
    ['Flürb', flurb, 'match', ['article']],
    ['der flürb', flurb, 'match', ['case']],
    ['der Flurb', flurb, 'match', ['umlaut']],
    ['der Fluerb', flurb, 'match', ['umlaut']],
    ['flurb', flurb, 'match', ['article', 'umlaut', 'case']],
    ['die Flürb', flurb, 'check', ['near']],
    ['der Flärb', flurb, 'check', ['near']],
    ['das Haus am See', flurb, 'check', []],
    ['', flurb, 'dontknow', []],
    ['plimen', verb, 'check', ['near']],
    // near = two letters off in a word of six and more, one in a shorter word
    ['plommon', verb, 'check', ['near']],
    ['plommons', verb, 'check', []],
    ['fnarz', short, 'check', ['near']],
    ['fnarx', short, 'check', []],
    ['Plimmen', verb, 'match', ['case']],
  ];

  for (const [typed, item, cls, notes] of rows) {
    assert.deepEqual(classify(typed, item), { cls, notes }, typed);
  }

  assert.deepEqual(classify('der Flürb', flurb, true), { cls: 'dontknow', notes: [] }, '«Weiß nicht»');
  assert.equal(classify('fnorze', itemOf('fnorz / fnorze', 'adv')).cls, 'match');
  // sie and Sie are two words: the capital alone makes it wrong
  assert.equal(classify('sie', itemOf('Sie', 'pron')).cls, 'check');
});

test('the form to type again: as it is shown, or as it is accepted', () => {
  const item = itemOf('der Flürb', 'noun', { de: 'der Flürb', forms: 'die Flürbe' });

  assert.equal(retypeMatches('der Flürb', item, []), true);
  assert.equal(retypeMatches('der Flürb (die Flürbe)', item, []), true);
  assert.equal(retypeMatches('Flürb', item, []), true);
  assert.equal(retypeMatches('Flürb', item, ['article']), false, 'a missing article his switches call a mistake');
  assert.equal(retypeMatches('der Flür', item, []), false);
});

test('the question hides the tracker\'s notes; a word flagged for learning says so', () => {
  const item = itemOf('brölen', 'verb', { uk: 'брьолити (вивчити; розмовне)' });

  assert.equal(item.prompt, 'брьолити (розмовне)');
  assert.equal(item.learn, true);
  assert.equal(itemOf('plimmen', 'verb').learn, false);
});

test('an answer as its line: the fixed fields in the fixed order; a bad line is refused', () => {
  const item = itemOf('der Flürb', 'noun');
  const sit = '1b4e28ba-2fa1-4d1b-883f-0016d3cca427';
  const id = '6fa459ea-ee8a-4ca4-894e-db77e160355e';
  const line = {
    v: ATTEMPT_LOG_VERSION,
    id,
    t: '08:05:09',
    ...quizEvent({ n: 0, level: 'database' }, 1, item, 'Flürb', classify('Flürb', item), sit),
  };
  const checked = validateEvent(line);

  assert.equal(checked.ok, true, checked.reason);
  assert.equal(
    JSON.stringify(checked.value),
    `{"v":4,"id":"${id}","t":"08:05:09","lesson":"vocabulary","ex":"quiz-database","type":"quiz","ev":"quiz",` +
      `"sit":"${sit}","batch":1,"key":"der Flürb","q":"щось","typed":"Flürb","want":["der Flürb"],"cls":"match","notes":["article"]}`,
  );
  assert.equal(validateEvent({ ...line, id: 'x' }).ok, false);
  assert.equal(validateEvent({ ...line, typed: '' }).ok, false, 'an empty answer that is no «Weiß nicht»');
  assert.equal(validateEvent({ ...line, key: 'x'.repeat(101) }).ok, false);
});

test('the day and the time are the phone\'s own', () => {
  const late = new Date(2031, 2, 9, 23, 5, 7);

  assert.equal(localDay(late), '2031-03-09');
  assert.equal(localTime(late), '23:05:07');
});

test('the switches: the whole file or an error with its reason, never a default in its place', () => {
  assert.deepEqual(parseGrading(JSON.stringify(base)), base);

  for (const text of [undefined, '{', '{}', JSON.stringify({ ...base, near: 'right' }), JSON.stringify({ ...base, v: 2 })]) {
    const answer = parseGrading(text);

    assert.ok(answer instanceof Error, String(text));
    assert.match(answer.message, /grading\.json/);
  }
});

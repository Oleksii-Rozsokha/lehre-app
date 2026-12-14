// The page over a base whose marks are counted (marks/, grading/, chat/, answers/), on the stand-in browser:
// a mark moves with the answer. One story, step after step; the words are those of the example, invented.

import assert from 'node:assert/strict';
import test from 'node:test';

import { localDay } from '../lib/grading.js';
import { all, demoRepository, openBrowser, textOf } from '../tools/stand-in-browser.mjs';

const { main, items, requests, files, github, settle, go, find, button, type, handlers, status } = openBrowser({ form: 'counted' });

items.set('lehre:owner', 'someone');
items.set('lehre:repo', 'lehre-base');
items.set('lehre:token', 'KEY');

let clock = 1000;

Date.now = () => clock;
Math.random = () => 0;

const TODAY = localDay(new Date());
const YESTERDAY = localDay(new Date(new Date().setDate(new Date().getDate() - 1)));
const visit = async number => {
  await import(`../js/app.js?marks-visit=${number}`);
  await settle();
};
const text = () => textOf(main);
const withClass = name => all(main).filter(node => node.className?.split(' ').includes(name));
const labelled = label => all(main).find(node => node.attributes?.['aria-label'] === label);
/** word → its pill, as the Wörterbuch shows them now */
const pills = () => Object.fromEntries(withClass('word').map(row => [textOf(all(row).find(node => node.className === 'word__de')), textOf(row.children.at(-1))]));
const submit = () => {
  clock += 1000;
  all(main).find(node => node.tag === 'form').listeners.submit({ preventDefault: () => {} });
};
/** answers the whole batch: { what is asked: what he types }; a miss is typed again */
const answer = replies => {
  for (let left = Object.keys(replies).length; left > 0; left -= 1) {
    type('answer', replies[textOf(withClass('quiz__prompt')[0])]);
    submit();

    if (/Schreib die richtige Form ab/.test(text())) {
      type('answer', textOf(withClass('quiz__form')[0]).split(',')[0]);
    }

    submit();
  }
};
const changes = () => Object.fromEntries(withClass('result').map(row => [textOf(all(row).find(node => node.className === 'result__uk')), textOf(all(row).find(node => node.className === 'result__change') ?? '')]));
const openLektion = async () => {
  await go('#/woerter');
  button('Hier! A1.1Buch').listeners.click();
  button('L2 Im Krapfelhaus').listeners.click();
};

test('the marks stand in the book, not in the rows; a book word with no entry of his may have one', async () => {
  assert.doesNotMatch(demoRepository('counted').get('vocabulary.json'), /"mark"/);
  globalThis.location.hash = '#/woerter';
  await visit(1);
  assert.deepEqual(pills(), { 'der Zwirbel, -': '●○○', verknörzen: 'neu', 'die Zwunge, -n': 'neu', 'das Glimmerhäuschenfenster, -': '○○○', glimmerig: '●○○', 'die Schnöpfe, -n': '●●○', brölen: '○○○' });
  assert.match(text(), /7Wörter in Hier! A2\.1 · 2 neu, noch nicht in deiner Datenbank/);
  assert.match(text(), /Lerne ich 3/);
});

test('right after a batch, with no network: the new marks stand in the result and in the Wörterbuch', async () => {
  labelled('Vorheriges Niveau').listeners.click();
  await settle();
  github.network = 'offline';
  await go('#/quiz/lektion/a1-1/2');
  button('Quiz starten').listeners.click();
  answer({ крапфель: 'das Krapfel', трулерих: 'der Trullerich', кньорцати: 'falsch', шлюмпний: 'Schlumpig' });
  await settle();
  assert.match(text(), /4 Antworten noch nicht gesendet/);
  assert.deepEqual(changes(), {
    крапфель: 'neu → ✓',
    трулерих: 'neu → ✓',
    кньорцати: 'neu → ✗',
    шлюмпний: '✓✓✓ · ohne Änderung',
  });
  assert.doesNotMatch(text(), /Note folgt/);

  await openLektion();
  assert.deepEqual(pills(), { 'das Krapfel, -': '●○○', schlumpig: '●●●', 'der Trullerich, -e': '●○○', knörzen: '✗', zwölfzig: '●●●' });
});

test('sent: nothing is promised any more, the marks stay, and the next visit counts the same', async () => {
  const before = pills();

  github.network = 'ok';
  handlers.online();
  await settle();
  assert.equal(items.has('lehre:answers'), false);
  assert.deepEqual(pills(), before);

  const seen = requests.length;

  await visit(2);
  await openLektion();
  assert.deepEqual(pills(), before);
  assert.deepEqual(requests.slice(seen).map(one => one.name), ['the listing'], 'its own file is known by the sha GitHub gave it');

  items.delete('lehre:base');
  await visit(3);
  await openLektion();
  assert.deepEqual(pills(), before, 'another device');
});

test('a second answer of the day moves nothing, and the page says so; the queue leaves the word out', async () => {
  await go('#/quiz');
  assert.match(text(), /22Wörter · 6 ohne Note/);
  await go('#/quiz/alle');
  assert.match(text(), /alle 20 Wörter deiner Datenbank/, 'without the two of his that were answered today');

  await go('#/quiz/lektion/a1-1/2');
  button('Quiz starten').listeners.click();
  type('answer', 'falsch');
  submit();
  assert.match(text(), /Heute schon beantwortet: für die Note zählt nur die erste Antwort des Tages\./);
  type('answer', textOf(withClass('quiz__form')[0]).split(',')[0]);
  submit();
  labelled('Quiz beenden').listeners.click();
  await settle();
  assert.match(status(), /^Gesendet\.$/, 'no chat is waited for');
  assert.ok(Object.values(changes()).every(change => / · ohne Änderung$/.test(change)), JSON.stringify(changes()));
  await go('#/quiz');
});

test('the chat\'s mark counts; an answer of a day that is closed waits, is shown so, and is not in the queue', async () => {
  const line = JSON.stringify({ t: '23:59:59', key: 'plimmen', res: 'miss', by: 'chat' });
  const [sent] = [...files].find(([name]) => name.startsWith(`answers/${TODAY}/`));
  // the same answers as of yesterday, and a book that has closed yesterday without them
  const late = files.get(sent);

  files.set(`chat/${TODAY}.jsonl`, `${line}\n`);
  files.set(`marks/${YESTERDAY}.json`, JSON.stringify({ plimmen: '✓✓', 'die Mönze': '✓' }));
  [...files.keys()].filter(name => name.startsWith('answers/')).forEach(name => files.delete(name));
  files.set(`answers/${YESTERDAY}/late.jsonl`, late);
  await visit(4);
  await openLektion();
  assert.deepEqual(pills(), { 'das Krapfel, -': 'wartet', schlumpig: 'wartet', 'der Trullerich, -e': 'wartet', knörzen: 'wartet', zwölfzig: '○○○' });
  button('L1 Flurb und Mönze').listeners.click();
  assert.equal(pills().plimmen, '✗');
  assert.equal(pills()['die Mönze, -n'], '●○○', 'the newest book, not the first');
  await go('#/quiz/alle');
  assert.match(text(), /alle 19 Wörter deiner Datenbank/, 'without the two that wait and the one the chat has marked');
});

test('a file the listing names and nobody can read: its name, no words, no marks; then it is there again', async () => {
  const path = `answers/${TODAY}/lost.jsonl`;

  files.set(path, '');
  github.lost.add(path);
  await visit(5);

  for (const screen of ['woerter', 'quiz', 'fortschritt', 'quiz/alle']) {
    await go(`#/${screen}`);
    assert.match(text(), /Die Noten sind nicht lesbar/, screen);
    assert.ok(text().includes(`${path}: not read`), screen);
    assert.equal(withClass('mark').length + withClass('word').length + withClass('state__number').length, 0, screen);
  }

  await go('#/grammatik');
  assert.doesNotMatch(text(), /Die Noten sind nicht lesbar/, 'the grammar has no marks');
  // the next visit, over the kept copy, says the same before GitHub answers
  github.network = 'offline';
  await visit(6);
  await go('#/woerter');
  assert.match(text(), /Du siehst den Stand vom letzten Besuch.*Die Noten sind nicht lesbar/s);

  github.network = 'ok';
  github.lost.clear();
  button('Noch einmal').listeners.click();
  await settle();
  assert.doesNotMatch(text(), /Die Noten sind nicht lesbar/);
  assert.ok(withClass('word').length > 0);
  files.delete(path);
});

test('rows without a mark and no book of marks: an error, never a list of new words', async () => {
  const marks = [...demoRepository('counted').keys(), ...files.keys()].filter(name => name.startsWith('marks/'));

  marks.forEach(name => files.set(name, null));
  await visit(7);
  await go('#/woerter');
  assert.match(text(), /Die Noten sind nicht lesbar.*no book of marks/);
  assert.equal(withClass('word').length, 0);
  marks.forEach(name => files.delete(name));
});

test('the base changes its form between two visits, there and back: each is shown by its own rules', async () => {
  const rows = demoRepository('rows');

  [...files.keys()].forEach(name => files.delete(name));

  for (const name of ['vocabulary.json', 'instructions.json', 'grading.json']) {
    files.set(name, rows.get(name));
  }

  ['marks/2001-01-01.json', 'grading/2001-01-01.json'].forEach(name => files.set(name, null));
  await visit(8);
  await openLektion();
  assert.deepEqual(pills(), { 'das Krapfel, -': '○○○', schlumpig: '●●●', 'der Trullerich, -e': 'neu', knörzen: 'neu', zwölfzig: '●●●' });
  await go('#/quiz/lektion/a1-1/2');
  button('Quiz starten').listeners.click();
  answer({ крапфель: 'das Krapfel', трулерих: 'der Trullerich', кньорцати: 'knörzen', шлюмпний: 'schlumpig' });
  await settle();
  assert.deepEqual(changes(), { крапфель: '', трулерих: 'Note folgt', кньорцати: 'Note folgt', шлюмпний: '' });

  // the switch: the same answers now move the marks
  ['vocabulary.json', 'instructions.json', 'grading.json', 'marks/2001-01-01.json', 'grading/2001-01-01.json'].forEach(name => files.delete(name));
  await visit(9);
  await openLektion();
  assert.deepEqual(pills(), { 'das Krapfel, -': '●○○', schlumpig: '●●●', 'der Trullerich, -e': '●○○', knörzen: '●○○', zwölfzig: '●●●' });
  assert.equal(find('Noch einmal'), undefined);
});

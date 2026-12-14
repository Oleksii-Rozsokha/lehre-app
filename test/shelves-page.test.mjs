// The level card, the books and the Lektionen on the two screens that share them, and the quiz of a
// Lektion and of a day, on the stand-in browser. One story over the example base, read as GitHub's.

import assert from 'node:assert/strict';
import test from 'node:test';

import { validateEvent } from '../lib/grading.js';
import { questionsOf, startRun } from '../lib/quiz.js';
import { all, openBrowser, textOf } from '../tools/stand-in-browser.mjs';

const { main, items, requests, files, github, settle, go, find, button, field, type } = openBrowser();

items.set('lehre:owner', 'someone');
items.set('lehre:repo', 'lehre-base');
items.set('lehre:token', 'KEY');

let clock = 1000;

Date.now = () => clock;

const visit = async number => {
  await import(`../js/app.js?shelves-visit=${number}`);
  await settle();
};
const text = () => textOf(main);
const withClass = name => all(main).filter(node => node.className?.split(' ').includes(name));
const labelled = label => all(main).find(node => node.attributes?.['aria-label'] === label);
const books = () => withClass('book').map(node => `${textOf(node.children[0])}${node.className.includes('--on') ? '*' : ''}`);
const tabs = () => all(main).filter(node => node.attributes?.role === 'tab').map(node => `${textOf(node)}${node.className.includes('--on') ? '*' : ''}`);
const words = () => withClass('word__de').map(textOf);
const choice = () => JSON.parse(items.get('lehre:choice'));
const submit = () => {
  clock += 1000;
  all(main).find(node => node.tag === 'form').listeners.submit({ preventDefault: () => {} });
};

test('the Wörterbuch opens on the book he learns from now; an arrow takes the card to the other level', async () => {
  globalThis.location.hash = '#/woerter';
  await visit(1);
  assert.deepEqual(books(), ['Hier! A2.1*', 'Meine Wörter']);
  assert.match(text(), /NiveauA12 Bücher.*NiveauA21 Buch/);
  assert.deepEqual(tabs(), ['Alle*', 'L1 Zwirbelzeit', 'L2 Das Glimmerhaus']);

  const strip = withClass('level__strip')[0];

  assert.equal(strip.scrollLeft, 300, 'the card stands on the second level');
  assert.deepEqual([labelled('Vorheriges Niveau').disabled, labelled('Nächstes Niveau').disabled], [false, true]);

  labelled('Vorheriges Niveau').listeners.click();
  await settle();
  assert.equal(strip.scrollLeft, 0);
  assert.equal(withClass('level__strip')[0], strip, 'the same card: built anew it would jump under the finger');
  assert.deepEqual(books(), ['Hier! A1.1*', 'Hier! A1.2', 'Meine Wörter']);
  assert.equal(choice().level, 'A1');
  assert.ok(withClass('books--in').length, 'the new level\'s books slide in');

  labelled('Vorheriges Niveau').listeners.click();
  await settle();
  assert.equal(strip.scrollLeft, 0, 'there is nothing before the first');
});

test('a finger: the level changes when the card has come to rest on it, not on the way', async () => {
  const strip = withClass('level__strip')[0];
  const move = async (left, wait = 130) => {
    strip.scrollLeft = left;
    strip.listeners.scroll();
    await settle(wait);
  };

  await move(200);
  assert.equal(books()[0], 'Hier! A1.1*', 'held between the two');
  assert.deepEqual(withClass('level__dot').map(dot => dot.className.includes('--on')), [false, true], 'the dots go along');
  await move(300, 20);
  assert.equal(books()[0], 'Hier! A1.1*', 'still in movement');
  await settle(130);
  assert.deepEqual(books(), ['Hier! A2.1*', 'Meine Wörter']);
  await move(0);
  assert.equal(books()[0], 'Hier! A1.1*');
  // a tap on a chip draws the page anew; the books do not slide in again
  button('Alle').listeners.click();
  assert.equal(withClass('books--in').length, 0);
});

test('a Lektion: the book\'s words, his own under «+ Extra», the ones he has not met as «neu»', async () => {
  button('L2 Im Krapfelhaus').listeners.click();
  assert.deepEqual(tabs().filter(tab => tab.endsWith('*')), ['L2 Im Krapfelhaus*']);
  assert.deepEqual(words(), ['das Krapfel, -', 'schlumpig', 'der Trullerich, -e', 'knörzen', 'zwölfzig']);
  assert.match(text(), /5Wörter in Lektion 2 · 2 neu, noch nicht in deiner Datenbank/);
  assert.match(text(), /Im Buch · 4.*\+ Extra · deine Wörter dazu · 1zwölfzig/);

  button('Neu 2').listeners.click();
  assert.deepEqual(words(), ['der Trullerich, -e', 'knörzen']);
  button('+ Filter').listeners.click();
  button('Verben').listeners.click();
  assert.deepEqual(words(), ['knörzen']);
  labelled('Verben entfernen').listeners.click();
  button('Alle 5').listeners.click();
  button('der').listeners.click();
  assert.deepEqual(words(), ['der Trullerich, -e']);
  assert.match(text(), /1 Wort/);
  labelled('der entfernen').listeners.click();

  button('Wie im Buch').listeners.click();
  button('Starke zuerst').listeners.click();
  assert.deepEqual(words(), ['schlumpig', 'zwölfzig', 'der Trullerich, -e', 'knörzen', 'das Krapfel, -']);
  type('search', 'плім');
  assert.deepEqual(words(), []);
  assert.match(text(), /Nichts gefunden\./);
  type('search', '');
  button('Starke zuerst').listeners.click();
  assert.equal(all(main).filter(node => textOf(node) === 'A–Z' && node.tag === 'button').length, 1, 'the panel opens again');
  button('Wie im Buch').listeners.click();
});

test('one choice for both screens, and for the next visit', async () => {
  await go('#/quiz');
  assert.deepEqual(books(), ['Hier! A1.1*', 'Hier! A1.2']);
  assert.match(text(), /Hier! A1\.1 · alle Wörter der Lektion/);
  assert.deepEqual(withClass('lektion--on').map(textOf), ['L2Im Krapfelhaus4 Wörter · 1 gefragt+ Extra+1 Wort']);
  assert.deepEqual(withClass('lektion').map(textOf).at(-1), 'L4Ohne Wörter0 Wörter+ Extrakeine');
  assert.equal(all(withClass('lektion').at(-1)).filter(node => node.tag === 'a').length, 0, 'nothing to open there');

  button('Hier! A1.2Buch').listeners.click();
  assert.match(text(), /Hier! A1\.2 · deine Wörter der Lektion/, 'no list of this book: his words alone');
  assert.equal(withClass('lektion__side').length, 0);

  await go('#/woerter');
  assert.deepEqual(books(), ['Hier! A1.1', 'Hier! A1.2*', 'Meine Wörter']);
  button('Hier! A1.1Buch').listeners.click();
  assert.deepEqual(tabs().filter(tab => tab.endsWith('*')), ['L2 Im Krapfelhaus*'], 'the book\'s own Lektion again');

  // his whole database is no book: the quiz still stands on the book
  button('Meine WörterGanze Datenbank').listeners.click();
  assert.deepEqual(books(), ['Hier! A1.1', 'Hier! A1.2', 'Meine Wörter*']);
  assert.deepEqual(tabs(), ['Alle*', 'Ohne Lektion', 'Anweisungen']);
  assert.match(text(), /22Wörter in der Datenbank/);
  button('Anweisungen').listeners.click();
  assert.deepEqual(words(), ['Plimmen Sie.', 'Brölen Sie zu zweit.']);
  await go('#/quiz');
  assert.equal(books()[0], 'Hier! A1.1*');

  await visit(2);
  assert.equal(books()[0], 'Hier! A1.1*');
  assert.deepEqual(withClass('lektion--on').map(textOf), ['L2Im Krapfelhaus4 Wörter · 1 gefragt+ Extra+1 Wort']);
});

/** by chance = in the order the words stand in */
const random = Math.random;
const asks = () => textOf(withClass('quiz__prompt')[0]);
const row = n => textOf(withClass('lektion')[n - 1]);
const leave = async () => {
  labelled('Quiz beenden').listeners.click();
  await settle();
};

test('a quiz of a Lektion asks every word of it; one he has not met is asked like any other', async () => {
  Math.random = () => 0;
  await go('#/quiz');
  assert.equal(row(2), 'L2Im Krapfelhaus4 Wörter · 1 gefragt+ Extra+1 Wort', 'the one that has a mark');
  assert.equal(row(3).includes('gefragt'), false);

  await go('#/quiz/lektion/a1-1/2');
  assert.match(text(), /Quiz · Lektion · A1\.1 L2 Im Krapfelhaus/);
  assert.match(text(), /Das Quiz fragt alle 4 Wörter der Lektion, die schwachen zuerst\./);
  assert.deepEqual(withClass('asked__one').map(textOf), ['1крапфель', '2шлюмпний', '3трулерихneu', '4кньорцатиneu']);

  await go('#/quiz/extra/a1-1/2');
  assert.match(text(), /A1\.1 L2 Im Krapfelhaus \+ Extra/);
  assert.match(text(), /alle 5 Wörter der Lektion, deine mitgezählt, die schwachen zuerst/);

  button('Quiz starten').listeners.click();
  assert.match(text(), /Frage 1 von 5×Lektion · A1\.1 L2 Im Krapfelhaus \+ Extra · Batch 1/);
  assert.equal(asks(), 'крапфель');
  type('answer', 'das Krapfel');
  submit();
  assert.doesNotMatch(text(), /Heute schon beantwortet/);
  await leave();
  assert.match(text(), /Quiz · Lektion · A1\.1 L2 Im Krapfelhaus \+ Extra · noch 4 Wörter/);
  assert.equal(withClass('result__change').length, 0, 'the page does not know his new mark, and shows none');
  button('Nächster Batch').listeners.click();
  assert.match(text(), /Frage 1 von 4×.*Batch 2/, 'the four that are left, not the answered one again');
  assert.equal(asks(), 'трулерих');
  type('answer', 'der Trullerich');
  submit();
  assert.match(text(), /✓ genau/);
  await leave();
  assert.deepEqual(withClass('result__change').map(textOf), ['Note folgt'], 'a word with no entry: it is said that its mark comes');

  // its line is one the PC takes: the list's key, every field of the form
  const [line] = [...files].filter(([name]) => name.startsWith('answers/')).map(([, body]) => JSON.parse(body)).filter(one => one.key === 'der Trullerich');

  assert.deepEqual([line.want, line.typed, line.cls], [['der Trullerich'], 'der Trullerich', 'match']);
  assert.equal(validateEvent(line).ok, true);

  // the link of another quiz leads there, not to the result that is still open
  await go('#/quiz/tag');
  assert.match(text(), /Arbeit des Tages · 16\.03/);
  assert.equal(withClass('asked__one').length, 5, 'the day\'s words; its instruction is no word');
  await go('#/quiz');
  assert.equal(row(2), 'L2Im Krapfelhaus4 Wörter · 3 gefragt+ Extra+1 Wort');
});

test('a word answered today comes last, and the page says that a second answer does not count', async () => {
  await go('#/quiz/lektion/a1-1/2');
  button('Quiz starten').listeners.click();

  const order = [];

  for (const [uk, de, again] of [['кньорцати', 'knörzen', false], ['шлюмпний', 'schlumpig', false], ['крапфель', 'das Krapfel', true], ['трулерих', 'der Trullerich', true]]) {
    order.push(asks());
    assert.equal(asks(), uk);
    type('answer', de);
    submit();
    assert.equal(/Heute schon beantwortet: für die Note zählt nur die erste Antwort des Tages\./.test(text()), again, de);
    submit();
  }

  assert.equal(find('Nächster Batch'), undefined, 'everything is asked');
  button('Beenden').listeners.click();
  await settle();
  assert.equal(globalThis.location.hash, '#/quiz');
  assert.match(text(), /Wähle, was du wiederholen willst/);
  assert.equal(row(2), 'L2Im Krapfelhaus4 Wörter · alle gefragt+ Extra+1 Wort');
});

test('the PC has taken the answers in: a book word still counts as asked, his own word is not held back', async () => {
  await settle();

  for (const [name, body] of [...files].filter(([name]) => name.startsWith('answers/'))) {
    files.delete(name);
    files.set(name.replace('answers/', 'taken/'), body);
  }

  const reads = async number => {
    const before = requests.length;

    await visit(number);

    return requests.slice(before).map(one => one.name).filter(name => name.startsWith('taken'));
  };
  const day = [...files.keys()].find(name => name.startsWith('taken/')).split('/')[1];

  assert.deepEqual(await reads('taken-1'), ['taken', `taken/${day}`], 'this browser knows what it sent');
  assert.deepEqual(await reads('taken-2'), ['taken'], 'and then one request a visit');
  items.delete('lehre:base');
  assert.equal((await reads('taken-3')).length, 2 + 3, 'another device reads the three files once');

  await go('#/quiz/lektion/a1-1/2');
  button('Quiz starten').listeners.click();

  const order = [];

  for (let left = 4; left > 0; left -= 1) {
    order.push(asks());
    button('Weiß nicht').listeners.click();
    assert.match(text(), /Heute schon beantwortet/);
    type('answer', textOf(withClass('quiz__form')[0]).split(',')[0]);
    submit();
  }

  assert.deepEqual(order, ['крапфель', 'трулерих', 'кньорцати', 'шлюмпний'], 'his unmarked word first, then the two that were asked, the known one last');
  button('Beenden').listeners.click();
  await settle();

  await go('#/woerter');
  button('L2 Im Krapfelhaus').listeners.click();
  assert.equal(withClass('mark--unmet').length, 2, 'in the Wörterbuch they stay «neu»');
  Math.random = random;
});

test('a link to a quiz that is not there says so', async () => {
  for (const link of ['lektion/a1-1/77', 'lektion/c9-9/1', 'extra/a1-1/x']) {
    await go(`#/quiz/${link}`);
    assert.match(text(), /Dieses Quiz gibt es nicht mehr\./, link);
  }

  await go('#/quiz/anders');
  assert.match(text(), /Wähle, was du wiederholen willst/);
  await go('#/quiz/lektion/a1-1/4');
  assert.match(text(), /Hier ist gerade kein Wort/);
  assert.equal(find('Quiz starten'), undefined);
});

test('a book\'s list that cannot be read is said on both screens; his own words still stand there', async () => {
  files.set('books/a1-1.json', '[{"n":1}]');
  await visit(3);
  await go('#/quiz');
  assert.match(text(), /Die Wörter der Bücher fehlen.*books\/a1-1\.json: a Lektion without n, title or words/);
  assert.match(text(), /Hier! A1\.1 · deine Wörter der Lektion/);
  await go('#/woerter');
  assert.match(text(), /Die Wörter der Bücher fehlen/);
  assert.ok(words().length > 0);
  button('Tag').listeners.click();
  await settle();
  assert.doesNotMatch(text(), /Die Wörter der Bücher fehlen/, 'a day needs no book');
  files.delete('books/a1-1.json');
});

test('a browser that still holds what the page before this one kept: its copy shows, its batch goes on', async () => {
  const { v, base } = JSON.parse(items.get('lehre:base'));
  const old = { ...base };

  // the page of before knew no books, no choice, no taken answers, and no plan of a batch
  ['books', 'booksProblem', 'taken'].forEach(name => delete old[name]);
  items.set('lehre:base', JSON.stringify({ v, base: old }));
  items.delete('lehre:choice');
  github.network = 'offline';
  await visit('old-1');
  await go('#/quiz');
  assert.match(text(), /Du siehst den Stand vom letzten Besuch\./);
  assert.match(text(), /Hier! A2\.1 · deine Wörter der Lektion/);
  await go('#/woerter');
  assert.ok(words().length > 0);

  const [first, second] = questionsOf(base.words);
  const { plan, asked, again, ...run } = startRun({ items: [first, second], to: 'someone/lehre-base' });

  items.set('lehre:quiz', JSON.stringify(run));
  github.network = 'ok';
  await visit('old-2');
  await go('#/quiz');
  assert.match(text(), /Frage 1 von 2×Batch 1/);

  for (const { want } of [first, second]) {
    type('answer', want[0]);
    submit();
    submit();
  }

  assert.match(text(), /Quiz · Ganze Datenbank · noch 18 Wörter.*Batch 1 ist fertig2 von 2 genau/, '22, without these two and the two answered before');
  button('Beenden').listeners.click();
  await settle();
});

test('the example asks every word of a Lektion; what he picks there stays there', async () => {
  const before = items.get('lehre:choice');

  await go('#/einstellungen');
  button('Beispiel ansehen').listeners.click();
  await settle();
  await go('#/quiz/lektion/a1-1/2');
  assert.match(text(), /alle 4 Wörter der Lektion/);
  button('Quiz starten').listeners.click();
  // in what order is chance; the one he has not met is asked like any other
  for (let left = 4; left > 0; left -= 1) {
    button('Weiß nicht').listeners.click();
    type('answer', textOf(withClass('quiz__form')[0]).split(',')[0]);
    submit();
  }
  assert.match(text(), /кньорцатиrichtig: knörzen/);
  await go('#/woerter');
  labelled('Nächstes Niveau')?.listeners.click();
  labelled('Vorheriges Niveau').listeners.click();
  await settle();
  button('Hier! A1.2Buch').listeners.click();
  assert.equal(items.get('lehre:choice'), before);
  assert.equal(requests.filter(one => one.method === 'PUT').length, 5, 'the quizzes of before, none of the example');
  assert.equal(field('answer'), null);
});

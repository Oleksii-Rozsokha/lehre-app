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
/** answers taken out of the repository by the test's hand: the browser's memory of them goes too */
const takeOut = (isMeant = () => true) => {
  [...files.keys()].filter(name => name.startsWith('answers/') && isMeant(name)).forEach(name => files.delete(name));
  items.delete('lehre:sent');
};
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
  await go('#/quiz/lektion/a2-1/2');
  assert.deepEqual(withClass('asked__one').map(textOf), ['1віконце блискучого будиночка', '2блискучкуватий'], 'a book word with a mark is not «neu» here either');
  await go('#/woerter');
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

test('a listing older than the file just sent: the marks do not fall back; then the PC moves the file', async () => {
  const anHourLater = async () => {
    clock += 61 * 60 * 1000;
    handlers.visibilitychange();
    await settle();
  };
  const answered = () => [...files.keys()].filter(name => /^(answers|taken)\//.test(name));

  files.set('days/2099-01-01.json', JSON.stringify(['die Mönze']));
  await visit('one word');
  await go('#/quiz/tag');

  const before = answered();

  button('Quiz starten').listeners.click();
  type('answer', 'die Mönze');
  submit();
  submit();
  button('Beenden').listeners.click();
  await settle();

  const [sent] = answered().filter(name => !before.includes(name));
  const mark = async () => {
    await go('#/woerter');
    button('L1 Flurb und Mönze').listeners.click();

    return pills()['die Mönze, -n'];
  };

  assert.equal(await mark(), '●○○', 'it was a ✗');
  github.unnamed.add(sent);
  await anHourLater();
  assert.equal(await mark(), '●○○', 'GitHub has said yes to the file, and its listing does not name it yet');
  await anHourLater();
  assert.equal(await mark(), '●○○', 'nor at the next reading');
  github.unnamed.clear();
  await anHourLater();
  assert.equal(await mark(), '●○○');

  // from here on the listing is the truth: what it no longer names is not counted from memory
  const text = files.get(sent);

  files.delete(sent);
  await anHourLater();
  assert.equal(await mark(), '✗');
  files.set(sent.replace('answers/', 'taken/'), text);
  await anHourLater();
  assert.equal(await mark(), '●○○', 'moved by the PC, it counts the same');
  files.delete(sent.replace('answers/', 'taken/'));
  files.delete('days/2099-01-01.json');
  await visit('moved');
});

/** one word of the day's quiz, answered and sent */
const oneWord = async (key, typed = key) => {
  files.set('days/2099-01-01.json', JSON.stringify([key]));
  await visit(`one word ${key}`);
  await go('#/quiz/tag');
  button('Quiz starten').listeners.click();
  type('answer', typed);
  submit();

  if (typed !== key) {
    type('answer', key);
    submit();
  } else {
    submit();
  }

  await settle();
};
const pillOf = async (lektion, word) => {
  await go('#/woerter');
  button(lektion).listeners.click();

  return pills()[word];
};

test('closed and opened again before the listing names the sent file: the mark stands, the second answer is told', async () => {
  const there = new Set(files.keys());

  await oneWord('die Mönze');

  const [sent] = [...files.keys()].filter(name => name.startsWith('answers/') && !there.has(name));

  github.unnamed.add(sent);
  button('Beenden').listeners.click();
  await visit('again at once');
  assert.equal(await pillOf('L1 Flurb und Mönze', 'die Mönze, -n'), '●○○', 'it was a ✗');
  await go('#/quiz/tag');
  button('Quiz starten').listeners.click();
  type('answer', 'die Mönze');
  submit();
  assert.match(text(), /Heute schon beantwortet/);
  labelled('Quiz beenden').listeners.click();
  await settle();
  assert.deepEqual(changes(), { мьонце: '✓ · ohne Änderung' });
  assert.equal(JSON.parse(items.get('lehre:sent')).length, 2);

  github.unnamed.clear();
  await visit('named');
  assert.equal(await pillOf('L1 Flurb und Mönze', 'die Mönze, -n'), '●○○');
  assert.equal(items.has('lehre:sent'), false, 'named: the browser need not remember it');
  takeOut(name => files.get(name).includes('"die Mönze"'));
  await visit('without it');
});

test('a file sent while the base is being read: the next visit with no network still counts it', async () => {
  let release;

  files.set('days/2099-01-01.json', JSON.stringify(['die Mönze']));
  await visit('slow 1');
  await go('#/quiz/tag');
  button('Quiz starten').listeners.click();
  type('answer', 'die Mönze');
  submit();
  github.hold.GET = new Promise(resolve => {
    release = resolve;
  });
  clock += 61 * 60 * 1000;
  handlers.visibilitychange();
  await settle();
  // the listing was asked for without it
  github.hold.GET = null;
  submit();
  await settle();
  assert.match(status(), /Gesendet\./);
  release();
  await settle();
  github.network = 'offline';
  await visit('slow 2');
  assert.match(text(), /Du siehst den Stand vom letzten Besuch/);
  assert.doesNotMatch(text(), /Stand von /, 'said once');
  assert.equal(await pillOf('L1 Flurb und Mönze', 'die Mönze, -n'), '●○○');
  github.network = 'ok';
  takeOut(name => files.get(name).includes('"die Mönze"'));
  files.delete('days/2099-01-01.json');
  await visit('slow 3');
});

test('a quiet reading that fails says of when the marks on the screen are; a question is left in peace', async () => {
  const clockOf = time => `${String(time.getHours()).padStart(2, '0')}:${String(time.getMinutes()).padStart(2, '0')}`;
  const old = clock;
  const back = async () => {
    clock += 61 * 60 * 1000;
    handlers.visibilitychange();
    await settle();
  };
  const hasLine = line => all(main).some(node => node.tag === 'p' && textOf(node) === line);

  clock = new Date().getTime();

  const now = new Date(clock);

  await visit('clock');
  await go('#/woerter');
  assert.doesNotMatch(text(), /Stand von/);
  github.network = 'offline';
  await back();

  for (const screen of ['woerter', 'quiz', 'grammatik', 'fortschritt']) {
    await go(`#/${screen}`);
    assert.ok(hasLine(`Stand von ${clockOf(now)}`), screen);
  }

  await go('#/quiz/lektion/a1-1/2');
  button('Quiz starten').listeners.click();
  assert.doesNotMatch(text(), /Stand von/, 'over a question the row would push the field down');
  labelled('Quiz beenden').listeners.click();
  await settle();
  assert.ok(hasLine(`Stand von ${clockOf(now)}`));

  github.network = 'ok';
  await back();
  assert.doesNotMatch(text(), /Stand von/);

  // read on another day: the day stands there too
  const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000);

  clock = yesterday.getTime();
  await visit('yesterday');
  github.network = 'offline';
  await back();
  assert.ok(hasLine(`Stand von ${String(yesterday.getDate()).padStart(2, '0')}.${String(yesterday.getMonth() + 1).padStart(2, '0')}, ${clockOf(yesterday)}`), text().slice(0, 200));
  github.network = 'ok';
  clock = old;
  await visit('clock back');
});

test('a sentence only the chat can judge: its mark is promised, not called unchanged; after the chat it stands there', async () => {
  const key = 'Ich hätte gern einen Flurb.';
  const ask = async () => {
    await go('#/quiz/tag');
    button('Quiz starten').listeners.click();
    type('answer', 'Ich will einen Flurb.');
    submit();
    type('answer', key);
    submit();
    await settle();
  };

  files.set('days/2099-01-01.json', JSON.stringify([key]));
  await visit('sentence');
  await ask();
  assert.deepEqual(changes(), { 'Я хотів би флурб.': 'Note folgt' });
  button('Beenden').listeners.click();
  await settle();

  files.set(`chat/${TODAY}.jsonl`, `${JSON.stringify({ t: '23:59:58', key, res: 'ok', by: 'chat' })}\n`);
  await visit('judged');
  await go('#/woerter');
  button('Tag').listeners.click();
  await settle();
  assert.deepEqual(pills(), { [key]: '●○○' });
  await ask();
  assert.deepEqual(changes(), { 'Я хотів би флурб.': '✓ · ohne Änderung' }, 'a second answer of the day: nothing is left to judge');
  button('Beenden').listeners.click();
  await settle();
  files.delete('days/2099-01-01.json');
  files.delete(`chat/${TODAY}.jsonl`);
  takeOut(name => files.get(name).includes(key));
  await visit('before the chat');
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
  takeOut();
  files.set(`answers/${YESTERDAY}/late.jsonl`, late);
  await visit(4);
  await openLektion();
  assert.deepEqual(pills(), { 'das Krapfel, -': 'wartet', schlumpig: 'wartet', 'der Trullerich, -e': 'wartet', knörzen: 'wartet', zwölfzig: '○○○' });
  button('L1 Flurb und Mönze').listeners.click();
  assert.equal(pills().plimmen, '✗');
  assert.equal(pills()['die Mönze, -n'], '●○○', 'the newest book, not the first');
  await go('#/quiz/alle');
  assert.match(text(), /alle 19 Wörter deiner Datenbank/, 'without the two that wait and the one the chat has marked');

  // a Lektion asks every word: the waiting ones too, and they stay so
  await go('#/quiz/lektion/a1-1/2');
  button('Quiz starten').listeners.click();
  answer({ крапфель: 'das Krapfel', трулерих: 'der Trullerich', кньорцати: 'knörzen', шлюмпний: 'schlumpig' });
  await settle();
  assert.deepEqual(new Set(Object.values(changes())), new Set(['wartet auf den PC']));
  button('Beenden').listeners.click();
  await settle();
  // in a Lektion where one word waits it comes last, after the learned ones
  files.set(`answers/${YESTERDAY}/late.jsonl`, late.split('\n').filter(line => line.includes('"das Krapfel"')).join('\n'));
  takeOut(name => name.startsWith(`answers/${TODAY}/`));
  await visit('one waits');
  await go('#/quiz/lektion/a1-1/2');
  button('Quiz starten').listeners.click();

  const order = [];

  for (let left = 4; left > 0; left -= 1) {
    order.push(textOf(withClass('quiz__prompt')[0]));
    button('Weiß nicht').listeners.click();
    type('answer', textOf(withClass('quiz__form')[0]).split(',')[0]);
    submit();
  }

  assert.equal(order.at(-1), 'крапфель');
  await settle();
  button('Beenden').listeners.click();
  await settle();
  takeOut();
});

test('past midnight on an open page: yesterday\'s answers no longer hold the words back', async () => {
  const key = 'Flurbistan';
  const RealDate = Date;
  const chat = files.get(`chat/${TODAY}.jsonl`);
  const asks = () => Number(/alle (\d+) Wörter deiner Datenbank/.exec(text())[1]);

  files.set(`chat/${TODAY}.jsonl`, `${JSON.stringify({ t: '12:00:00', key, res: 'ok', by: 'chat' })}\n`);
  await visit('evening');
  await go('#/quiz/alle');

  const before = asks();

  globalThis.Date = class extends RealDate {
    constructor(...parts) {
      super(...(parts.length ? parts : [new RealDate().getTime() + 24 * 60 * 60 * 1000]));
    }
  };

  try {
    await go('#/quiz');
    await go('#/quiz/alle');
    assert.equal(asks(), before + 1);
  } finally {
    globalThis.Date = RealDate;
  }

  files.set(`chat/${TODAY}.jsonl`, chat);
  await visit('morning');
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

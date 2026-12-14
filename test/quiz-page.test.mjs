// The quiz on the page (js/views/quiz.js, question.js and their wiring in js/app.js), on the
// stand-in browser. One story, step after step. Every word here is invented.

import assert from 'node:assert/strict';
import test from 'node:test';

import { validateEvent } from '../lib/grading.js';
import { all, openBrowser, textOf } from '../tools/stand-in-browser.mjs';

const browser = openBrowser();
const { main, items, handlers, requests, files, github, settle, go, find, button, field, type, status } = browser;

// 20 words wait: 16 of the newest day, 2 of an older one, 2 of no day; one more is marked
const name = index => `wort${String(index).padStart(2, '0')}`;
const word = (key, mark = '') => ({ key, de: key, uk: `про ${key}`, note: '', mark, group: 'verb', section: '' });
const NEWEST = Array.from({ length: 16 }, (_, index) => name(index + 1));
const OLDER = [name(17), name(18)];

files.set('vocabulary.json', JSON.stringify([...Array.from({ length: 20 }, (_, index) => word(name(index + 1))), word('bekannt', '✓')]));
files.set('days/2031-04-02.json', JSON.stringify(NEWEST));
files.set('days/2031-04-01.json', JSON.stringify(OLDER));
items.set('lehre:owner', 'Someone');
items.set('lehre:repo', 'lehre-base');
items.set('lehre:token', 'KEY');

/** the time of the double-press guard, moved by hand */
let clock = 1000;

Date.now = () => clock;

const visit = async number => {
  await import(`../js/app.js?quiz-visit=${number}`);
  await settle();
};
const text = () => textOf(main);
const asked = () => textOf(all(main).find(node => node.className === 'quiz__prompt')).replace('про ', '');
const submit = (later = 1000) => {
  clock += later;
  all(main).find(node => node.tag === 'form').listeners.submit({ preventDefault: () => {} });
};
const reply = typed => {
  type('answer', typed);
  submit();
};
/** the right answer and on to the next question */
const pass = () => {
  reply(asked());
  submit();
};
const puts = () => requests.filter(one => one.method === 'PUT');
const kept = key => JSON.parse(items.get(key) ?? 'null');

/** the whole database, from its word list to the first question */
const start = async () => {
  await go('#/quiz/alle');
  button('Quiz starten').listeners.click();
};

test('the door and the list of the whole database; the newest day is read, an older one is not needed', async () => {
  globalThis.location.hash = '#/quiz';
  await visit(1);
  await settle();

  assert.match(text(), /21Wörter · 20 ohne Note/);
  assert.match(text(), /Arbeit des Tages.*02\.04\.16WörterQuiz öffnen/);
  await go('#/quiz/alle');
  assert.match(text(), /Das Quiz fragt alle 21 Wörter deiner Datenbank, 15 auf einmal, zuerst die ohne Note\./);
  assert.deepEqual(requests.map(one => one.name).filter(one => one.startsWith('days/')), ['days/2031-04-02.json']);
  assert.ok(button('Quiz starten'));
  assert.equal(all(main).some(node => node.attributes.role === 'status'), false, 'nothing waits for sending');
});

test('a question: the Ukrainian alone; the field has the focus; nothing typed is no answer', () => {
  button('Quiz starten').listeners.click();

  assert.match(text(), /Frage 1 von 15/);
  assert.ok(NEWEST.includes(asked()));
  assert.doesNotMatch(text().replace(`про ${asked()}`, ''), /wort\d/, 'the German is not on the screen');
  assert.match(text(), /Schreib es auf Deutsch/);
  assert.equal(globalThis.document.activeElement, field('answer'));
  submit();
  assert.match(text(), /Schreib eine Antwort oder tipp auf „Weiß nicht“\./);
  assert.equal(kept('lehre:quiz').answers.length, 0);
});

test('a right answer: its verdict at once, kept in the browser; a press doubled does not skip it', () => {
  const key = asked();
  const input = field('answer');

  reply(key);
  assert.match(text(), /✓ genau/);
  assert.equal(kept('lehre:quiz').answers[0].line.key, key);
  assert.equal(kept('lehre:quiz').answers[0].line.typed, key);
  submit(100);
  assert.match(text(), /✓ genau/, 'the second press 0.1 s later is the same press');
  type('answer', 'anders');
  assert.equal(field('answer').value, key, 'the answer stands');
  submit();
  assert.match(text(), /Frage 2 von 15/);
  assert.equal(field('answer').value, '');
  assert.equal(field('answer'), input, 'the same field: the phone keeps its keyboard');
});

test('a miss: the right form is typed again, hidden while he types; only the first answer is written down', () => {
  const key = asked();
  const primary = () => all(main).find(node => node.attributes.type === 'submit');

  reply('ganz falsch');
  assert.match(text(), /✗ Fehler/);
  assert.match(text(), /Du hast geschrieben: „ganz falsch“/);
  assert.ok(text().includes(key.concat('✗')), 'the right form stands there');
  assert.equal(primary().disabled, true);

  type('answer', 'x');
  assert.match(text(), /versteckt, solange du schreibst/);
  button('Noch einmal zeigen').listeners.click();
  assert.doesNotMatch(text(), /versteckt/);
  submit();
  assert.match(text(), /Frage 2 von 15/, 'a wrong form does not open the way');

  type('answer', key);
  assert.equal(primary().disabled, false);
  submit();
  assert.match(text(), /Frage 3 von 15/);

  const { answers } = kept('lehre:quiz');

  assert.equal(answers.length, 2);
  assert.equal(answers[1].line.typed, 'ganz falsch');
  assert.equal(answers[1].line.cls, 'check');
});

test('«Weiß nicht» is an answer too; the umlaut keys write at the caret', () => {
  button('ü').listeners.click();
  assert.equal(field('answer').value, 'ü');
  type('answer', '');

  const key = asked();

  button('Weiß nicht').listeners.click();
  assert.match(text(), /\? weiß nicht/);
  assert.match(text(), /Du hast „Weiß nicht“ gewählt\./);
  type('answer', key);
  submit();
  assert.equal(kept('lehre:quiz').answers[2].line.cls, 'dontknow');
});

test('a broken-off batch goes on at the next visit, with the same words', async () => {
  const before = kept('lehre:quiz');

  await visit(2);
  assert.match(text(), /Frage 4 von 15/);
  assert.equal(asked(), before.items[3].key);
  assert.deepEqual(kept('lehre:quiz'), before);
  assert.equal(puts().length, 0, 'nothing is sent before the batch is over');
});

test('the last answer closes the batch; with no network it waits, and its words are not asked again', async () => {
  github.network = 'offline';

  for (let left = 11; left > 0; left -= 1) {
    pass();
  }

  assert.match(text(), /Frage 15 von 15/);

  const run = kept('lehre:quiz');

  reply(asked());
  assert.equal(items.has('lehre:quiz'), false, 'closed with the last answer, before the last press');
  assert.equal(kept('lehre:answers').length, 1);
  await settle();
  assert.ok(button('Zum Ergebnis'));
  submit();

  assert.match(text(), /Batch 1 ist fertig/);
  assert.match(text(), /13 von 15 genau/);
  assert.match(text(), /ganz falsch → wort/);
  assert.match(text(), /15 Antworten noch nicht gesendet\. Sie warten in diesem Browser\./);
  assert.match(text(), /Keine Verbindung zu GitHub\./);

  button('Beenden').listeners.click();
  await settle();
  assert.match(text(), / · 5 ohne Note/);
  await go('#/quiz/alle');
  assert.match(text(), /alle 6 Wörter deiner Datenbank/, 'the 15 answered ones are left out');
  await go('#/quiz');
  assert.equal(run.items.length, 15);
});

test('back on the net it goes: one new file of the day, every line as the PC reads it', async () => {
  const [waiting] = kept('lehre:answers');
  const before = puts().length;

  github.network = 'ok';
  handlers.online();
  await settle();

  assert.equal(puts().length, before + 1);

  const put = puts().at(-1);
  const body = JSON.parse(put.body);

  assert.match(put.url, /^https:\/\/api\.github\.com\/repos\/Someone\/lehre-base\/contents\/answers\//);
  assert.match(put.name, /^answers\/\d{4}-\d{2}-\d{2}\/[0-9a-f-]{36}-b1-[0-9a-f-]{36}\.jsonl$/);
  assert.deepEqual(Object.keys(body).toSorted(), ['content', 'message'], 'no sha: a file there is never written over');
  assert.equal(body.message, 'answers: 15');
  assert.equal(files.get(put.name), waiting.text);

  const lines = waiting.text.trimEnd().split('\n').map(line => JSON.parse(line));

  assert.equal(lines.length, 15);
  assert.equal(new Set(lines.map(line => line.id)).size, 15);
  assert.equal(new Set(lines.map(line => line.sit)).size, 1);
  assert.ok(lines.every(line => validateEvent(line).ok));
  assert.equal(items.has('lehre:answers'), false, 'it has left the browser');
  assert.match(text(), / · 5 ohne Note/, 'and its words stay hidden');
});

test('the next visit finds the answers on GitHub: the words stay hidden, the file is not read twice', async () => {
  await visit(3);
  assert.match(text(), / · 5 ohne Note/);

  const path = puts().at(-1).name;

  assert.equal(requests.filter(one => one.method === 'GET' && one.name === path).length, 0, 'this browser knows its own file');

  // another device: no kept copy, the file is read
  items.delete('lehre:base');
  await visit(4);
  assert.equal(requests.filter(one => one.method === 'GET' && one.name === path).length, 1);
  assert.match(text(), / · 5 ohne Note/);

  // the PC has taken the file in and marked the words
  files.delete(path);
  await visit(5);
  assert.match(text(), / · 20 ohne Note/, 'gone from answers/: the marks decide again');
});

test('a page left open: back on it after more than an hour, the base is read again, quietly', async () => {
  const minutes = count => count * 60 * 1000;
  const back = async (state = 'visible') => {
    globalThis.document.visibilityState = state;
    handlers.visibilitychange();
    await settle();
  };
  const before = requests.length;
  const old = files.get('vocabulary.json');

  files.set('vocabulary.json', JSON.stringify([...JSON.parse(old), word('neu01'), word('neu02')]));
  clock += minutes(59);
  await back();
  assert.equal(requests.length, before, 'not an hour yet');
  clock += minutes(2);
  await back('hidden');
  assert.equal(requests.length, before, 'leaving is not coming back');

  github.network = 'offline';
  await back();
  assert.ok(requests.length > before);
  assert.match(text(), / · 20 ohne Note/, 'a reading that fails leaves the old base on the screen');
  assert.doesNotMatch(text(), /Das hat nicht geklappt/);

  github.network = 'ok';
  await back();
  assert.match(text(), / · 22 ohne Note/, 'the next return tries again');

  const after = requests.length;

  await back();
  assert.equal(requests.length, after, 'the hour begins anew');

  files.set('vocabulary.json', old);
  await visit(6);
});

test('× ends the batch: what is answered is written down, the rest stays in the queue', async () => {
  await start();
  pass();
  pass();

  const before = puts().length;

  all(main).find(node => node.attributes['aria-label'] === 'Quiz beenden').listeners.click();
  await settle();
  assert.match(text(), /Batch 1 ist fertig/);
  assert.match(text(), /2 von 2 genau/);
  assert.match(status(), /Gesendet\./);
  assert.equal(puts().length, before + 1);
  assert.equal(files.get(puts().at(-1).name).trimEnd().split('\n').length, 2);

  // the next one: the same sitting, its second file
  await settle();
  button('Nächster Batch').listeners.click();
  pass();
  all(main).find(node => node.attributes['aria-label'] === 'Quiz beenden').listeners.click();
  await settle();
  assert.match(text(), /Batch 2 ist fertig/);

  const [first, second] = puts().slice(-2).map(put => /\/([0-9a-f-]{36})-b(\d)-/.exec(put.name).slice(1));

  assert.equal(first[0], second[0]);
  assert.deepEqual([first[1], second[1]], ['1', '2']);

  // a question on the screen while the page is drawn again (an earlier quiz has just arrived): its
  // nodes are not touched, or the phone would close its keyboard
  button('Nächster Batch').listeners.click();
  pass();

  let arrive;

  github.hold.PUT = new Promise(resolve => {
    arrive = resolve;
  });
  all(main).find(node => node.attributes['aria-label'] === 'Quiz beenden').listeners.click();
  await settle();
  assert.match(status(), /Sende 1 Antwort …/);
  button('Nächster Batch').listeners.click();

  const { insertBefore, removeChild } = main;
  let redrawn = 0;

  main.insertBefore = function (...one) {
    redrawn += 1;
    insertBefore.apply(this, one);
  };
  main.removeChild = function (...one) {
    redrawn += 1;
    removeChild.apply(this, one);
  };
  assert.equal(items.has('lehre:answers'), true, 'still on its way');
  arrive();
  github.hold.PUT = null;
  await settle();
  assert.equal(items.has('lehre:answers'), false, 'arrived meanwhile');
  assert.match(text(), /Frage 1 von/);
  assert.equal(redrawn, 0);
  Object.assign(main, { insertBefore, removeChild });

  // × before any answer leaves no trace
  all(main).find(node => node.attributes['aria-label'] === 'Quiz beenden').listeners.click();
  await settle();
  assert.equal(puts().length, before + 3);
  assert.equal(items.has('lehre:quiz'), false);
  assert.ok(button('Quiz starten'), 'back on the word list');
  await go('#/quiz');
  assert.match(text(), / · 16 ohne Note/);
});

test('a key that may not write: the answers wait and the reason is said; «Schlüssel löschen» keeps them', async () => {
  assert.equal(items.has('lehre:sent'), true, 'the quiz before this one');
  github.writing = 403;
  await start();
  pass();
  all(main).find(node => node.attributes['aria-label'] === 'Quiz beenden').listeners.click();
  await settle();
  assert.match(text(), /1 Antwort noch nicht gesendet\./);
  assert.match(text(), /Contents — Read and write/);

  await go('#/einstellungen');
  button('Schlüssel löschen …').listeners.click();
  button('Ja, wirklich löschen').listeners.click();
  await settle();
  assert.match(status(), /Noch nicht gesendete Antworten: 1\./);
  assert.equal(items.has('lehre:token'), false);
  assert.equal(kept('lehre:answers').length, 1);
  assert.equal(items.has('lehre:sent'), false, 'what GitHub has, words of his all the same, goes with the key');

  // another repository does not get them; its own does, whatever the case of the name he types
  github.writing = 'ok';

  const before = puts().length;
  const save = async (repo, owner = 'Someone') => {
    type('owner', owner);
    type('repo', repo);
    type('token', 'KEY-TWO');
    all(main).find(node => node.tag === 'form').listeners.submit({ preventDefault: () => {} });
    await settle();
  };

  await save('lehre-other');
  assert.equal(puts().length, before);
  await save('Lehre-Base', 'someone');
  assert.equal(puts().length, before + 1, 'at the first connection');
  assert.equal(items.has('lehre:answers'), false);
  await save('lehre-base');
});

/** makes GitHub's answers to one kind of request wait; what it returns lets them through */
const slow = method => {
  let release;

  github.hold[method] = new Promise(resolve => {
    release = resolve;
  });

  return () => {
    github.hold[method] = null;
    release();

    return settle();
  };
};
const save = async repo => {
  type('repo', repo);
  all(main).find(node => node.tag === 'form').listeners.submit({ preventDefault: () => {} });
  await settle();
};
const back = async () => {
  clock += 61 * 60 * 1000;
  globalThis.document.visibilityState = 'visible';
  handlers.visibilitychange();
  await settle();
};
const leave = () => all(main).find(node => node.attributes['aria-label'] === 'Quiz beenden').listeners.click();

test('an answer to an older load that comes after a newer one changes nothing', async () => {
  const words = files.get('vocabulary.json');

  for (const network of ['ok', 'offline']) {
    files.set('vocabulary.json', JSON.stringify([word('uralt')]));
    github.network = network;
    await go('#/einstellungen');

    const arrive = slow('GET');

    await save('lehre-base');
    assert.match(status(), /Verbinde …/);

    // saved once more: this load is answered at once
    github.hold.GET = null;
    github.network = 'ok';
    files.set('vocabulary.json', words);
    await save('lehre-base');
    assert.match(status(), /Verbunden · 21 Wörter geladen\./);

    await arrive();
    assert.match(status(), /Verbunden · 21 Wörter geladen\./, `the older load, ${network}`);
    assert.equal(JSON.parse(kept('lehre:base').files['vocabulary.json'].text).length, 21);
  }
});

test('a quiz sent while the base is being read: its words do not come back with the older picture', async () => {
  await go('#/quiz');

  // answers/ is empty when the load looks: were a day's folder there, it would find the new file in it
  [...files.keys()].filter(name => name.startsWith('answers/')).forEach(name => files.delete(name));
  await back();

  const count = () => Number(/ · (\d+) ohne Note/.exec(text())[1]);
  const before = count();
  const arrive = slow('GET');

  // the load has asked for answers/ already; what it was told is on its way
  await back();
  github.hold.GET = null;
  await start();
  pass();
  leave();
  await settle();
  assert.match(status(), /Gesendet\./);
  await arrive();
  button('Beenden').listeners.click();
  await settle();
  assert.equal(count(), before - 1);

  // the PC takes it in without a mark (a slip): the next reading brings the word back
  const { name } = puts().at(-1);

  files.set(name.replace('answers/', 'taken/'), files.get(name));
  files.delete(name);
  await back();
  assert.equal(count(), before);
});

test('another account while answers are on their way: they arrive, and the new one\'s own go after them', async () => {
  const text = '{"key":"fremd"}\n';

  items.set('lehre:answers', JSON.stringify([{ to: 'someone/lehre-other', path: 'answers/2031-04-03/x.jsonl', keys: ['fremd'], text }]));
  await start();
  pass();

  const arrive = slow('PUT');

  leave();
  await settle();

  const mine = puts().at(-1);

  assert.match(mine.url, /\/lehre-base\//);
  // the stand-in keeps one set of files for every repository: the other one does not hold this file
  files.delete(mine.name);
  await go('#/einstellungen');
  github.hold.PUT = null;
  await save('lehre-other');
  assert.equal(puts().at(-1), mine, 'one sending at a time');
  await arrive();
  assert.match(puts().at(-1).url, /\/lehre-other\/contents\/answers\/2031-04-03\/x\.jsonl$/);
  assert.equal(items.has('lehre:answers'), false);
  assert.equal(mine.name in kept('lehre:base').files, false, 'the old account\'s file is not noted under the new one');
  await save('lehre-base');
});

test('the example base: a quiz to look at, nothing kept, nothing sent', async () => {
  const before = { puts: puts().length, keys: [...items.keys()].filter(key => key !== 'lehre:demo').toSorted() };

  await go('#/einstellungen');
  button('Beispiel ansehen').listeners.click();
  await settle();
  await go('#/quiz');
  assert.match(text(), / · 7 ohne Note/);
  await start();
  button('Weiß nicht').listeners.click();
  all(main).find(node => node.attributes['aria-label'] === 'Quiz beenden').listeners.click();
  await settle();
  assert.match(text(), /Im Beispiel wird nichts gespeichert\./);
  assert.match(text(), /0 von 1 genau/);
  // the first «Beenden» is the banner's: out of the example
  button('Beenden').listeners.click();
  await settle();
  assert.equal(puts().length, before.puts);
  assert.deepEqual([...items.keys()].filter(key => key !== 'lehre:demo').toSorted(), before.keys);
});

test('no grading.json, or a broken one: the quiz says so and does not start', async () => {
  for (const broken of ['{"v":1}', 'not json']) {
    files.set('grading.json', broken);
    await visit(`broken-${broken.length}`);
    await go('#/quiz/alle');
    assert.match(text(), /Das Quiz kann nicht bewerten/);
    assert.match(text(), /grading\.json/);
    assert.equal(find('Quiz starten'), undefined);
    await go('#/woerter');
    button('Meine WörterGanze Datenbank').listeners.click();
    assert.equal(all(main).filter(node => node.className === 'word').length, 21, 'the other screens work');
  }
});

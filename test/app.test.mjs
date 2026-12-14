// The page's wiring (js/app.js with its screens), run on a stand-in document: no browser, no
// network. It reads the example base from disk, as GitHub's answers or as the demo folder.
// One story, step after step: the module keeps the page's state, as a tab does.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { all, openBrowser, root, textOf } from '../tools/stand-in-browser.mjs';

const { main, items, handlers, requests, files, github, settle, go, button, field, type, status } = openBrowser();

await import('../js/app.js');
await settle();

// --- the story ----------------------------------------------------------------------------

test('with nothing kept, a screen says there is no connection and asks nothing of GitHub', () => {
  assert.match(textOf(main), /Noch keine Verbindung/);
  assert.equal(requests.length, 0);
  assert.equal(globalThis.document.title, 'Wörterbuch · Deutsch');
});

test('what he typed and has not saved survives a redraw (a theme tap; a load that ends meanwhile)', async () => {
  await go('#/einstellungen');
  assert.equal(field('repo').value, 'lehre-base');

  type('owner', 'someone');
  type('token', 'KEY-ONE');
  field('show').checked = true;
  field('show').listeners.change();
  field('token').focus();
  button('Dunkel').listeners.click();

  assert.equal(globalThis.document.documentElement.dataset.theme, 'dark');
  assert.equal(items.get('lehre:theme'), 'dark');
  assert.equal(field('owner').value, 'someone');
  assert.equal(field('token').value, 'KEY-ONE');
  assert.equal(field('token').type, 'text', 'the «show the key» box stays as he set it');
  assert.equal(globalThis.document.activeElement, field('token'), 'the field he typed into keeps the focus');
  assert.equal(items.has('lehre:token'), false, 'typed is not saved');
  assert.equal(requests.length, 0);
});

test('a save keeps the key and reads the base from his repository with it', async () => {
  all(main).find(node => node.tag === 'form').listeners.submit({ preventDefault: () => {} });
  await settle();

  assert.equal(items.get('lehre:owner'), 'someone');
  assert.equal(items.get('lehre:token'), 'KEY-ONE');
  assert.match(status(), /Verbunden · 22 Wörter geladen\./);
  assert.ok(requests.length >= 5);
  assert.ok(requests.every(one => one.url.startsWith('https://api.github.com/repos/someone/lehre-base/contents/')));
  assert.ok(requests.every(one => one.key === 'Bearer KEY-ONE'));
  assert.ok(items.get('lehre:base').includes('der Flurb'), 'the copy for the next visit');

  // a newer text typed after the save is kept through the next redraw too
  type('token', 'KEY-TWO-not-saved');
  button('System').listeners.click();
  assert.equal(field('token').value, 'KEY-TWO-not-saved');
  assert.equal(items.get('lehre:token'), 'KEY-ONE');
});

test('the words of his base are on the screen; a day is read when it is opened', async () => {
  await go('#/woerter');
  button('Meine WörterGanze Datenbank').listeners.click();
  assert.equal(all(main).filter(node => node.className === 'word').length, 22);

  const before = requests.length;

  button('Tag').listeners.click();
  await settle();
  assert.equal(requests.length, before + 1, 'one request: the newest day');
  assert.match(requests.at(-1).url, /contents\/days\/2031-03-16\.json$/);
  assert.equal(all(main).filter(node => node.className === 'word').length, 6);
  button('Buch').listeners.click();
});

const withClass = name => all(main).filter(node => node.className?.split(' ').includes(name));
/** the books' row: «A1.1 · Entwurf», the open one with a star */
const shelves = () => withClass('book').map(node => `${node.children.map(textOf).join(' · ')}${node.className.includes('--on') ? '*' : ''}`);
const labelled = label => all(main).find(node => node.attributes?.['aria-label'] === label);

test('grammar: the level card and the books are those of the Wörterbuch, with one choice', async () => {
  const badges = () => withClass('badge').map(textOf);

  await go('#/grammatik');
  // nothing picked yet: the book he learns from now
  assert.deepEqual(shelves(), ['Hier! A2.1 · Buch · aktuell*', 'Extra · Entwurf']);
  assert.match(requests.at(-1).url, /contents\/grammar\/a2-1\.md$/);
  assert.deepEqual(badges(), [], 'a checked book has no mark');

  const [strip] = withClass('level__strip');

  assert.equal(strip.scrollLeft, 300, 'the card stands on the book\'s level');

  // a link to a book picks it, for the other screens too; the draft is read from its own folder
  await go('#/grammatik/a1-1.md');
  assert.match(requests.at(-1).url, /contents\/grammar-draft\/a1-1\.md$/);
  assert.deepEqual(shelves(), ['Hier! A1.1 · Entwurf*', 'Hier! A1.2 · noch keine Grammatik', 'Extra · Entwurf']);
  assert.deepEqual(badges(), ['Entwurf · nicht geprüft'], 'the whole mark over the topics');
  assert.match(textOf(main), /sein — бути/);
  assert.equal(strip.scrollLeft, 0);
  await go('#/grammatik/a1-1.md/1');
  assert.deepEqual(badges(), ['Entwurf · nicht geprüft'], 'on a topic\'s page');
  assert.equal(withClass('level').length, 0, 'a topic is read alone');
  await go('#/quiz');
  assert.match(shelves()[0], /^Hier! A1\.1 .*\*$/, 'one choice: the Quiz stands on it too');
  await go('#/grammatik');
  assert.match(shelves()[0], /^Hier! A1\.1 .*\*$/);

  // the card is turned while the address still names the book of the other level
  await go('#/grammatik/a1-1.md');
  labelled('Nächstes Niveau').listeners.click();
  await settle();
  assert.deepEqual([globalThis.location.hash, shelves()[0]], ['#/grammatik', 'Hier! A2.1 · Buch · aktuell*']);
  assert.ok(withClass('books--in').length, 'the level\'s books slide in');
  assert.match(textOf(main), /plimmen — дієслово/);
  labelled('Vorheriges Niveau').listeners.click();
  await settle();
  assert.match(shelves()[0], /^Hier! A1\.1 .*\*$/, 'the level\'s own book again');
});

test('grammar: a book with no grammar says so; «Extra» stands beside the books and is none of them', async () => {
  const before = requests.length;

  button('Hier! A1.2noch keine Grammatik').listeners.click();
  await settle();
  assert.match(textOf(main), /Zu Hier! A1\.2 gibt es noch keine Grammatik\./);
  assert.equal(withClass('topic').length, 0);
  assert.equal(requests.length, before, 'nothing to ask for');

  button('ExtraEntwurf').listeners.click();
  await settle();
  assert.equal(globalThis.location.hash, '#/grammatik/outside-books.md');
  assert.match(requests.at(-1).url, /contents\/grammar-draft\/outside-books\.md$/);
  assert.deepEqual(shelves(), ['Hier! A1.1 · Entwurf', 'Hier! A1.2 · noch keine Grammatik', 'Extra · Entwurf*']);
  assert.match(textOf(main), /Entwurf · nicht geprüft.*zwischunter/);

  // back to the very book that is chosen
  button('Hier! A1.2noch keine Grammatik').listeners.click();
  await settle();
  assert.equal(globalThis.location.hash, '#/grammatik');
  assert.match(shelves()[1], /\*$/);

  button('Hier! A1.1Entwurf').listeners.click();
  assert.match(textOf(main), /sein — бути/, 'on the same address the page is drawn at once');
  await go('#/grammatik/a2-1.md');
  await go('#/woerter');
});

test('grammar: an address of a text that is not there says so, and shows no other one in its place', async () => {
  const before = requests.length;

  for (const address of ['gone.md', 'gone.md/1']) {
    await go(`#/grammatik/${address}`);
    assert.match(textOf(main), /„gone\.md“ gibt es hier nicht\./, address);
    assert.equal(withClass('topic').length + withClass('prose').length, 0, address);
    assert.ok(shelves().every(one => !one.endsWith('*')), address);
  }

  assert.equal(requests.length, before, 'nothing is asked for');
  // the books stand there all the same: one tap leads on
  withClass('book')[0].listeners.click();
  await settle();
  assert.equal(globalThis.location.hash, '#/grammatik');
  assert.ok(withClass('topic').length > 0);
  await go('#/woerter');
});

test('grammar: with no book in the course the shelves stand alone, the highest level open', async () => {
  files.set('vocabulary.json', '[]');
  files.set('lektion.json', '{"v":1,"words":{}}');
  files.set('books/a1-1.json', null);
  files.set('books/a2-1.json', null);
  await import('../js/app.js?visit=no-course');
  await settle();
  await go('#/grammatik');
  assert.deepEqual(shelves(), ['A1.1 · Entwurf', 'A2.1 · Nicht aus den Büchern*', 'Extra · Entwurf']);
  assert.equal(withClass('level').length, 0);
  assert.match(textOf(main), /plimmen — дієслово/);
  files.clear();
  await import('../js/app.js?visit=course-again');
  await settle();
  assert.deepEqual(shelves()[0], 'Hier! A2.1 · Buch · aktuell*');
  await go('#/woerter');
});

test('grammar: a draft checked meanwhile: the checked book is read, never the draft\'s text without its mark', async () => {
  const now = Date.now;
  const checked = '# Geprüft\n\n## L1 · Neues Thema\n\nText.\n';
  const move = () => {
    files.set('grammar/a1-1.md', checked);
    files.set('grammar-draft/a1-1.md', null);
  };

  // the page left open for more than an hour, on the draft
  await go('#/grammatik/a1-1.md');
  assert.match(textOf(main), /Entwurf · nicht geprüft/);
  move();
  Date.now = () => now() + 61 * 60 * 1000;
  handlers.visibilitychange();
  await settle();
  Date.now = now;
  assert.match(textOf(main), /Neues Thema/);
  assert.doesNotMatch(textOf(main), /Entwurf · nicht geprüft|sein — бути/);

  // the next visit, over a copy kept from before the move: the draft is gone, the book is there
  files.clear();
  await import('../js/app.js?visit=draft');
  await settle();
  assert.match(textOf(main), /Entwurf · nicht geprüft/);
  move();
  await import('../js/app.js?visit=checked');
  await settle();
  assert.match(textOf(main), /Neues Thema/);
  assert.doesNotMatch(textOf(main), /Das hat nicht geklappt/);

  files.clear();
  await import('../js/app.js?visit=after');
  await settle();
  await go('#/woerter');
});

test('the next visit with no network shows the copy kept from the last one, and says so', async () => {
  github.network = 'offline';
  // a new visit: the page's script runs anew, over the same storage
  await import('../js/app.js?visit=2');
  await settle();
  github.network = 'ok';

  button('Meine WörterGanze Datenbank').listeners.click();
  assert.equal(all(main).filter(node => node.className === 'word').length, 22);
  assert.match(textOf(main), /Du siehst den Stand vom letzten Besuch\./);
  assert.match(textOf(main), /Keine Verbindung zu GitHub\./);
});

test('a save under another account never shows the old account\'s words', async () => {
  await go('#/einstellungen');
  type('owner', 'other');
  // the key field still holds the text typed and not saved earlier: a save takes what stands there
  type('token', 'KEY-ONE');
  all(main).find(node => node.tag === 'form').listeners.submit({ preventDefault: () => {} });
  await settle();

  assert.equal(items.get('lehre:owner'), 'other');
  assert.equal(items.has('lehre:base'), false, 'the old copy is dropped at the save');
  await go('#/woerter');
  assert.equal(all(main).filter(node => node.className === 'word').length, 0);
  assert.match(textOf(main), /Der Schlüssel ist falsch, abgelaufen oder widerrufen\./);

  // back to his own account for the rest of the story
  await go('#/einstellungen');
  type('owner', 'someone');
  all(main).find(node => node.tag === 'form').listeners.submit({ preventDefault: () => {} });
  await settle();
  assert.match(status(), /Verbunden · 22 Wörter geladen\./);
});

test('«Schlüssel löschen» takes the key, the probe page\'s key and the copy of the base out of the browser', async () => {
  // the names the probe page really uses, read from its own source
  const probeKeys = [
    ...new Set(fs.readFileSync(path.join(root, 'probe', 'index.html'), 'utf8').match(/'lehre-probe:[a-z-]+'/g)),
  ].map(name => name.slice(1, -1));

  assert.equal(probeKeys.length, 3);

  for (const key of probeKeys) {
    items.set(key, 'left by the probe');
  }

  await go('#/einstellungen');
  button('Schlüssel löschen …').listeners.click();
  assert.equal(items.get('lehre:token'), 'KEY-ONE', 'the first tap only asks');
  button('Ja, wirklich löschen').listeners.click();
  await settle();

  for (const key of ['lehre:token', 'lehre:base', ...probeKeys]) {
    assert.equal(items.has(key), false, `${key} is gone`);
  }

  assert.equal(items.get('lehre:owner'), 'someone', 'the account is no secret and stays');
  assert.match(status(), /Der Schlüssel ist aus diesem Browser gelöscht\./);
  assert.equal(field('token').value, '', 'and no typed key comes back into the field');

  await go('#/woerter');
  assert.match(textOf(main), /Noch keine Verbindung/);
});

test('the example base opens with no key and no request to GitHub', async () => {
  const before = requests.length;

  button('Beispiel ansehen').listeners.click();
  await settle();
  button('Meine WörterGanze Datenbank').listeners.click();

  assert.equal(all(main).filter(node => node.className === 'word').length, 22);
  assert.match(textOf(main), /Beispiel mit erfundenen Wörtern\./);
  assert.ok(requests.slice(before).every(one => one.url.startsWith('demo/') && one.key === null));
  assert.equal(items.has('lehre:base'), false, 'the example is never kept as his base');

  button('Beenden').listeners.click();
  await settle();
  assert.match(textOf(main), /Noch keine Verbindung/);
});

// --- the page as a file -------------------------------------------------------------------

test('index.html: nothing but this folder\'s own files, and no address to talk to but GitHub\'s API', () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const policy = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html)?.[1];

  assert.equal(
    policy,
    "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src data:; " +
      "connect-src 'self' https://api.github.com; base-uri 'none'; form-action 'none'",
  );
  // no script or style written into the page itself, none from another host
  assert.deepEqual(
    [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)].map(found => [found[1].trim(), found[2].trim()]),
    [
      ['src="js/theme.js"', ''],
      ['type="module" src="js/app.js"', ''],
    ],
  );
  assert.doesNotMatch(html, /<style|style=|\son[a-z]+=/);
  assert.doesNotMatch(html, /(src|href)="(https?:)?\/\//);
});

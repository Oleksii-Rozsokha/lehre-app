// A word said aloud (lib/speech.js) and its button (js/ui.js), on a stand-in of the browser's voices.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { createSpeech, germanVoice, spokenOf } from '../lib/speech.js';
import { openBrowser } from '../tools/stand-in-browser.mjs';

const vocabulary = JSON.parse(fs.readFileSync(new URL('../demo/vocabulary.json', import.meta.url), 'utf8'));
const { items, main, settle, go, button, type, field } = openBrowser();
const { speakButton } = await import('../js/ui.js');
const { all, textOf } = await import('../tools/stand-in-browser.mjs');

const voice = (lang, localService = true) => ({ lang, localService });

/** the browser's engine: what it was told, and the voices it has */
const engineOf = voices => ({
  voices,
  said: [],
  cancelled: 0,
  getVoices() {
    return this.voices;
  },
  addEventListener(name, listener) {
    this[name] = listener;
  },
  speak(one) {
    this.said.push(one);
  },
  cancel() {
    this.cancelled += 1;
  },
});

globalThis.SpeechSynthesisUtterance = class {
  constructor(text) {
    this.text = text;
  }
};

test('a German voice of the device itself; one over the network is none', () => {
  assert.equal(germanVoice([voice('en-US'), voice('den'), voice('de-DE', false)]), null);
  assert.equal(germanVoice([voice('de_AT'), voice('de_DE')]).lang, 'de_DE');
  assert.equal(germanVoice([voice('de-CH')]).lang, 'de-CH');
  assert.equal(createSpeech(undefined).canSpeak(), false, 'a browser with no voices at all');
});

test('what is said: the noun without its plural, no brackets, no dots', () => {
  assert.equal(spokenOf({ de: 'der Flurb, -e', group: 'noun' }), 'der Flurb');
  assert.equal(spokenOf({ de: 'Ja, das plimmt.', group: 'phrase' }), 'Ja, das plimmt.');
  assert.equal(spokenOf({ de: 'plimmen (trennbar) …', group: 'verb' }), 'plimmen');
  assert.equal(spokenOf({ de: 'flurb / krapf', group: 'adj' }), 'flurb, krapf');
});

test('the button: yellow while it speaks; pressed again it stops; another one takes over', () => {
  const engine = engineOf([voice('de-DE')]);
  const speech = createSpeech(engine);
  const first = speakButton(speech, { de: 'der Flurb, -e', group: 'noun' });
  const second = speakButton(speech, { de: 'plimmen', group: 'verb' });
  const states = () => [first, second].map(one => one.attributes['aria-pressed']);

  first.listeners.click();
  assert.deepEqual([engine.said.at(-1).text, engine.said.at(-1).lang], ['der Flurb', 'de-DE']);
  assert.deepEqual(states(), ['true', 'false']);
  second.listeners.click();
  assert.deepEqual(states(), ['false', 'true']);
  // the first one's end arrives late: the second goes on
  engine.said[0].onend();
  assert.deepEqual([states(), engine.cancelled], [['false', 'true'], 1]);
  engine.said[1].onend();
  assert.deepEqual(states(), ['false', 'false']);

  first.listeners.click();
  first.listeners.click();
  assert.deepEqual(states(), ['false', 'false']);
  assert.equal(engine.said.length, 3, 'the second press says nothing');
  first.listeners.click();
  engine.said.at(-1).onerror();
  assert.deepEqual(states(), ['false', 'false'], 'a voice that fails leaves no yellow button');
  assert.equal(speakButton(createSpeech(engineOf([voice('en-GB')])), { de: 'x', group: 'verb' }), null);
});

test('the page: no button without a voice; when the voices come, every word and the right form get theirs', async () => {
  const engine = engineOf([]);
  const speakers = () => all(main).filter(node => node.className?.split(' ').includes('speak'));

  globalThis.window.speechSynthesis = engine;
  items.set('lehre:demo', '1');
  globalThis.location.hash = '#/woerter';
  await import('../js/app.js?speech');
  await settle();
  assert.equal(speakers().length, 0);
  engine.voices = [voice('de-DE')];
  engine.voiceschanged();
  assert.equal(speakers().length, all(main).filter(node => node.className === 'word__de').length);
  assert.ok(speakers().length > 0);

  await go('#/quiz/tag');
  button('Quiz starten').listeners.click();
  assert.equal(speakers().length, 0, 'before the answer it would give it away');
  button('Weiß nicht').listeners.click();
  assert.equal(speakers().length, 1);

  const [speaker] = speakers();

  speaker.listeners.click();
  type('answer', 'x');
  assert.match(textOf(main), /versteckt, solange du schreibst/);
  assert.deepEqual(speakers(), [speaker], 'the form is hidden while he copies it, the ▶ stays');
  assert.equal(speaker.attributes['aria-pressed'], 'true', 'and it goes on speaking');

  // the next word, answered right: a ▶ of its own, before the form
  const submit = () => all(main).find(node => node.tag === 'form').listeners.submit({ preventDefault: () => {} });
  const withClass = name => all(main).find(node => node.className === name);

  type('answer', engine.said.at(-1).text);
  await settle(450);
  submit();
  assert.match(textOf(main), /Frage 2 von 5/);
  assert.equal(speakers().length, 0);

  const prompt = textOf(withClass('quiz__prompt'));
  const { key } = vocabulary.find(word => word.uk === prompt);

  type('answer', key);
  submit();
  assert.match(textOf(main), /✓ genau/);
  assert.deepEqual(speakers().map(one => one.attributes['aria-label']), [`Anhören: ${key}`]);
  assert.notEqual(speakers()[0], speaker);

  const order = all(withClass('quiz__zone'));

  assert.ok(order.indexOf(speakers()[0]) < order.indexOf(withClass('quiz__form')));
});

test('the search field: × empties it and stays out of the way while it is empty', async () => {
  const clear = () => all(main).find(node => node.attributes?.['aria-label'] === 'Suche löschen');
  const count = () => all(main).filter(node => node.className?.startsWith('word word') || node.className === 'word').length;

  all(main).find(node => node.attributes?.['aria-label'] === 'Quiz beenden').listeners.click();
  await go('#/woerter');

  const before = count();

  assert.equal(clear().hidden, true);
  type('search', 'zzz');
  assert.deepEqual([count(), clear().hidden], [0, false]);
  clear().listeners.click();
  assert.deepEqual([count(), clear().hidden, field('search').value], [before, true, '']);
  assert.equal(globalThis.document.activeElement, field('search'));
  assert.match(textOf(main), /Wörter/);
});

// A word said aloud (lib/speech.js) and its button (js/ui.js), on a stand-in of the browser's voices.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { createSpeech, germanVoice, spokenOf } from '../lib/speech.js';
import { openBrowser } from '../tools/stand-in-browser.mjs';

const vocabulary = JSON.parse(fs.readFileSync(new URL('../demo/vocabulary.json', import.meta.url), 'utf8'));
const { items, main, handlers, settle, go, button, type, field } = openBrowser();
const { soundLine, soundTile, speakButton } = await import('../js/sound.js');
const { all, textOf } = await import('../tools/stand-in-browser.mjs');

const voice = (lang, localService = true) => ({ lang, localService, name: `Stimme ${lang}` });

/**
 * The browser's engine: what it was told, in order, and the voices it has. It speaks as long as the test
 * lets it (`speaking`); with `isDeaf` it takes a word and does nothing.
 */
const engineOf = (voices, { isDeaf = false } = {}) => ({
  voices,
  said: [],
  log: [],
  isDeaf,
  speaking: false,
  pending: false,
  paused: false,
  getVoices() {
    return this.voices;
  },
  addEventListener(name, listener) {
    this[name] = listener;
  },
  speak(one) {
    this.said.push(one);
    this.log.push(`speak ${one.text}`);
    this.speaking = !this.isDeaf;
  },
  cancel() {
    this.log.push('cancel');
    this.speaking = false;
    this.pending = false;
  },
  resume() {
    this.log.push('resume');
    this.paused = false;
  },
  /** the word is said to its end, and the browser tells it */
  end() {
    this.speaking = false;
    this.said.at(-1).onend();
  },
});

/** a clock of the test's own: what speech.js puts off runs when `pass` goes over its time */
const clockOf = () => {
  let time = 0;
  let waiting = [];

  return {
    later: (act, ms) => waiting.push({ at: time + ms, act }),
    pass: ms => {
      const end = time + ms;

      for (;;) {
        const next = waiting.filter(one => one.at <= end).sort((a, b) => a.at - b.at)[0];

        if (!next) {
          break;
        }

        waiting = waiting.filter(one => one !== next);
        time = next.at;
        next.act();
      }

      time = end;
    },
  };
};

const FLURB = { de: 'der Flurb, -e', group: 'noun' };
const PLIMMEN = { de: 'plimmen', group: 'verb' };

/** one word in a row of the page, its ▶ and what stands under it */
const rowOf = (engine, words = [FLURB]) => {
  const clock = clockOf();
  const speech = createSpeech(engine, () => {}, clock.later);
  const buttons = words.map(word => speakButton(speech, word));
  const row = globalThis.document.createElement('div');

  row.append(...buttons);

  return {
    clock,
    speech,
    press: (index = 0) => buttons[index].listeners.click(),
    isOn: (index = 0) => buttons[index].attributes['aria-pressed'] === 'true' && buttons[index].className.includes('--on'),
    note: () => row.children.filter(node => !buttons.includes(node)).map(textOf).join(),
  };
};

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

test('what the device can do: each state, and no verdict before the last look', () => {
  const states = (voices, ms) => {
    const clock = clockOf();
    const speech = createSpeech(engineOf(voices), () => {}, clock.later);

    clock.pass(ms);

    return speech.state();
  };

  assert.equal(states([voice('de-DE')], 0), 'ready');

  for (const [voices, state] of [
    [[], 'empty'],
    [[voice('en-GB')], 'none'],
    [[voice('en-GB'), voice('de-DE', false)], 'net'],
    [[voice('en-GB'), { lang: 'de-DE', name: 'x' }], 'unsure'],
    [[{ lang: 'de-DE', name: 'x' }, voice('de-AT', false)], 'net'],
  ]) {
    assert.equal(states(voices, 3000), 'waiting', state);
    assert.equal(states(voices, 3300), state);
  }

  assert.equal(createSpeech(undefined).state(), 'absent');
  assert.equal(createSpeech({ addEventListener() {} }).state(), 'absent', 'an engine that can do nothing');
});

test('voices that come late: with the browser\'s word for it, and without', () => {
  for (const isTold of [true, false]) {
    const engine = engineOf([]);
    const clock = clockOf();
    const seen = [];
    const speech = createSpeech(engine, () => seen.push(speech.state()), clock.later);

    clock.pass(300);
    engine.voices = [voice('de-DE')];

    if (isTold) {
      engine.voiceschanged();
    } else {
      clock.pass(500);
    }

    assert.deepEqual(seen, ['ready'], `told: ${isTold}`);
    assert.equal(speech.canSpeak(), true);
    clock.pass(10000);
    assert.deepEqual(seen, ['ready'], 'and the page is not drawn again for nothing');
  }

  // later than the last look: the page looks again when he comes back to it
  const engine = engineOf([]);
  const clock = clockOf();
  const seen = [];
  const speech = createSpeech(engine, () => seen.push(speech.state()), clock.later);

  clock.pass(10000);
  engine.voices = [voice('de-DE')];
  speech.look();
  speech.look();
  assert.deepEqual(seen, ['empty', 'ready']);
});

test('the button: yellow while it speaks; pressed again it stops; another one takes over', () => {
  const engine = engineOf([voice('de-DE')]);
  const { clock, press, isOn } = rowOf(engine, [FLURB, PLIMMEN]);
  const states = () => [isOn(0), isOn(1)];

  press(0);
  assert.deepEqual(engine.log, ['speak der Flurb'], 'inside the tap, or an iPhone says nothing');
  assert.deepEqual([engine.said[0].lang, engine.said[0].voice.lang], ['de-DE', 'de-DE']);
  assert.deepEqual(states(), [true, false]);
  press(1);
  assert.deepEqual(states(), [false, true]);
  assert.deepEqual(engine.log.slice(1), ['cancel'], 'not at once after the stop: the browser would lose its events');
  clock.pass(100);
  assert.deepEqual(engine.log.slice(1), ['cancel', 'speak plimmen']);
  // the first one's end arrives late: the second goes on
  engine.said[0].onend();
  assert.deepEqual(states(), [false, true]);
  engine.end();
  assert.deepEqual(states(), [false, false]);
  assert.equal(engine.log.filter(one => one === 'cancel').length, 1, 'a word that is over needs no stop');

  press(0);
  press(0);
  clock.pass(5000);
  assert.deepEqual(states(), [false, false]);
  assert.equal(engine.said.length, 3, 'the second press says nothing');
  assert.equal(engine.log.at(-1), 'cancel');

  // stopped before its turn came: it is not said after all
  press(0);
  press(1);
  press(1);
  clock.pass(5000);
  assert.deepEqual([states(), engine.said.length], [[false, false], 4]);

  // the late end of the first does not make the page forget the second: a press still stops it
  press(0);
  press(1);
  clock.pass(100);
  engine.said.at(-2).onend();
  press(1);
  clock.pass(5000);
  assert.deepEqual([states(), engine.said.length, engine.log.at(-1)], [[false, false], 6, 'cancel']);
  assert.equal(speakButton(createSpeech(engineOf([voice('en-GB')])), PLIMMEN), null);
});

test('an engine left paused or busy by somebody else is set going first', () => {
  const paused = engineOf([voice('de-DE')]);

  paused.paused = true;
  rowOf(paused).press();
  assert.deepEqual(paused.log, ['resume', 'speak der Flurb']);

  for (const stuck of ['speaking', 'pending']) {
    const engine = engineOf([voice('de-DE')]);
    const { clock, press, isOn } = rowOf(engine);

    engine[stuck] = true;
    press();
    clock.pass(100);
    assert.deepEqual(engine.log, ['cancel', 'speak der Flurb'], stuck);
    assert.equal(isOn(), true);
  }
});

test('a press that nobody hears is said under the word; the next word that is heard takes it away', () => {
  const engine = engineOf([voice('de-DE')], { isDeaf: true });
  const { clock, speech, press, isOn, note } = rowOf(engine);

  press();
  clock.pass(2300);
  assert.deepEqual([isOn(), note()], [true, ''], 'a slow voice is given its time');
  clock.pass(200);
  assert.deepEqual([isOn(), speech.problem()], [false, 'silent']);
  assert.equal(note(), 'Kein Ton: die Stimme hat nicht angefangen. Versuch es noch einmal.');
  assert.equal(engine.log.at(-1), 'cancel', 'the word must not come later, out of nowhere');
  assert.match(textOf(soundTile(speech)), /Beim letzten Wort: Kein Ton: die Stimme hat nicht angefangen/);

  engine.isDeaf = false;
  press();
  assert.deepEqual([isOn(), note()], [true, '']);
  clock.pass(600);
  engine.end();
  assert.deepEqual([isOn(), note(), speech.problem()], [false, '', null]);
  assert.doesNotMatch(textOf(soundTile(speech)), /Beim letzten Wort/);
});

test('an end with no beginning: of an engine that never spoke it is silence, of one that did speak it is the end', () => {
  for (const isAtOnce of [true, false]) {
    const engine = engineOf([voice('de-DE')], { isDeaf: true });
    const { clock, press, isOn, note, speech } = rowOf(engine);
    const speak = engine.speak;

    engine.speak = function speakAndEnd(one) {
      speak.call(this, one);

      if (isAtOnce) {
        one.onend();
      }
    };
    press();

    if (!isAtOnce) {
      clock.pass(50);
      engine.said.at(-1).onend();
    }

    assert.deepEqual([isOn(), speech.problem()], [false, 'silent'], `at once: ${isAtOnce}`);
    assert.match(note(), /die Stimme hat nicht angefangen/);
    clock.pass(20000);
    assert.equal(engine.said.length, 1);
  }

  // a very short word: over before the first look, and the browser told only of its end
  const engine = engineOf([voice('de-DE')]);
  const { clock, press, isOn, note, speech } = rowOf(engine);

  press();
  clock.pass(100);
  engine.end();
  assert.deepEqual([isOn(), note(), speech.problem()], [false, '', null]);

  // it took the word, fell silent and told nothing: what it said at once is not enough
  press();
  engine.speaking = false;
  clock.pass(2500);
  assert.match(note(), /die Stimme hat nicht angefangen/);

  // the beginning alone is enough, whatever the engine says of itself
  engine.isDeaf = true;
  press();
  engine.said.at(-1).onstart();
  engine.said.at(-1).onend();
  assert.deepEqual([isOn(), note(), speech.problem()], [false, '', null]);
});

test('the browser\'s own error is shown by its name; a word that was only stopped is no fault', () => {
  const engine = engineOf([voice('de-DE')]);
  const { press, isOn, note, speech } = rowOf(engine);

  for (const error of ['interrupted', 'canceled']) {
    press();
    engine.said.at(-1).onerror({ error });
    assert.deepEqual([isOn(), note(), speech.problem()], [false, '', null], error);
    engine.cancel();
  }

  press();
  engine.said.at(-1).onerror({ error: 'synthesis-failed' });
  assert.deepEqual([isOn(), note()], [false, 'Kein Ton: der Browser meldet „synthesis-failed“.']);
  press();
  engine.said.at(-1).onerror();
  assert.match(note(), /die Stimme hat nicht angefangen/, 'an error without a name');

  // the voice is gone, and the button still stands there
  engine.voices = [];
  speech.look();
  press();
  assert.deepEqual([isOn(), note()], [false, 'Kein Ton: der Browser meldet „voice-unavailable“.']);
});

test('a browser that loses its events: the button goes out when the engine falls quiet, and not between two sounds', () => {
  const engine = engineOf([voice('de-DE')]);
  const { clock, press, isOn, note } = rowOf(engine);

  press();
  clock.pass(900);
  engine.speaking = false;
  clock.pass(300);
  engine.speaking = true;
  clock.pass(300);
  engine.speaking = false;
  clock.pass(300);
  assert.equal(isOn(), true);
  clock.pass(300);
  assert.deepEqual([isOn(), note()], [false, '']);
  assert.deepEqual(engine.log, ['speak der Flurb'], 'the rest of the sound is not cut off');

  // it says for ever that it speaks, and no event comes: it hangs
  press();
  clock.pass(14000);
  assert.equal(isOn(), true);
  clock.pass(2000);
  assert.match(note(), /die Stimme hat nicht angefangen/);

  // a long one that has begun is left alone
  press();
  engine.said.at(-1).onstart();
  clock.pass(60000);
  assert.equal(isOn(), true);
});

/** the page's looks for a voice, 50 times as fast */
const inHaste = async act => {
  const real = globalThis.setTimeout;

  globalThis.setTimeout = (then, ms) => real(then, ms / 50);

  try {
    await act();
    await new Promise(resolve => real(resolve, 120));
  } finally {
    globalThis.setTimeout = real;
  }
};

test('the page: without a voice one line says why; when the voices come, every word and the right form get their ▶', async () => {
  const engine = engineOf([]);
  const speakers = () => all(main).filter(node => node.className?.split(' ').includes('speak'));

  globalThis.window.speechSynthesis = engine;
  items.set('lehre:demo', '1');
  globalThis.location.hash = '#/woerter';
  await inHaste(() => import('../js/app.js?speech'));
  assert.equal(speakers().length, 0);
  assert.match(textOf(main), /Kein Ton: der Browser nennt keine Stimme\. Mehr/);
  engine.voices = [voice('en-GB')];
  engine.voiceschanged();
  assert.match(textOf(main), /Kein Ton: dieses Gerät hat keine deutsche Stimme\./);
  engine.voices = [voice('de-DE', false)];
  engine.voiceschanged();
  assert.equal(speakers().length, 0);
  assert.match(textOf(main), /Kein Ton: dieser Browser hat nur eine deutsche Stimme aus dem Internet\./);

  await go('#/quiz/tag');
  assert.match(textOf(main), /Kein Ton: dieser Browser/, 'before the quiz too');
  await go('#/einstellungen');
  assert.match(textOf(main), /Ton.*einen fremden Server.*kein ▶/);
  assert.equal(speakers().length, 0);

  // a German voice loaded in the device's settings, and back to the page
  engine.voices = [voice('de-DE')];
  handlers.visibilitychange();
  assert.match(textOf(main), /Die deutsche Stimme „Stimme de-DE“ spricht auf diesem Gerät.*„Das ist eine Probe\.“.*schalte „Stumm“ aus/);
  speakers()[0].listeners.click();
  assert.equal(engine.said.at(-1).text, 'Das ist eine Probe.');
  engine.end();

  await go('#/quiz/tag');
  assert.doesNotMatch(textOf(main), /Kein Ton/);
  await go('#/woerter');
  assert.doesNotMatch(textOf(main), /Kein Ton/);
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
  engine.end();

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

test('one line for each state in which nothing can be said, none while it can or is still looked for', () => {
  const lineOf = state => soundLine({ state: () => state });

  for (const state of ['ready', 'waiting']) {
    assert.equal(lineOf(state), null, state);
  }

  const lines = ['net', 'unsure', 'none', 'empty', 'absent'].map(state => textOf(lineOf(state)));

  assert.equal(new Set(lines).size, 5);
  lines.forEach(line => assert.match(line, /^Kein Ton: .+\. Mehr$/));
  assert.equal(soundLine(undefined), null);
  assert.match(textOf(soundTile(createSpeech(engineOf([])))), /Ich suche eine deutsche Stimme …/);

  const tileOf = state => textOf(soundTile({ state: () => state, canSpeak: () => false, voiceName: () => '', problem: () => null }));

  for (const state of ['net', 'unsure', 'none', 'empty', 'absent']) {
    assert.doesNotMatch(tileOf(state), /undefined/, state);
  }

  assert.match(tileOf('unsure'), /sagt aber nicht, ob sie ohne Internet spricht/);
});

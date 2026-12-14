// What the page shows of the sound: the ▶ beside a word, the line that says why there is none, and the
// tile of the settings. The voice itself is lib/speech.js.

import { spokenOf } from '../lib/speech.js';
import { h } from './ui.js';

/** one short line for each state of the voice in which nothing can be said */
const WHY = {
  net: 'dieser Browser hat nur eine deutsche Stimme aus dem Internet.',
  unsure: 'der Browser sagt nicht, ob seine deutsche Stimme ohne Internet spricht.',
  none: 'dieses Gerät hat keine deutsche Stimme.',
  empty: 'der Browser nennt keine Stimme.',
  absent: 'dieser Browser kann nicht vorlesen.',
};

/** the same for the settings: what it means and what he can do */
const MORE = {
  waiting: 'Ich suche eine deutsche Stimme …',
  net: 'Dieser Browser hat nur eine deutsche Stimme aus dem Internet. Deine Wörter gingen damit an einen fremden Server, darum bleibt sie aus, und bei den Wörtern steht kein ▶.',
  unsure: 'Der Browser hat eine deutsche Stimme, sagt aber nicht, ob sie ohne Internet spricht. Vielleicht gingen deine Wörter damit an einen fremden Server, darum bleibt sie aus, und bei den Wörtern steht kein ▶.',
  none: 'Dieses Gerät hat keine deutsche Stimme, darum steht bei den Wörtern kein ▶. Du kannst eine laden: in den Einstellungen des Geräts, bei der Sprachausgabe.',
  empty: 'Der Browser nennt gerade keine Stimme. Lade die Seite neu.',
  absent: 'Dieser Browser kann nicht vorlesen. Nimm einen anderen Browser.',
};

const failureOf = reason =>
  reason === 'silent' ? 'Kein Ton: die Stimme hat nicht angefangen. Versuch es noch einmal.' : `Kein Ton: der Browser meldet „${reason}“.`;

/** The ▶ beside a word, or null on a device with no German voice: a dead button is worse than none. */
export const speakButton = (speech, word) => {
  if (!speech?.canSpeak()) {
    return null;
  }

  const text = spokenOf(word);
  /** under the word, only after a press that nobody heard */
  const note = h('p', { class: 'speak__note small', role: 'status' });
  const onState = sign => {
    button.className = `speak${sign === 'on' ? ' speak--on' : ''}`;
    button.setAttribute('aria-pressed', String(sign === 'on'));

    if (sign === 'failed') {
      note.textContent = failureOf(speech.problem());
      button.after(note);
    } else {
      note.remove();
    }
  };
  const button = h('button', {
    type: 'button',
    'aria-label': `Anhören: ${text}`,
    // the field keeps the focus, and with it the phone's keyboard
    onmousedown: event => event.preventDefault(),
    onclick: () => speech.toggle(text, onState),
  }, h('span', { class: 'speak__sign', 'aria-hidden': 'true' }));

  onState('off');

  return button;
};

/** Why no word has a ▶, in one line; null while there is a voice or it is still looked for. */
export const soundLine = speech => {
  const why = WHY[speech?.state()];

  return why ? h('p', { class: 'muted small' }, `Kein Ton: ${why} `, h('a', { href: '#/einstellungen' }, 'Mehr')) : null;
};

/** «Ton» in the settings: the voice, a word to try it, and what to look at when nothing is heard. */
export const soundTile = speech => {
  const name = speech.voiceName();
  const problem = speech.problem();

  return h(
    'section',
    { class: 'tile', 'aria-label': 'Ton' },
    h('h2', { class: 'tile__title' }, 'Ton'),
    speech.canSpeak()
      ? [
          h('p', { class: 'muted' }, `Die deutsche Stimme${name ? ` „${name}“` : ''} spricht auf diesem Gerät, ohne Internet.`),
          h('div', { class: 'row' }, speakButton(speech, { de: 'Das ist eine Probe.', group: 'phrase' }), h('span', {}, '„Das ist eine Probe.“')),
          h('p', { class: 'muted small' }, 'Der Knopf ist gelb, und du hörst nichts? Mach das Gerät lauter. Auf dem iPhone: schalte „Stumm“ aus.'),
        ]
      : h('p', { class: 'muted', role: 'status' }, MORE[speech.state()]),
    problem ? h('p', { class: 'small' }, `Beim letzten Wort: ${failureOf(problem)}`) : null,
  );
};

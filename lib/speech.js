// A word said aloud by a German voice of the device itself. A voice that works over the network (Chrome
// offers one) is left out: it would send his words to a stranger's server. No such voice = no button,
// and the page says why (`state`, shown by js/sound.js).

const isGerman = voice => /^de([-_]|$)/i.test(voice.lang);

/** The voice to speak with, or null: one of the device, the German of Germany before the others. */
export const germanVoice = voices => {
  const own = voices.filter(voice => isGerman(voice) && voice.localService);

  return own.find(voice => /^de[-_]de$/i.test(voice.lang)) ?? own[0] ?? null;
};

/** What is said of an entry: a noun with its article and without the plural's ending, no brackets, no dots. */
export const spokenOf = ({ de, group }) =>
  (group === 'noun' ? de.split(',')[0] : de)
    .replace(/\([^()]*\)/g, ' ')
    .replace(/…|\.{3}/g, ' ')
    .replace(/ [/=] /g, ', ')
    .replace(/\s+/g, ' ')
    .trim();

/** when the voices are looked for again after the start, in ms from the look before: some browsers list them late and tell nobody */
const LOOKS_MS = [250, 500, 1000, 1500];
/** a word is being said: how often the page looks whether it still is */
const WATCH_MS = 300;
/** nothing heard of the voice for so many looks (2.4 s): it did not start */
const LOOKS_TO_START = 8;
/** the engine says it speaks, and no event ever came (15 s, longer than any word): it hangs */
const LOOKS_AT_MOST = 50;
/** the time a browser needs after `cancel`: WebKit loses the events of a word given to it at once */
const AFTER_CANCEL_MS = 80;
/** a word stopped by somebody, not a fault of the voice */
const STOPPED = ['canceled', 'interrupted'];

/**
 * @param {SpeechSynthesis | undefined} engine window.speechSynthesis; some browsers have none
 * @param {() => void} onChange `state` is another one now: the buttons may appear, or the line that says why there are none
 * @param {(act: () => void, ms: number) => void} later setTimeout; a test gives its own
 */
export const createSpeech = (engine, onChange = () => {}, later = (act, ms) => setTimeout(act, ms)) => {
  const isAble = Boolean(engine?.getVoices && engine.speak);
  let voices = [];
  let voice = null;
  let looksLeft = isAble ? LOOKS_MS.length : 0;
  /**
   * The word under way: { onState, saying, isTaken, isHeard, isStarted }. It holds the utterance, or a browser may
   * throw it away unsaid. isTaken: the engine said at once that it speaks · isHeard: it still did at a later look, or
   * the word began · isStarted: the browser told of the beginning.
   */
  let now = null;
  /** why the last word was not heard: null, «silent» (the voice did not start) or the browser's own word */
  let problem = null;

  const state = () => {
    if (!isAble) {
      return 'absent';
    }

    if (voice) {
      return 'ready';
    }

    if (looksLeft > 0) {
      return 'waiting';
    }

    const german = voices.filter(isGerman);

    if (german.length) {
      // where a voice works is known only when the browser says it
      return german.some(one => one.localService === false) ? 'net' : 'unsure';
    }

    return voices.length ? 'none' : 'empty';
  };

  /** Reads the list again, and tells the page when that changes what it shows. */
  const look = (isCounted = false) => {
    const before = state();

    voices = isAble ? [...engine.getVoices()] : [];
    voice = germanVoice(voices);
    looksLeft -= isCounted ? 1 : 0;

    if (state() !== before) {
      onChange();
    }
  };

  const lookAgain = () => {
    if (looksLeft > 0 && !voice) {
      later(() => {
        look(true);
        lookAgain();
      }, LOOKS_MS.at(-looksLeft));
    }
  };

  if (isAble) {
    voices = [...engine.getVoices()];
    voice = germanVoice(voices);
    engine.addEventListener?.('voiceschanged', () => look());
    lookAgain();
  }

  /** The word is over, whoever says so; the engine is stopped only when it may still be speaking. */
  const finish = (mine, sign, isStopped) => {
    if (now !== mine) {
      return;
    }

    now = null;

    if (sign === 'off' && mine.isHeard) {
      problem = null;
    }

    if (isStopped) {
      engine.cancel();
    }

    mine.onState(sign);
  };
  const fail = (mine, reason) => {
    if (now === mine) {
      problem = reason;
      finish(mine, 'failed', true);
    }
  };

  /**
   * The events alone do not tell: one browser loses them, another takes the word and says nothing. So
   * the engine is asked too. Quiet twice after it spoke = over; never heard = it did not start.
   */
  const watch = (mine, looks = 1, quiet = 0) =>
    later(() => {
      if (now !== mine) {
        return;
      }

      const isSpeaking = Boolean(engine.speaking) && !engine.paused;

      mine.isHeard ||= isSpeaking;

      if (mine.isHeard && !isSpeaking && quiet > 0) {
        finish(mine, 'off', false);
      } else if ((!mine.isHeard && looks >= LOOKS_TO_START) || (!mine.isStarted && looks >= LOOKS_AT_MOST)) {
        fail(mine, 'silent');
      } else {
        watch(mine, looks + 1, isSpeaking ? 0 : quiet + 1);
      }
    }, WATCH_MS);

  return {
    /** ready · waiting (still looking) · net (German only over the network) · unsure (German, and the browser does not say where
     *  it works) · none (no German) · empty (no voice named) · absent (cannot speak) */
    state,
    problem: () => problem,
    voiceName: () => voice?.name ?? '',
    canSpeak: () => voice !== null,
    look: () => look(),
    /**
     * Says the text; `onState('on')` at once, then 'off' when it is over or another one begins, or
     * 'failed' when nothing was said. Pressed again while it speaks, the same button only stops it.
     */
    toggle: (text, onState) => {
      const before = now;

      if (before) {
        finish(before, 'off', true);
      }

      if (before?.onState === onState) {
        return;
      }

      // the button was made when there was one
      if (!voice) {
        problem = 'voice-unavailable';
        onState('failed');

        return;
      }

      // left behind by another page or a lost word: it would hold this one back for ever
      const isStuck = !before && Boolean(engine.speaking || engine.pending);

      if (isStuck) {
        engine.cancel();
      }

      const saying = new globalThis.SpeechSynthesisUtterance(text);
      const mine = { onState, saying, isTaken: false, isHeard: false, isStarted: false };
      const say = () => {
        if (now !== mine) {
          return;
        }

        // a phone that was put away stops the engine, and nothing starts it again
        if (engine.paused) {
          engine.resume();
        }

        engine.speak(saying);
        mine.isTaken = Boolean(engine.speaking);
        watch(mine);
      };

      now = mine;
      saying.voice = voice;
      saying.lang = voice.lang;
      // said a little slower than speech: it is a word to learn
      saying.rate = 0.9;
      saying.onstart = () => {
        mine.isHeard = true;
        mine.isStarted = true;
      };
      // an end with no beginning, of an engine that never spoke: nobody heard the word
      saying.onend = () =>
        mine.isStarted || mine.isHeard || mine.isTaken ? finish(mine, 'off', false) : fail(mine, 'silent');
      saying.onerror = event => (STOPPED.includes(event?.error) ? finish(mine, 'off', false) : fail(mine, event?.error || 'silent'));
      onState('on');

      // the first word begins inside the tap: an iPhone lets nothing else speak
      if (before || isStuck) {
        later(say, AFTER_CANCEL_MS);
      } else {
        say();
      }
    },
  };
};

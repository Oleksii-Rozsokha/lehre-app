// A word said aloud by a German voice of the device itself. A voice that works over the network (Chrome
// offers one) is left out: it would send his words to a stranger's server. No such voice = no button.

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

/**
 * @param {SpeechSynthesis | undefined} engine window.speechSynthesis; some browsers have none
 * @param {() => void} onChange the voices have come (they are read slowly): the buttons may appear now
 */
export const createSpeech = (engine, onChange = () => {}) => {
  let voice = null;
  /** what ends the sound under way */
  let stop = null;

  const look = () => {
    const had = voice !== null;

    voice = germanVoice(engine?.getVoices?.() ?? []);

    return had !== (voice !== null);
  };

  look();
  engine?.addEventListener?.('voiceschanged', () => {
    if (look()) {
      onChange();
    }
  });

  return {
    canSpeak: () => voice !== null,
    /**
     * Says the text; `onState(true)` at once, `onState(false)` when it is over or another one begins.
     * Pressed again while it speaks, the same button only stops it.
     */
    toggle: (text, onState) => {
      const isMine = stop?.onState === onState;

      stop?.end();

      if (isMine) {
        return;
      }

      const saying = new globalThis.SpeechSynthesisUtterance(text);
      const mine = {
        onState,
        end: () => {
          if (stop === mine) {
            stop = null;
            engine.cancel();
            onState(false);
          }
        },
      };

      stop = mine;
      saying.voice = voice;
      saying.lang = voice.lang;
      // said a little slower than speech: it is a word to learn
      saying.rate = 0.9;
      saying.onend = mine.end;
      saying.onerror = mine.end;
      onState(true);
      engine.speak(saying);
    },
  };
};

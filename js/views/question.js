// One batch on the screen, question after question. The nodes are made once and changed in place:
// a field that is built anew would drop the phone's keyboard after every answer.

import { answerRun, currentItem, gradeOf, isRetyped } from '../../lib/quiz.js';
import { speakButton } from '../sound.js';
import { h } from '../ui.js';

/** a second press this soon after the answer is the same press doubled: it must not skip the right form */
const GUARD_MS = 400;

const hasArticle = item => item.group === 'noun' || (item.group === 'name' && /^(der|die|das) /.test(item.de));
const isNoun = item => item.group === 'noun' || item.group === 'name';

export const VERDICTS = {
  right: { sign: '✓', label: 'genau' },
  slip: { sign: '≈', label: 'mit Kleinigkeit' },
  mistake: { sign: '✗', label: 'Fehler' },
  dontknow: { sign: '?', label: 'weiß nicht' },
  chat: { sign: '…', label: 'prüft der Chat' },
};

const ruleOf = (note, item) =>
  ({
    article: 'Nomen lernen wir mit dem Artikel:',
    umlaut: 'Mit ä / ö / ü / ß:',
    case: isNoun(item) ? 'Nomen schreiben wir groß:' : 'Groß oder klein:',
    near: 'Fast richtig, vergleich die Buchstaben:',
  })[note];

/** Keeps the focus, and with it the phone's keyboard, in the field when a button is pressed. */
const keepFocus = event => event.preventDefault();

/**
 * @param {{ run: object, name: string, grading: object, speech?: object, onAnswer: (run: object) => void, onDone: (run: object) => void,
 *   onLeave: (run: object) => void }} options name: what the quiz is over · onAnswer: after every answer, before anything is shown ·
 *   onDone: he has seen the last one · onLeave: the ×, with what is answered so far
 */
export const questionScreen = ({ run, name, grading, speech, onAnswer, onDone, onLeave }) => {
  let current = run;
  let item = currentItem(run);
  /** ask · done (right or a slip) · retype (the right form is typed again) */
  let phase = 'ask';
  let grade = null;
  let given = '';
  let answeredAt = 0;
  let isFormShown = true;

  const count = h('span', { class: 'quiz-head__count' });
  const steps = h('div', { class: 'steps', 'aria-hidden': 'true' });
  const prompt = h('p', { class: 'quiz__prompt', lang: 'uk' });
  const zone = h('div', { class: 'quiz__zone', 'aria-live': 'polite' });
  const label = h('label', { class: 'field__label', for: 'answer' });
  const input = h('input', {
    class: 'quiz__input',
    id: 'answer',
    type: 'text',
    lang: 'de',
    maxlength: '200',
    autocomplete: 'off',
    autocapitalize: 'off',
    autocorrect: 'off',
    spellcheck: 'false',
    enterkeyhint: 'go',
    oninput: () => typed(),
  });
  const note = h('p', { class: 'quiz__note muted small', role: 'status' });
  const primary = h('button', { type: 'submit', class: 'btn quiz__btn', onmousedown: keepFocus });
  const dontKnow = h(
    'button',
    { type: 'button', class: 'btn btn--ghost quiz__btn', onmousedown: keepFocus, onclick: () => give(true) },
    'Weiß nicht',
  );

  const insert = letter => {
    const start = input.selectionStart ?? input.value.length;
    const end = input.selectionEnd ?? start;
    const before = input.value.slice(0, start);
    // a noun begins with a capital: «die » + ü is the beginning of one
    const put = isNoun(item) && letter !== 'ß' && /(^|\s)$/.test(before) ? letter.toUpperCase() : letter;

    input.value = before + put + input.value.slice(end);
    input.focus();
    input.setSelectionRange(start + 1, start + 1);
    typed();
  };
  const keys = h(
    'div',
    { class: 'letters', role: 'group', 'aria-label': 'Umlaute' },
    ['ä', 'ö', 'ü', 'ß'].map(letter =>
      h('button', { type: 'button', class: 'letters__key', onmousedown: keepFocus, onclick: () => insert(letter) }, letter),
    ),
  );

  const pill = () => {
    const name = grade.isDontKnow ? 'dontknow' : grade.verdict;

    return h('span', { class: `verdict verdict--${name}` }, `${VERDICTS[name].sign} ${VERDICTS[name].label}`);
  };
  const form = () => h('span', { class: 'quiz__form', lang: 'de' }, item.shown);
  /** the ▶ of this word, one through all its screens: made anew it would forget that it speaks */
  let listen = null;
  /** the word had an answer earlier that day, in this quiz or another one */
  const isAgain = () => (run.again ?? []).includes(item.key);
  const again = () =>
    h('p', { class: 'muted small' }, 'Heute schon beantwortet: für die Note zählt nur die erste Antwort des Tages.');

  const drawZone = () => {
    if (phase === 'ask') {
      zone.replaceChildren();

      return;
    }

    if (phase === 'done') {
      zone.replaceChildren(
        h('div', { class: 'row' }, listen, form(), pill()),
        ...grade.notes.map(one =>
          h('p', { class: 'small' }, `${ruleOf(one, item)} `, h('b', { lang: 'de' }, item.want.join(' / '))),
        ),
        ...(isAgain() ? [again()] : grade.verdict === 'slip' ? [h('p', { class: 'muted small' }, 'Die Note wächst heute nicht.')] : []),
      );

      return;
    }

    zone.replaceChildren(
      h(
        'div',
        { class: 'quiz__row' },
        // it stays while he copies: he may hear the form, only not see it
        listen,
        isFormShown
          ? form()
          : h(
              'span',
              { class: 'quiz__hidden' },
              h('span', { class: 'muted small' }, 'versteckt, solange du schreibst'),
              h(
                'button',
                {
                  type: 'button',
                  class: 'chip',
                  onmousedown: keepFocus,
                  onclick: () => {
                    isFormShown = true;
                    draw();
                  },
                },
                'Noch einmal zeigen',
              ),
            ),
      ),
      // beside what he typed, not beside the form: on a phone that saves a row over the keyboard
      h(
        'div',
        { class: 'quiz__row' },
        pill(),
        h('p', { class: 'muted small' }, grade.isDontKnow ? 'Du hast „Weiß nicht“ gewählt.' : `Du hast geschrieben: „${given}“`),
      ),
      ...(grade.verdict === 'chat' ? [h('p', { class: 'muted small' }, 'Ganze Sätze prüft der Chat nach der Stunde.')] : []),
      ...(isAgain() ? [again()] : []),
    );
  };

  /** what the zone shows now; it is drawn anew only when that changes (a screen reader reads it aloud) */
  let drawn = null;

  function draw() {
    const isOpen = phase !== 'retype' || isRetyped(input.value, item, grade);
    const isLast = currentItem(current) === null;
    const sight = `${current.answers.length} ${phase} ${isFormShown}`;

    if (sight !== drawn) {
      drawn = sight;
      drawZone();
    }

    const number = current.answers.length + (phase === 'ask' ? 1 : 0);

    count.textContent = `Frage ${number} von ${current.items.length}`;
    steps.replaceChildren(
      ...current.items.map((_, index) =>
        h('span', { class: `steps__one${index < number - 1 ? ' steps__one--done' : index === number - 1 ? ' steps__one--now' : ''}` }),
      ),
    );
    prompt.textContent = item.prompt;
    label.textContent = {
      ask: hasArticle(item) ? 'Mit Artikel, wenn du ihn weißt' : 'Deine Antwort',
      done: 'Deine Antwort',
      retype: 'Schreib die richtige Form ab',
    }[phase];
    input.className = `quiz__input${phase === 'done' ? ` quiz__input--${grade.verdict}` : phase === 'retype' && isOpen ? ' quiz__input--right' : ''}`;
    primary.textContent = phase === 'ask' ? 'Prüfen' : isLast ? 'Zum Ergebnis' : 'Weiter';
    primary.disabled = !isOpen;
    dontKnow.hidden = phase !== 'ask';
    keys.hidden = phase === 'done';
    note.textContent =
      phase !== 'retype' ? '' : isOpen ? 'Fertig, du kannst weiter.' : `„${primary.textContent}“ öffnet sich, wenn du richtig abgeschrieben hast.`;
  }

  function typed() {
    if (phase === 'done') {
      // the answer stands; the field stays editable only to keep the phone's keyboard open
      input.value = given;

      return;
    }

    if (phase === 'retype') {
      isFormShown = isRetyped(input.value, item, grade) || input.value === '';
    }

    draw();
  }

  function give(isDontKnow) {
    if (phase !== 'ask') {
      return;
    }

    given = input.value;
    current = answerRun(current, given, { dontKnow: isDontKnow });
    onAnswer(current);
    grade = gradeOf(current.answers.at(-1).line, grading);
    listen = speakButton(speech, item);
    answeredAt = Date.now();
    isFormShown = true;
    phase = grade.needsRetype ? 'retype' : 'done';

    if (phase === 'retype') {
      input.value = '';
    }

    draw();
    input.focus();
  }

  const next = () => {
    if (currentItem(current) === null) {
      onDone(current);

      return;
    }

    item = currentItem(current);
    phase = 'ask';
    grade = null;
    given = '';
    input.value = '';
    draw();
    input.focus();
  };

  const press = event => {
    event.preventDefault();

    if (phase === 'ask') {
      if (input.value.trim()) {
        give(false);
      } else {
        note.textContent = 'Schreib eine Antwort oder tipp auf „Weiß nicht“.';
        input.focus();
      }

      return;
    }

    if (Date.now() - answeredAt >= GUARD_MS && (phase === 'done' || isRetyped(input.value, item, grade))) {
      next();
    }
  };

  const root = h(
    'div',
    { class: 'quiz' },
    h(
      'header',
      { class: 'quiz-head' },
      h(
        'div',
        { class: 'quiz-head__line' },
        h('h1', { class: 'quiz-head__title' }, 'Quiz'),
        count,
        h(
          'button',
          { type: 'button', class: 'quiz-head__leave', 'aria-label': 'Quiz beenden', onclick: () => onLeave(current) },
          '×',
        ),
      ),
      h('p', { class: 'quiz-head__name' }, [name, `Batch ${run.batch}`].filter(Boolean).join(' · ')),
      steps,
    ),
    h(
      'form',
      { class: 'tile quiz__card', 'aria-label': 'Frage', onsubmit: press },
      h('div', { class: 'quiz__word' }, h('p', { class: 'field__label' }, 'Schreib es auf Deutsch'), prompt),
      zone,
      h('div', { class: 'field' }, label, input),
      keys,
      h('div', { class: 'quiz__buttons' }, primary, dontKnow),
      note,
    ),
  );

  draw();

  return { root, focus: () => input.focus() };
};

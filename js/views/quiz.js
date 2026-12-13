// «Quiz»: the door (how many words wait), the batch on the screen (question.js), its result.

import { loadDay } from '../../lib/base.js';
import { BATCH_SIZE, countsOf, gradeOf, isFilled, pickBatch, questionsOf, startRun } from '../../lib/quiz.js';
import { errorTile, h } from '../ui.js';
import { VERDICTS, questionScreen } from './question.js';

/** What this screen keeps while he looks at another one: the batch on the screen, the last result. */
export const freshQuizView = () => ({ screen: null, last: null, reading: new Set() });

const title = () => h('h1', { class: 'title' }, 'Quiz');

/** «1 Wort», «15 Wörter» */
const wordsCount = count => `${count} ${count === 1 ? 'Wort' : 'Wörter'}`;
const answersCount = count => `${count} ${count === 1 ? 'Antwort' : 'Antworten'}`;

/**
 * What can be asked now, and the days its order needs: they are read from the newest back until a
 * batch is full. `days` is null while one is on its way (the screen is drawn again when it comes).
 * A day that cannot be read only costs the order: its words count as words of no day.
 */
const prepare = ({ base, source, memo, hidden, rerender }) => {
  const questions = questionsOf(base.words, hidden);
  const days = [];

  // a short queue is asked whole: no order to read for
  for (const name of questions.length > BATCH_SIZE ? base.days : []) {
    if (isFilled(questions, days)) {
      break;
    }

    const keys = memo.days.get(name);

    if (keys === undefined) {
      if (!memo.quiz.reading.has(name)) {
        memo.quiz.reading.add(name);
        loadDay(source, name)
          .catch(error => error)
          .then(read => {
            memo.quiz.reading.delete(name);
            memo.days.set(name, read);
            rerender();
          });
      }

      return { questions, days: null };
    }

    days.push(keys instanceof Error ? [] : keys);
  }

  return { questions, days };
};

const openScreen = (context, run) => {
  const { actions, answers, base, memo, rerender } = context;
  const view = memo.quiz;
  const close = last => {
    view.screen = null;
    view.last = last.answers.length ? last : null;
    rerender();
    window.scrollTo(0, 0);
  };

  view.screen = questionScreen({
    run,
    grading: base.grading,
    // kept in the browser before the verdict is shown; the last answer closes the batch at once
    onAnswer: next => {
      if (next.answers.length < next.items.length) {
        answers.saveRun(next);
      } else {
        answers.finishRun(next);
        actions.send();
      }
    },
    onDone: close,
    onLeave: left => {
      if (left.answers.length < left.items.length) {
        answers.finishRun(left);
        actions.send();
      }

      close(left);
    },
  });
};

const startButton = (context, { questions, days }, label, more = {}) =>
  h(
    'button',
    {
      type: 'button',
      class: 'btn btn--accent',
      disabled: days === null,
      onclick: () => {
        const run = startRun({ items: pickBatch(questions, days), to: context.to, ...more });

        context.answers.saveRun(run);
        context.memo.quiz.last = null;
        openScreen(context, run);
        context.rerender();
        window.scrollTo(0, 0);
        context.memo.quiz.screen.focus();
      },
    },
    days === null ? 'Lade …' : label,
  );

/** Where his answers are: on their way, waiting (and why), or with GitHub (`isOver`: after a quiz). */
const sendingState = ({ app, actions, answers, to }, isOver = false) => {
  const count = answers.waiting(to).reduce((sum, file) => sum + file.keys.length, 0);

  if (app.settings.demo) {
    return h('p', { class: 'muted small' }, 'Im Beispiel wird nichts gespeichert.');
  }

  if (!count) {
    return isOver
      ? h('p', { class: 'small', role: 'status' }, 'Gesendet. Die Noten stehen hier, wenn der Chat die Antworten eingelesen hat.')
      : null;
  }

  if (app.sending) {
    return h('p', { class: 'small', role: 'status' }, `Sende ${answersCount(count)} …`);
  }

  return [
    h(
      'p',
      { class: 'banner', role: 'status' },
      `${answersCount(count)} noch nicht gesendet. ` +
        (answers.isKept()
          ? 'Sie warten in diesem Browser.'
          : 'Dieser Browser speichert nichts: lass die Seite offen, bis sie gesendet sind.'),
      app.sendError ? null : h('button', { type: 'button', class: 'btn', onclick: actions.send }, 'Jetzt senden'),
    ),
    app.sendError ? errorTile(app.sendError, { onRetry: actions.send }) : null,
  ];
};

const door = context => {
  const ready = prepare(context);
  const count = ready.questions.length;

  return [
    title(),
    h(
      'section',
      { class: 'tile tile--hero', 'aria-label': 'Wörter ohne Note' },
      h(
        'div',
        { class: 'state__head' },
        h('span', { class: 'state__number' }, String(count)),
        h('span', {}, count === 1 ? 'Wort ohne Note' : 'Wörter ohne Note'),
      ),
      count
        ? [
            h('p', {}, `Ein Quiz hat ${wordsCount(Math.min(count, BATCH_SIZE))}, die neuesten zuerst. Du liest Ukrainisch und schreibst Deutsch.`),
            h('div', { class: 'row' }, startButton(context, ready, 'Quiz starten')),
          ]
        : h('p', {}, 'Alle Wörter sind geprüft. Neue kommen mit der nächsten Stunde.'),
    ),
    sendingState(context),
  ];
};

const resultRow = ({ line }, item, grading) => {
  const grade = gradeOf(line, grading);
  const name = grade.isDontKnow ? 'dontknow' : grade.verdict;

  return h(
    'li',
    { class: 'result' },
    h('span', { class: `sign sign--${name}`, role: 'img', 'aria-label': VERDICTS[name].label }, VERDICTS[name].sign),
    h(
      'span',
      { class: 'result__body' },
      h('span', { class: 'result__uk', lang: 'uk' }, item.prompt),
      h(
        'span',
        { class: 'muted small', lang: 'de' },
        name === 'right' ? item.shown : name === 'dontknow' ? `richtig: ${item.shown}` : `${line.typed} → ${item.shown}`,
      ),
    ),
  );
};

const result = context => {
  const { base, memo } = context;
  const run = memo.quiz.last;
  const sum = countsOf(run, base.grading);
  const ready = prepare(context);

  return [
    h(
      'section',
      { class: 'tile tile--hero' },
      h('h1', { class: 'title' }, `Quiz ${run.batch} ist fertig`),
      h(
        'div',
        { class: 'state__head' },
        h('span', { class: 'state__number state__number--accent' }, String(sum.right)),
        h('span', {}, `von ${sum.total} genau`),
      ),
      h(
        'ul',
        { class: 'tally' },
        Object.entries(VERDICTS)
          // a whole sentence for the chat is rare: its counter stands only when there is one
          .filter(([name]) => name !== 'chat' || sum.chat > 0)
          .map(([name, { sign, label }]) =>
            h('li', { class: 'tally__one' }, h('span', { class: `sign sign--${name}`, 'aria-hidden': 'true' }, sign), h('b', {}, String(sum[name])), ` ${label}`),
          ),
      ),
      h(
        'div',
        { class: 'row' },
        ready.questions.length ? startButton(context, ready, 'Nächstes Quiz', { sit: run.sit, batch: run.batch + 1 }) : null,
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn--onhero',
            onclick: () => {
              memo.quiz.last = null;
              context.rerender();
              window.scrollTo(0, 0);
            },
          },
          'Beenden',
        ),
      ),
    ),
    sendingState(context, true),
    h(
      'section',
      { class: 'tile', 'aria-label': 'Deine Antworten' },
      h('ol', { class: 'words' }, run.answers.map((answer, index) => resultRow(answer, run.items[index], base.grading))),
    ),
  ];
};

export const quizView = context => {
  const { answers, base, memo, to } = context;
  const view = memo.quiz;

  if (!base.grading) {
    return [
      title(),
      h(
        'section',
        { class: 'tile tile--bad', role: 'alert' },
        h('h2', { class: 'tile__title' }, 'Das Quiz kann nicht bewerten'),
        h('p', {}, 'In der Datenbank fehlen die Regeln für die Bewertung (grading.json), oder sie sind nicht lesbar.'),
        h('pre', { class: 'detail' }, base.gradingProblem),
      ),
    ];
  }

  if (!view.screen) {
    // a batch broken off at an earlier visit goes on where it stopped
    const run = view.last ? null : answers.run(to);

    if (run) {
      openScreen(context, run);
    }
  }

  return view.screen ? [view.screen.root] : view.last ? result(context) : door(context);
};

// «Quiz»: the door (a Lektion, the day's work, the whole database), the word list before it, the batch
// on the screen (question.js), its result.

import { loadDay } from '../../lib/base.js';
import { BATCH_SIZE, askedOf, countsOf, gradeOf, isFilled, leftOf, orderOf, questionsOf, startRun } from '../../lib/quiz.js';
import { dayLabel, ofDay } from '../../lib/words.js';
import { bookRow } from '../picker.js';
import { soundLine } from '../sound.js';
import { errorTile, h, problemTile } from '../ui.js';
import { VERDICTS, questionScreen } from './question.js';

/** What this screen keeps while he looks at another one: the batch on the screen, the last result. */
export const freshQuizView = () => ({ screen: null, last: null, lastAt: null, reading: new Set() });

const title = () => h('h1', { class: 'title' }, 'Quiz');

/** «1 Wort», «15 Wörter» */
const wordsCount = count => `${count} ${count === 1 ? 'Wort' : 'Wörter'}`;
const answersCount = count => `${count} ${count === 1 ? 'Antwort' : 'Antworten'}`;

/** The keys of a day, read once; null while they are on their way, an Error when they cannot be read. */
const keysOfDay = ({ source, memo, rerender }, name) => {
  const keys = memo.days.get(name);

  if (keys === undefined && !memo.quiz.reading.has(name)) {
    memo.quiz.reading.add(name);
    loadDay(source, name)
      .catch(error => error)
      .then(read => {
        memo.quiz.reading.delete(name);
        memo.days.set(name, read);
        rerender();
      });
  }

  return keys ?? null;
};

/**
 * What a quiz is over, by its plan: { kind: «lektion» | «extra», book, n } · { kind: «tag», day } ·
 * { kind: «alle» }. null = the plan names nothing that is there (an old link, a book that is gone).
 * @returns {{ name: string, intro: string, words: object[] | null, failure?: Error } | null} words null = on their way
 */
const scopeOf = (context, plan) => {
  const { base, marks, shelf } = context;

  if (plan?.kind === 'lektion' || plan?.kind === 'extra') {
    const book = shelf.levels.flatMap(one => one.books).find(one => one.id === plan.book);
    const lektion = book?.lektionen.find(one => one.n === plan.n);
    const isExtra = plan.kind === 'extra';

    return lektion
      ? {
          name: `Lektion · ${book.label} L${lektion.n} ${lektion.title}`.trim() + (isExtra ? ' + Extra' : ''),
          intro: isExtra ? 'der Lektion, deine mitgezählt' : 'der Lektion',
          words: isExtra ? [...lektion.words, ...lektion.extra] : lektion.words,
        }
      : null;
  }

  if (plan?.kind === 'tag' && base.days.includes(plan.day)) {
    const keys = keysOfDay(context, plan.day);

    return {
      name: `Arbeit des Tages · ${dayLabel(plan.day)}`,
      intro: 'von diesem Tag',
      words: keys === null ? null : keys instanceof Error ? [] : ofDay(base.words, keys),
      failure: keys instanceof Error ? keys : null,
    };
  }

  return plan?.kind === 'alle'
    ? {
        name: 'Ganze Datenbank',
        intro: 'deiner Datenbank',
        // answered today and not marked yet: not asked twice
        words: base.words.filter(word => !marks.unmarked.has(word.key)),
      }
    : null;
};

/**
 * The questions of a plan, and what their order needs. For the whole database the days are read from the newest back until a batch is full; a day that
 * cannot be read only costs the order. null while something is on its way.
 */
const prepare = (context, plan, scope) => {
  const { base, marks } = context;

  if (!scope?.words) {
    return null;
  }

  const questions = questionsOf(scope.words);
  const days = [];

  for (const name of plan.kind === 'alle' ? base.days : []) {
    if (isFilled(questions, days)) {
      break;
    }

    const keys = keysOfDay(context, name);

    if (keys === null) {
      return null;
    }

    days.push(keys instanceof Error ? [] : keys);
  }

  return {
    questions,
    days,
    answered: marks.unmarked,
    // a word of his own is never held back by this: its mark says how it stands
    asked: new Set(scope.words.filter(word => word.isNew && marks.asked.has(word.key)).map(word => word.key)),
  };
};

const openScreen = (context, run) => {
  const { actions, answers, base, memo, rerender, speech } = context;
  const view = memo.quiz;
  const close = last => {
    view.screen = null;
    view.last = last.answers.length ? last : null;
    view.lastAt = location.hash;
    rerender();
    window.scrollTo(0, 0);
  };

  view.screen = questionScreen({
    run,
    name: scopeOf(context, run.plan)?.name ?? '',
    grading: base.grading,
    speech,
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

/** Starts a batch over `ready`; `before` = the batch just finished, whose sitting goes on. */
const startButton = (context, plan, ready, label, before = null) =>
  h(
    'button',
    {
      type: 'button',
      class: 'btn btn--accent',
      disabled: ready === null,
      onclick: () => {
        const left = before ? leftOf(ready.questions, before) : ready.questions;
        const items = orderOf(left, ready).slice(0, BATCH_SIZE);
        const run = startRun({
          items,
          to: context.to,
          plan,
          again: items.map(item => item.key).filter(key => context.marks.today.has(key)),
          ...(before
            ? { sit: before.sit, batch: before.batch + 1, asked: askedOf(before) }
            : {}),
        });

        context.answers.saveRun(run);
        context.memo.quiz.last = null;
        openScreen(context, run);
        context.rerender();
        window.scrollTo(0, 0);
        context.memo.quiz.screen.focus();
      },
    },
    ready === null ? 'Lade …' : label,
  );

/** Where his answers are: on their way, waiting (and why), or with GitHub (`isOver`: after a quiz). */
const sendingState = ({ app, actions, answers, marks, to }, isOver = false) => {
  const count = answers.waiting(to).reduce((sum, file) => sum + file.keys.length, 0);

  if (app.settings.demo) {
    return h('p', { class: 'muted small' }, 'Im Beispiel wird nichts gespeichert.');
  }

  if (!count) {
    return isOver
      ? h(
          'p',
          { class: 'small', role: 'status' },
          marks.isLive ? 'Gesendet.' : 'Gesendet. Die Noten stehen hier, wenn der Chat die Antworten eingelesen hat.',
        )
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

const linkOf = plan =>
  `#/quiz/${{ lektion: `lektion/${plan.book}/${plan.n}`, extra: `extra/${plan.book}/${plan.n}`, tag: 'tag', alle: 'alle' }[plan.kind]}`;

/** The plan a link names: #/quiz/lektion/a1-1/7 · #/quiz/extra/a1-1/7 · #/quiz/tag · #/quiz/alle */
const planOf = ([, kind, book, n], base) =>
  ({
    lektion: { kind, book, n: Number(n) },
    extra: { kind, book, n: Number(n) },
    tag: { kind, day: base.days[0] },
    alle: { kind },
  })[kind] ?? null;

const lektionRow = (book, lektion, isChosen, marks) => {
  const { n, title: name, words, extra } = lektion;
  const asked = words.filter(word => word.mark !== '' || marks.asked.has(word.key)).length;
  const inside = [
    h('span', { class: 'lektion__n' }, `L${n}`),
    h(
      'span',
      { class: 'lektion__body' },
      h('span', { class: 'lektion__name', lang: 'de' }, name || `Lektion ${n}`),
      h(
        'span',
        { class: 'lektion__count' },
        // two pieces, so that a narrow phone breaks the line between them and not inside one
        h('span', { class: 'lektion__piece' }, wordsCount(words.length) + (asked ? ' ·' : '')),
        asked ? [' ', h('span', { class: 'lektion__piece' }, `${asked === words.length ? 'alle' : asked} gefragt`)] : null,
      ),
    ),
  ];
  const beside = [
    h('span', { class: 'lektion__extra' }, '+ Extra'),
    h('span', { class: 'lektion__count' }, extra.length ? `+${wordsCount(extra.length)}` : 'keine'),
  ];

  return h(
    'li',
    { class: `lektion${isChosen ? ' lektion--on' : ''}${book.hasList ? '' : ' lektion--single'}` },
    words.length
      ? h('a', { class: 'lektion__main', href: linkOf({ kind: 'lektion', book: book.id, n }), 'aria-current': isChosen ? 'true' : null }, inside)
      : h('div', { class: 'lektion__main lektion__main--none' }, inside),
    !book.hasList
      ? null
      : extra.length
        ? h('a', { class: 'lektion__side', href: linkOf({ kind: 'extra', book: book.id, n }) }, beside)
        : h('div', { class: 'lektion__side lektion__side--none' }, beside),
  );
};

/** A tile of the door that opens one quiz: the day's work, the whole database. */
const gateTile = ({ name, text, number, unit, href, isBlue = false }) =>
  h(
    'section',
    { class: `tile gate${isBlue ? ' gate--blue' : ''}`, 'aria-label': name },
    h('div', { class: 'gate__text' }, h('h2', { class: 'gate__name' }, name), h('p', {}, text)),
    h(
      'div',
      { class: 'gate__foot' },
      h('p', { class: 'gate__count' }, h('span', { class: 'gate__number' }, number), h('span', {}, unit)),
      href ? h('a', { class: 'btn gate__open', href }, 'Quiz öffnen') : null,
    ),
  );

const door = context => {
  const { base, choice, marks, memo, rerender, shelf } = context;
  const chosen = choice.of(shelf.levels);
  const today = scopeOf(context, { kind: 'tag', day: base.days[0] });
  // answered already, and only waiting for the mark: no longer «ohne Note» to him
  const fresh = base.words.filter(word => word.mark === '' && !marks.unmarked.has(word.key)).length;

  return [
    h(
      'header',
      {},
      title(),
      h('p', { class: 'muted' }, 'Kein Quiz geöffnet. Wähle, was du wiederholen willst.'),
    ),
    sendingState(context),
    chosen
      ? [
          shelf.card.node,
          bookRow({
            shelf: shelf.levels.find(one => one.level === chosen.level),
            book: chosen.book,
            current: shelf.current,
            isFresh: memo.isLevelFresh,
            onPick: book => {
              choice.pickBook(book);
              rerender();
            },
          }),
        ]
      : null,
    base.booksProblem
      ? problemTile('Die Wörter der Bücher fehlen', 'Die Liste ist da, aber nicht lesbar. Das Quiz fragt nur deine eigenen Wörter.', base.booksProblem)
      : null,
    h(
      'div',
      { class: 'door' },
      chosen
        ? h(
            'section',
            { class: 'tile door__lektionen', 'aria-label': 'Lektionen' },
            h(
              'h2',
              { class: 'door__name' },
              `${chosen.book.title} · ${chosen.book.hasList ? 'alle Wörter der Lektion' : 'deine Wörter der Lektion'}`,
            ),
            h('ul', { class: 'lektionen' }, chosen.book.lektionen.map(one => lektionRow(chosen.book, one, one.n === chosen.n, marks))),
          )
        : null,
      h(
        'div',
        { class: 'door__side' },
        today
          ? gateTile({
              name: 'Arbeit des Tages',
              text: `Die Wörter vom letzten Tag in deiner Datenbank, ${dayLabel(base.days[0])}.`,
              number: today.words ? String(today.words.length) : '…',
              unit: today.words?.length === 1 ? 'Wort' : 'Wörter',
              href: today.words && !today.words.length ? null : linkOf({ kind: 'tag' }),
            })
          : null,
        gateTile({
          name: 'Ganze Datenbank',
          text: 'Alle deine Wörter, die ohne Note zuerst.',
          number: String(base.words.length),
          unit: `${base.words.length === 1 ? 'Wort' : 'Wörter'} · ${fresh} ohne Note`,
          href: base.words.length ? linkOf({ kind: 'alle' }) : null,
          isBlue: true,
        }),
      ),
    ),
  ];
};

/** The word list before a quiz: what it will ask, in Ukrainian. One tap from here to the first question. */
const wordList = (context, plan) => {
  const scope = scopeOf(context, plan);
  const back = h('a', { class: 'back', href: '#/quiz' }, h('span', { 'aria-hidden': 'true' }, '‹'), 'Zurück zur Auswahl');

  if (!scope) {
    return [back, h('section', { class: 'tile' }, h('p', { class: 'muted' }, 'Dieses Quiz gibt es nicht mehr.'))];
  }

  if (scope.failure) {
    return [back, errorTile(scope.failure, { onRetry: () => (context.memo.days.delete(plan.day), context.rerender()) })];
  }

  const ready = prepare(context, plan, scope);
  /** what the quiz shows: the Ukrainian without the notes for the teacher */
  const prompts = new Map(ready?.questions.map(item => [item.key, item.prompt]));
  const count = ready?.questions.length ?? 0;
  const order = plan.kind === 'alle' ? 'zuerst die ohne Note' : 'die schwachen zuerst';

  return [
    back,
    h(
      'section',
      { class: 'tile tile--hero start' },
      h(
        'div',
        { class: 'start__text' },
        h('span', { class: 'onhero' }, `Quiz · ${scope.name}`),
        h('h1', { class: 'start__title' }, 'Wörter des Quiz'),
        ready
          ? h(
              'p',
              { class: 'onhero' },
              count
                ? `Das Quiz fragt ${count === 1 ? 'das eine Wort' : `alle ${count} Wörter`} ${scope.intro}${count > BATCH_SIZE ? `, ${BATCH_SIZE} auf einmal` : ''}, ${order}. Du schreibst jedes Wort auf Deutsch.`
                : 'Hier ist gerade kein Wort, das das Quiz fragen kann.',
            )
          : null,
      ),
      !ready || count ? startButton(context, plan, ready, 'Quiz starten') : null,
    ),
    // said once before the questions, not under each of them
    count ? soundLine(context.speech) : null,
    scope.words
      ? h(
          'section',
          { class: 'tile', 'aria-label': 'Wörter' },
          h(
            'ol',
            { class: 'asked drag-y', tabindex: '0' },
            scope.words.map((word, index) =>
              h(
                'li',
                { class: 'asked__one' },
                h('span', { class: 'asked__n' }, String(index + 1)),
                h('span', { class: 'asked__uk', lang: 'uk' }, prompts.get(word.key) ?? word.uk),
                word.isNew && !word.mark ? h('span', { class: 'mark mark--unmet' }, 'neu') : null,
              ),
            ),
          ),
        )
      : null,
  ];
};

/**
 * «neu → ✓», «✓✓ · ohne Änderung»: where a mark moves with the answer (lib/mark-source.js). In the older
 * form of the base a word with no entry in his database has nowhere to show its mark, and the page says so.
 */
const changeOf = ({ line }, item, { again = [] }, { base, marks }) => {
  if (!marks.isLive) {
    return base.words.some(word => word.key === item.key) ? null : 'Note folgt';
  }

  if (marks.waiting.has(item.key)) {
    return 'wartet auf den PC';
  }

  // the chat has not judged the sentence yet; after an earlier answer of the day there is nothing to judge
  if (gradeOf(line, base.grading).verdict === 'chat' && !again.includes(item.key)) {
    return 'Note folgt';
  }

  const now = marks.of(item);

  return now === item.mark ? `${now || 'neu'} · ohne Änderung` : `${item.mark || 'neu'} → ${now}`;
};

const resultRow = ({ line }, item, grading, change) => {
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
    change ? h('span', { class: 'result__change' }, change) : null,
  );
};

/** Back to the choice: the link of a word list must not stay in the address. */
const toDoor = context => {
  if (context.route[1]) {
    location.hash = '#/quiz';
  } else {
    context.rerender();
    window.scrollTo(0, 0);
  }
};

const result = context => {
  const { base, memo } = context;
  const run = memo.quiz.last;
  const sum = countsOf(run, base.grading);
  const plan = run.plan ?? { kind: 'alle' };
  const scope = scopeOf(context, plan);
  const ready = prepare(context, plan, scope);
  const left = ready ? leftOf(ready.questions, run).length : 0;

  return [
    h(
      'section',
      { class: 'tile tile--hero' },
      h(
        'div',
        { class: 'score' },
        h(
          'div',
          { class: 'score__text' },
          h('p', { class: 'onhero' }, ['Quiz', scope?.name, left ? `noch ${wordsCount(left)}` : null].filter(Boolean).join(' · ')),
          h('h1', { class: 'start__title' }, `Batch ${run.batch} ist fertig`),
        ),
        h('p', { class: 'score__sum' }, h('span', { class: 'score__number' }, String(sum.right)), ` von ${sum.total} genau`),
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
        { class: 'ended' },
        left ? startButton(context, plan, ready, 'Nächster Batch', run) : null,
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn--onhero',
            onclick: () => {
              memo.quiz.last = null;
              toDoor(context);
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
      h('ol', { class: 'words drag-y', tabindex: '0' }, run.answers.map((answer, index) => resultRow(answer, run.items[index], base.grading, changeOf(answer, run.items[index], run, context)))),
    ),
  ];
};

export const quizView = context => {
  const { answers, base, memo, to } = context;
  const view = memo.quiz;

  if (!base.grading) {
    return [
      title(),
      problemTile(
        'Das Quiz kann nicht bewerten',
        'In der Datenbank fehlen die Regeln für die Bewertung, oder sie sind nicht lesbar.',
        base.gradingProblem,
      ),
    ];
  }

  // another link of the quiz leads to that quiz, not to the last one's result
  if (view.lastAt !== location.hash) {
    view.last = null;
  }

  if (!view.screen) {
    // a batch broken off at an earlier visit goes on where it stopped
    const run = view.last ? null : answers.run(to);

    if (run) {
      openScreen(context, run);
    }
  }

  if (view.screen) {
    return [view.screen.root];
  }

  if (view.last) {
    return result(context);
  }

  const plan = planOf(context.route, base);

  return plan ? wordList(context, plan) : door(context);
};

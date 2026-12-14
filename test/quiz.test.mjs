// The quiz's rules (lib/quiz.js) and what the browser keeps of the answers (lib/answers.js).
// Every word here is invented.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { createAnswers, memoryStorage, sendWaiting } from '../lib/answers.js';
import { loadAnswered, loadTaken } from '../lib/base.js';
import { GitHubError } from '../lib/github.js';
import { validateEvent } from '../lib/grading.js';
import {
  answerRun,
  askedOf,
  countsOf,
  currentItem,
  filesOf,
  gradeOf,
  isFilled,
  isRetyped,
  leftOf,
  orderOf,
  questionsOf,
  startRun,
} from '../lib/quiz.js';

const grading = JSON.parse(fs.readFileSync(new URL('../demo/grading.json', import.meta.url), 'utf8'));
const entry = (key, rest = {}) => ({ key, de: key, uk: `про ${key}`, note: '', mark: '', group: 'verb', section: '', ...rest });
const names = (from, to) => Array.from({ length: to - from + 1 }, (_, index) => `wort${from + index}`);
const keysOf = items => items.map(item => item.key);
const SIT = '1b4e28ba-2fa1-4d1b-883f-0016d3cca427';

// --- which words --------------------------------------------------------------------------

test('the quiz asks every word once, the learned ones too, and none whose answer could not be written down', () => {
  const words = [
    entry('a'),
    entry('b', { mark: '✓' }),
    entry('c', { mark: '✗' }),
    entry('d'),
    entry('e', { uk: ' ' }),
    entry('f'.repeat(101)),
    entry('g', { mark: '✓✓✓' }),
    entry('a'),
  ];

  assert.deepEqual(keysOf(questionsOf(words)), ['a', 'b', 'c', 'd', 'g']);
});

test('the order: the newest day first, by chance inside a day, no day after them, «to learn» last', () => {
  const questions = questionsOf([
    entry('lern', { note: 'вивчити' }),
    ...['ohne1', 'ohne2', 'alt1', 'alt2', 'neu1', 'neu2', 'neu3'].map(key => entry(key)),
  ]);
  const days = [['neu1', 'neu2', 'neu3', 'lern'], ['alt1', 'alt2', 'neu1']];
  const draws = [0.9, 0.1, 0.5, 0.2, 0.8, 0.7, 0.3, 0.6];
  const order = seed => {
    let at = seed;

    return keysOf(orderOf(questions, { days, random: () => draws[at++ % draws.length] }));
  };

  assert.deepEqual(order(0), ['neu2', 'neu3', 'neu1', 'alt1', 'alt2', 'ohne1', 'ohne2', 'lern']);
  assert.deepEqual(order(0).toSorted(), order(3).toSorted());
  assert.notDeepEqual(order(0), order(3), 'another draw, another order');
});

test('the order: after the words with no mark the others, the weakest first; what is answered already, last', () => {
  const questions = questionsOf([
    entry('drei', { mark: '✓✓✓' }),
    entry('zwei', { mark: '✓✓' }),
    entry('eins', { mark: '✓' }),
    entry('fehler', { mark: '✗' }),
    entry('fehler-lern', { mark: '✗', note: 'вивчити' }),
    entry('lern', { note: 'вивчити' }),
    entry('heute'),
    entry('ohne'),
  ]);

  assert.deepEqual(
    keysOf(orderOf(questions, { answered: new Set(['heute']), days: [['drei', 'ohne']], random: () => 0 })),
    ['ohne', 'lern', 'fehler', 'fehler-lern', 'eins', 'zwei', 'drei', 'heute'],
  );
});

test('the order: a word that had an answer and has no mark yet stands with the missed ones, not first', () => {
  const questions = questionsOf([entry('gefragt'), entry('eins', { mark: '✓' }), entry('fehler', { mark: '✗' }), entry('ohne')]);
  const order = more => keysOf(orderOf(questions, { random: () => 0, ...more }));

  assert.deepEqual(order({}), ['gefragt', 'ohne', 'fehler', 'eins']);
  assert.deepEqual(order({ asked: new Set(['gefragt']) }), ['ohne', 'gefragt', 'fehler', 'eins']);
});

test('the next batch of a quiz asks what its earlier ones have not', () => {
  const questions = questionsOf(names(1, 40).map(key => entry(key)));
  const answer = (run, count) => (count ? answer(answerRun(run, 'x'), count - 1) : run);
  const first = answer(startRun({ items: questions.slice(0, 15), to: 'a/b' }), 15);
  const second = answer(startRun({ items: questions.slice(15, 30), to: 'a/b', asked: askedOf(first), batch: 2 }), 2);

  assert.deepEqual(keysOf(leftOf(questions, first)), names(16, 40));
  assert.deepEqual(keysOf(leftOf(questions, second)), names(18, 40), 'broken off after two: the other 13 are still to come');
  // a batch begun by an older version of the page knows no earlier ones
  assert.equal(leftOf(questions, { ...first, asked: undefined }).length, 25);
});

test('older days are read only while a batch is not full, and only for words with no mark', () => {
  const questions = questionsOf(names(1, 40).map(key => entry(key)));

  assert.equal(isFilled(questions, []), false);
  assert.equal(isFilled([...questions.slice(0, 15), ...questionsOf(names(50, 90).map(key => entry(key, { mark: '✓' })))], []), true, 'all of them are asked: no order to read for');
  assert.equal(isFilled(questions, [names(1, 14)]), false);
  assert.equal(isFilled(questions, [names(1, 14), names(15, 15)]), true);
  assert.equal(isFilled(questions, [names(1, 14), names(1, 14)]), false, 'a word counts once');
  assert.equal(isFilled(questionsOf([...names(1, 15).map(key => entry(key)), entry('lern', { note: 'вивчити' })]), [[...names(1, 14), 'lern']]), false);
});

// --- an answer ----------------------------------------------------------------------------

const runOf = (words, more) => startRun({ items: orderOf(questionsOf(words), { random: () => 0 }).slice(0, 15), to: 'a/b', sit: SIT, ...more });

test('an answer becomes a line the PC\'s reader takes; the run goes on to the next word', () => {
  const first = runOf([entry('der Flurb', { group: 'noun' }), entry('plimmen')]);
  const second = answerRun(first, 'Flurb', { now: new Date(2031, 2, 9, 8, 5, 9) });
  const { day, line } = second.answers[0];

  assert.equal(currentItem(first).key, 'der Flurb');
  assert.equal(first.answers.length, 0, 'the run before the answer is not changed');
  assert.equal(day, '2031-03-09');
  assert.deepEqual(validateEvent(line), { ok: true, value: line });
  assert.deepEqual(
    { ...line, id: 'x' },
    {
      v: 4, id: 'x', t: '08:05:09', lesson: 'vocabulary', ex: 'quiz-database', type: 'quiz', ev: 'quiz', sit: SIT,
      batch: 1, key: 'der Flurb', q: 'про der Flurb', typed: 'Flurb', want: ['der Flurb'], cls: 'match', notes: ['article'],
    },
  );
  assert.equal(currentItem(second).key, 'plimmen');

  const third = answerRun(second, '', { dontKnow: true });

  assert.equal(third.answers[1].line.cls, 'dontknow');
  assert.notEqual(third.answers[0].line.id, third.answers[1].line.id);
  assert.equal(currentItem(third), null);
});

test('a word with two accepted forms: each is right in full, whichever article stands first', () => {
  const said = (words, typed) => {
    const run = answerRun(runOf(words), typed);

    return { ...run.answers[0].line, item: run.items[0] };
  };
  const twoArticles = [entry('das Plon / der Plon', { group: 'noun' })];
  const pair = [entry('die Flurbliche / der Flurbliche', { group: 'noun' })];
  const facts = line => [line.cls, line.notes ?? []];

  for (const [words, forms] of [[twoArticles, ['das Plon', 'der Plon']], [pair, ['die Flurbliche', 'der Flurbliche']]]) {
    for (const form of forms) {
      const line = said(words, form);

      assert.deepEqual(facts(line), ['match', []], form);
      assert.deepEqual(line.want, forms, 'the line still names every accepted form');
      assert.equal(validateEvent({ v: line.v, ...line, item: undefined }).ok, true);
    }
  }

  assert.deepEqual(facts(said(twoArticles, 'die Plon')), ['check', ['near']], 'an article that neither form has');
  assert.deepEqual(facts(said(twoArticles, 'der plon')), ['match', ['case']], 'the form whose article fits, with its own note');
  assert.deepEqual(facts(said(twoArticles, 'Plon')), ['match', ['article']]);
  assert.deepEqual(facts(said(twoArticles, 'ganz anders')), ['check', []]);
  assert.deepEqual(facts(said([entry('krapf schön / plim')], 'plin')), ['check', ['near']], 'near the second form');
  // the form with the fewest notes, not the first that fits
  assert.deepEqual(facts(said([entry('grösselig / größelig', { group: 'adj' })], 'größelig')), ['match', []]);

  const [item] = questionsOf(twoArticles);
  const strict = { exact: ['article', 'case'] };

  assert.deepEqual(['das Plon', 'der Plon', 'die Plon', 'Plon', 'der plon'].map(typed => isRetyped(typed, item, strict)), [true, true, false, false, false]);
});

test('what the screen says: by his switches, not by the class alone', () => {
  const said = (line, switches = {}) => gradeOf({ key: 'der Flurb', ...line }, { ...grading, ...switches });

  assert.deepEqual(said({ cls: 'match' }), { verdict: 'right', isDontKnow: false, notes: [], needsRetype: false, exact: [] });
  assert.deepEqual(said({ cls: 'match', notes: ['umlaut'] }).notes, ['umlaut'], 'right, with a word about the umlaut');
  assert.equal(said({ cls: 'match', notes: ['article'] }).verdict, 'slip');
  assert.equal(said({ cls: 'match', notes: ['article'] }).needsRetype, false);
  assert.deepEqual(said({ cls: 'check', notes: ['near'] }).notes, ['near']);

  const strict = said({ cls: 'match', notes: ['article'] }, { article: 'mistake' });

  assert.equal(strict.verdict, 'mistake');
  assert.equal(strict.needsRetype, true);
  assert.deepEqual(strict.exact, ['article']);
  assert.deepEqual(said({ cls: 'match', notes: ['case'] }, { slip: 'cross', article: 'right' }).exact, ['case']);
  assert.equal(said({ cls: 'dontknow' }).isDontKnow, true);
  assert.equal(said({ cls: 'dontknow' }).needsRetype, true);
  assert.equal(gradeOf({ key: 'Plimmen Sie den Flurb', cls: 'check' }, grading).verdict, 'chat', 'a sentence is not judged here');

  const [item] = questionsOf([entry('der Flurb', { group: 'noun' })]);

  assert.equal(isRetyped('Flurb', item, strict), false, 'the form just refused does not open the way');
  assert.equal(isRetyped('der Flurb', item, strict), true);
});

test('the sum of a batch counts every answer once', () => {
  let run = runOf([entry('plimmen'), entry('brölen'), entry('der Flurb', { group: 'noun' }), entry('Wie plimmt es denn?', { group: 'phrase' }), entry('fnorz')]);

  for (const typed of ['plimmen', 'ganz anders', 'Flurb', 'es plimmt', '']) {
    run = answerRun(run, typed, { dontKnow: typed === '' });
  }

  assert.deepEqual(countsOf(run, grading), { right: 1, slip: 1, mistake: 1, dontknow: 1, chat: 1, total: 5 });
});

// --- the file -----------------------------------------------------------------------------

test('a batch is one file, a line per answer; over midnight it is one in each day\'s folder', () => {
  let run = runOf([entry('eins'), entry('zwei'), entry('drei')], { batch: 2 });

  run = answerRun(run, 'eins', { now: new Date(2031, 2, 9, 23, 59, 58) });

  const [only, ...none] = filesOf(run);

  assert.equal(none.length, 0);
  assert.equal(only.path, `answers/2031-03-09/${SIT}-b2-${run.answers[0].line.id}.jsonl`);
  assert.equal(only.to, 'a/b');
  assert.equal(only.text, `${JSON.stringify(run.answers[0].line)}\n`);

  run = answerRun(run, 'zwei', { now: new Date(2031, 2, 10, 0, 0, 3) });
  run = answerRun(run, 'drei', { now: new Date(2031, 2, 10, 0, 0, 9) });

  const files = filesOf(run);

  // each named by its own last line
  assert.deepEqual(files.map(file => file.path), [
    `answers/2031-03-09/${SIT}-b2-${run.answers[0].line.id}.jsonl`,
    `answers/2031-03-10/${SIT}-b2-${run.answers[2].line.id}.jsonl`,
  ]);
  assert.deepEqual(files.map(file => file.keys), [['eins'], ['zwei', 'drei']]);
  assert.equal(files[1].text.split('\n').length, 3);
  assert.doesNotMatch(files[1].text, /2031/, 'no date inside a file');
  assert.deepEqual(filesOf(runOf([entry('eins')])), [], 'nothing answered, no file');
});

// --- what the browser keeps -----------------------------------------------------------------

const answered = (words, count, more) => {
  let run = runOf(words, more);

  for (let index = 0; index < count; index += 1) {
    run = answerRun(run, 'x', { now: new Date(2031, 2, 9, 10, 0, index) });
  }

  return run;
};

test('a batch under way comes back at the next visit, for its own repository only', () => {
  const storage = memoryStorage();
  const run = answered([entry('eins'), entry('zwei')], 1);

  createAnswers(storage).saveRun(run);

  const later = createAnswers(storage);

  assert.deepEqual(later.run('a/b'), run);
  assert.equal(later.run('a/other'), null);
  assert.equal(later.countAll(), 1);
  later.finishRun(run);
  assert.equal(later.run('a/b'), null);
  assert.deepEqual(later.waiting('a/b'), filesOf(run));
  assert.deepEqual(later.waiting('a/other'), []);
  assert.equal(later.countAll(), 1);
  later.finishRun(run);
  assert.equal(later.waiting('a/b').length, 1, 'the same batch closed twice waits once');
});

test('a batch of another repository is closed, never written over', () => {
  const answers = createAnswers(memoryStorage());
  const other = answered([entry('eins'), entry('zwei')], 1);
  const mine = runOf([entry('drei')], { to: 'c/d', sit: '6fa459ea-ee8a-4ca4-894e-db77e160355e' });

  answers.saveRun(other);
  answers.saveRun(mine);
  assert.deepEqual(answers.run('c/d'), mine);
  assert.deepEqual(answers.waiting('a/b'), filesOf(other));
});

test('one batch answered on in two tabs: no answer of either is lost', () => {
  const storage = memoryStorage();
  const words = ['eins', 'zwei', 'drei', 'vier'].map(key => entry(key));
  const start = answered(words, 1);
  const [one, two] = [createAnswers(storage), createAnswers(storage)];
  const on = (run, typed) => answerRun(run, typed, { now: new Date(2031, 2, 9, 11) });
  const idsOf = runs => new Set(runs.flatMap(run => run.answers.map(answer => answer.line.id)));
  const waitingIds = () =>
    new Set(one.waiting('a/b').flatMap(file => file.text.trimEnd().split('\n').map(line => JSON.parse(line).id)));

  one.saveRun(start);

  // the first tab stops after two answers; the second, opened meanwhile, goes to the end
  const first = on(start, 'x');
  const second = on(on(on(start, 'a'), 'b'), 'c');

  one.saveRun(first);
  one.finishRun(first);
  two.finishRun(second);
  assert.equal(new Set(one.waiting('a/b').map(file => file.path)).size, 2, 'two files, two names');
  assert.deepEqual(waitingIds(), idsOf([first, second]));

  // the second tab writes over the kept batch, the first never answers again: its answer is not lost
  one.waiting('a/b').forEach(file => one.settle(file.path));
  one.saveRun(first);
  two.saveRun(on(start, 'a'));
  assert.deepEqual(waitingIds(), idsOf([first]));
  one.waiting('a/b').forEach(file => one.settle(file.path));
  one.saveRun(first);
  one.waiting('a/b').forEach(file => one.settle(file.path));
  two.finishRun(second);
  assert.deepEqual(waitingIds(), idsOf([first, second]));

  // one tab alone: an answer more is no reason for a file
  one.waiting('a/b').forEach(file => one.settle(file.path));
  one.saveRun(start);
  one.saveRun(first);
  assert.deepEqual(one.waiting('a/b'), []);
});

test('storage that refuses: nothing is lost while the page is open, and the page knows', () => {
  const items = memoryStorage();
  let isFull = false;
  const storage = {
    ...items,
    setItem: (key, value) => {
      if (isFull) {
        throw new Error('QuotaExceededError');
      }

      items.setItem(key, value);
    },
  };
  const answers = createAnswers(storage);
  const first = answered([entry('eins')], 1);
  const second = answered([entry('zwei')], 1, { batch: 2 });

  answers.finishRun(first);
  assert.equal(answers.isKept(), true);
  isFull = true;
  answers.finishRun(second);
  assert.equal(answers.isKept(), false);
  assert.deepEqual(answers.waiting('a/b').map(file => file.keys), [['eins'], ['zwei']]);

  // the refusal may come with the next batch's first answer: what waited before must come along
  isFull = false;
  items.removeItem('lehre:answers');

  const later = createAnswers(storage);
  const next = answered([entry('drei'), entry('vier')], 1, { batch: 3 });

  later.finishRun(first);
  isFull = true;
  later.saveRun(next);
  assert.deepEqual(later.waiting('a/b').map(file => file.keys), [['eins']]);
  assert.deepEqual(later.run('a/b'), next);

  // what is not his answers is not read as such
  items.setItem('lehre:answers', '{"a":1}');
  items.setItem('lehre:quiz', 'not json');
  assert.deepEqual(createAnswers(items).waiting('a/b'), []);
  assert.equal(createAnswers(items).run('a/b'), null);
});

// --- sending ------------------------------------------------------------------------------

test('sending: one file after another; each leaves the browser only when GitHub has it', async () => {
  const answers = createAnswers(memoryStorage());
  const calls = [];
  const sent = [];
  let failure = null;
  const source = {
    create: async (path, text, message) => {
      calls.push({ path, text, message });

      if (failure) {
        throw failure;
      }
    },
  };
  const send = () => sendWaiting({ source, answers, to: 'a/b', onSent: file => sent.push(file.path) });

  const [one, two] = [1, 2].map(batch => answered([entry('eins'), entry('zwei')], 2, { batch }));

  answers.finishRun(one);
  answers.finishRun(two);
  answers.finishRun(answered([entry('drei')], 1, { to: 'c/d', batch: 3 }));

  failure = new GitHubError('network', 'no net');
  assert.equal(await send(), failure);
  assert.equal(calls.length, 1, 'the first failure stops it');
  assert.equal(answers.waiting('a/b').length, 2);
  assert.deepEqual(sent, []);

  failure = null;
  assert.equal(await send(), null);
  assert.deepEqual(calls.slice(1).map(call => call.path), [filesOf(one)[0].path, filesOf(two)[0].path]);
  assert.equal(calls[1].text, filesOf(one)[0].text);
  assert.equal(calls[1].message, 'answers: 2', 'no word of his in a commit\'s name');
  assert.equal(answers.waiting('a/b').length, 0);
  assert.equal(answers.waiting('c/d').length, 1, 'the other repository\'s answers stay');
  assert.equal(sent.length, 2);
});

test('sending: a create refused with 422 is looked into: the same text there has arrived, anything else has not', async () => {
  const answers = createAnswers(memoryStorage());
  const refusal = new GitHubError('exists', 'Validation Failed');
  const run = answered([entry('eins')], 1);
  const after = answered([entry('zwei')], 1, { batch: 2 });
  const sent = [];
  /** what lies on GitHub under the first file's name: a text, null = nothing, an error = no answer */
  let there;
  const source = {
    create: async path => {
      if (path === filesOf(run)[0].path) {
        throw refusal;
      }
    },
    text: async path => {
      assert.equal(path, filesOf(run)[0].path);

      if (there instanceof Error) {
        throw there;
      }

      if (there === null) {
        throw new GitHubError('missing', path);
      }

      return there;
    },
  };
  const send = async () => {
    sent.length = 0;
    answers.finishRun(run);
    answers.finishRun(after);

    return sendWaiting({ source, answers, to: 'a/b', onSent: file => sent.push(file.keys[0]) });
  };

  there = filesOf(run)[0].text;
  assert.equal(await send(), null, 'the reply to an earlier sending was lost');
  assert.deepEqual(sent, ['eins', 'zwei']);
  assert.equal(answers.waiting('a/b').length, 0);

  // another text, or no file at all: the file stays, its trouble is told, and the next one still goes
  there = '{"another":1}\n';
  assert.equal((await send()).kind, 'differs');
  assert.deepEqual(sent, ['zwei']);
  assert.deepEqual(answers.waiting('a/b'), filesOf(run));

  there = null;
  assert.equal(await send(), refusal);
  assert.deepEqual(sent, ['zwei']);
  assert.deepEqual(answers.waiting('a/b'), filesOf(run));

  // it could not be looked into: nothing is known, everything waits
  there = new GitHubError('network', 'no net');
  assert.equal(await send(), there);
  assert.deepEqual(sent, []);
  assert.equal(answers.waiting('a/b').length, 2);
  answers.settle(filesOf(after)[0].path);

  // anything else keeps it, also an error that is not GitHub's
  for (const error of [new GitHubError('conflict', 'x'), new GitHubError('forbidden', 'x'), new TypeError('x')]) {
    answers.finishRun(run);
    assert.equal(await sendWaiting({ source: { create: async () => { throw error; } }, answers, to: 'a/b' }), error);
    assert.equal(answers.waiting('a/b').length, 1);
  }
});

test('the answers GitHub has: every file of every day, each read once', async () => {
  const read = [];
  const texts = {
    'answers/2031-03-09/a-b1.jsonl': '{"key":"eins"}\n{"key":"zwei"}\n',
    'answers/2031-03-10/b-b1.jsonl': '{"key":"drei"}\nbroken\n{"nokey":1}\n',
  };
  const source = {
    folders: async folder => (folder === 'answers' ? [{ name: '2031-03-09' }, { name: '2031-03-10' }] : []),
    names: async folder =>
      [...Object.keys(texts), 'answers/2031-03-09/notes.txt'].filter(name => name.startsWith(`${folder}/`)).map(name => name.split('/').at(-1)),
    text: async path => {
      read.push(path);

      if (!(path in texts)) {
        throw new GitHubError('missing', path);
      }

      return texts[path];
    },
  };
  const first = await loadAnswered(source);

  assert.deepEqual(first, { 'answers/2031-03-09/a-b1.jsonl': ['eins', 'zwei'], 'answers/2031-03-10/b-b1.jsonl': ['drei'] });
  assert.equal(read.length, 2);

  // the next load reads only what is new, and forgets what the PC has taken
  delete texts['answers/2031-03-09/a-b1.jsonl'];
  texts['answers/2031-03-10/c-b1.jsonl'] = '{"key":"vier"}\n';
  assert.deepEqual(await loadAnswered(source, first), {
    'answers/2031-03-10/b-b1.jsonl': ['drei'],
    'answers/2031-03-10/c-b1.jsonl': ['vier'],
  });
  assert.deepEqual(read.slice(2), ['answers/2031-03-10/c-b1.jsonl']);
});

test('what the PC has taken in: one listing while nothing changes, and no file read twice', async () => {
  const asked = [];
  const texts = {
    'taken/2031-03-09/a-b1.jsonl': '{"key":"eins"}\n',
    'taken/2031-03-10/b-b1.jsonl': '{"key":"zwei"}\n{"key":"drei"}\n',
  };
  const days = () => [...new Set(Object.keys(texts).map(path => path.split('/')[1]))];
  const source = {
    folders: async folder => {
      asked.push(folder);

      return days().map(name => ({ name, sha: Object.keys(texts).filter(path => path.includes(name)).join() }));
    },
    names: async folder => {
      asked.push(folder);

      return Object.keys(texts).filter(path => path.startsWith(`${folder}/`)).map(path => path.split('/').at(-1));
    },
    text: async path => {
      asked.push(path);

      return texts[path];
    },
  };
  const since = async (...args) => {
    asked.length = 0;

    return loadTaken(source, ...args);
  };

  const first = await since();

  assert.deepEqual(first.files, { 'taken/2031-03-09/a-b1.jsonl': ['eins'], 'taken/2031-03-10/b-b1.jsonl': ['zwei', 'drei'] });
  assert.equal(asked.length, 5, 'a new device: the folder, its two days, their two files');
  assert.deepEqual(await since(first), first);
  assert.deepEqual(asked, ['taken'], 'nothing changed: one request');

  // a file this browser sent: the PC has moved it, its keys are known; another device's is read
  texts['taken/2031-03-10/c-b1.jsonl'] = '{"key":"vier"}\n';
  texts['taken/2031-03-11/d-b1.jsonl'] = '{"key":"fünf"}\n';

  const third = await since(first, { 'answers/2031-03-10/c-b1.jsonl': ['vier'] });

  assert.deepEqual(third.files, { ...first.files, 'taken/2031-03-10/c-b1.jsonl': ['vier'], 'taken/2031-03-11/d-b1.jsonl': ['fünf'] });
  assert.deepEqual(asked.toSorted(), ['taken', 'taken/2031-03-10', 'taken/2031-03-11', 'taken/2031-03-11/d-b1.jsonl']);

  // a day that is gone is forgotten; a source that names no sha is looked into each time
  delete texts['taken/2031-03-09/a-b1.jsonl'];
  assert.equal('taken/2031-03-09/a-b1.jsonl' in (await since(third)).files, false);
  source.folders = async () => days().map(name => ({ name }));
  await since(await since());
  assert.equal(asked.length, 2, 'the two days again, no file');
});

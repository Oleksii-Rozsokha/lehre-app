// The page's pure modules (lib/), on invented words. Nothing here reaches GitHub.

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  GitHubError,
  cleanPath,
  contentsUrl,
  createClient,
  fromBase64,
  parseRepo,
  toBase64,
} from '../lib/github.js';
import { bookLabel, bookShelves, defaultShelf } from '../lib/books.js';
import { parseMarkdown, spansOf, topicsOf } from '../lib/markdown.js';
import {
  NO_LEKTION,
  byGroup,
  byLektion,
  counts,
  dayLabel,
  missed,
  ofDay,
  parseWords,
  queue,
  search,
  stateOf,
} from '../lib/words.js';

// --- words --------------------------------------------------------------------------------

const word = (key, uk, mark = '', group = 'noun', extra = {}) => ({
  key,
  de: key,
  uk,
  note: '',
  mark,
  group,
  section: '',
  ...extra,
});

const WORDS = [
  word('der Flurb', 'флурб', '✓✓✓'),
  word('die Mönze', 'мьонце', '✗'),
  word('das Krapfel', 'крапфель', ''),
  word('plimmen', 'плімити', '✓', 'verb'),
  word('schön-grau', 'сіро-гарний', '✓✓', 'adj'),
  word('zwölfzig', 'дванадцятдесят', '', 'num'),
  word('Wie plimmt es?', 'Як плімиться?', '✗', 'phrase'),
];

test('words: a state for every mark; the four counts add up', () => {
  assert.deepEqual(
    ['', '✓', '✓✓', '✓✓✓', '✗'].map(stateOf),
    ['fresh', 'learning', 'learning', 'known', 'missed'],
  );

  const sum = counts(WORDS);

  assert.deepEqual(sum, { total: 7, known: 1, learning: 2, missed: 2, fresh: 2 });
  assert.equal(sum.known + sum.learning + sum.missed + sum.fresh, sum.total);
});

test('words: the queue is the words with no mark, minus what this device already answered', () => {
  assert.deepEqual(
    queue(WORDS).map(one => one.key),
    ['das Krapfel', 'zwölfzig'],
  );
  assert.deepEqual(
    queue(WORDS, new Set(['das Krapfel'])).map(one => one.key),
    ['zwölfzig'],
  );
  assert.deepEqual(
    missed(WORDS).map(one => one.key),
    ['die Mönze', 'Wie plimmt es?'],
  );
});

test('words: shelves by kind keep the fixed order and drop empty kinds', () => {
  assert.deepEqual(
    byGroup(WORDS).map(shelf => [shelf.group, shelf.words.length]),
    [
      ['noun', 3],
      ['verb', 1],
      ['adj', 1],
      ['num', 1],
      ['phrase', 1],
    ],
  );
});

test('words: shelves by Lektion, in the books\' order; a word may stand on two; the rest last', () => {
  const file = {
    v: 1,
    words: {
      'der Flurb': ['A1.2 L10', 'A1.1 L2'],
      'die Mönze': ['A2.1 L1'],
      plimmen: ['A1.1 L2'],
      'schön-grau': ['A1.1 L10'],
    },
  };
  const shelves = byLektion(WORDS, file);

  assert.deepEqual(
    shelves.map(shelf => shelf.lektion),
    ['A1.1 L2', 'A1.1 L10', 'A1.2 L10', 'A2.1 L1', NO_LEKTION],
  );
  assert.deepEqual(
    shelves[0].words.map(one => one.key),
    ['der Flurb', 'plimmen'],
  );
  assert.deepEqual(
    shelves.at(-1).words.map(one => one.key),
    ['das Krapfel', 'zwölfzig', 'Wie plimmt es?'],
  );
  // no lektion.json at all: every word on the last shelf
  assert.deepEqual(
    byLektion(WORDS, undefined).map(shelf => [shelf.lektion, shelf.words.length]),
    [[NO_LEKTION, 7]],
  );
});

test('words: a day file gives its words in its own order and skips a key that is gone', () => {
  assert.deepEqual(
    ofDay(WORDS, ['zwölfzig', 'gone', 'der Flurb']).map(one => one.key),
    ['zwölfzig', 'der Flurb'],
  );
  assert.equal(dayLabel('2031-03-09.json'), '09.03');
  assert.equal(dayLabel('2031-03-09'), '09.03');
  assert.equal(dayLabel('notes.json'), 'notes.json');
});

test('words: the search reads German and Ukrainian, capitals and umlauts aside', () => {
  const keys = typed => search(WORDS, typed).map(one => one.key);

  assert.deepEqual(keys('  '), WORDS.map(one => one.key));
  assert.deepEqual(keys('MONZE'), ['die Mönze']);
  assert.deepEqual(keys('schon'), ['schön-grau']);
  assert.deepEqual(keys('плім'), ['plimmen', 'Wie plimmt es?']);
  assert.deepEqual(keys('zzz'), []);
});

test('words: a file the page cannot trust is refused with the row named', () => {
  assert.equal(parseWords(WORDS), WORDS);
  assert.throws(() => parseWords({}, 'vocabulary.json'), /vocabulary\.json: not a list/);
  assert.throws(() => parseWords([word('a', 'b'), null]), /row 2: not an entry/);
  assert.throws(() => parseWords([{ ...word('a', 'b'), uk: 5 }]), /row 1: «uk» is missing/);
  assert.throws(() => parseWords([word('', 'b')]), /row 1: an empty key/);
  assert.throws(() => parseWords([word('a', 'b', '✓✓✓✓')]), /row 1 \(a\): an unknown mark «✓✓✓✓»/);
  assert.throws(() => parseWords([word('a', 'b', '', 'thing')]), /an unknown group «thing»/);
  assert.throws(() => parseWords([word('a', 'b'), word('a', 'c')]), /row 2: the key «a» stands twice/);
});

// --- markdown -----------------------------------------------------------------------------

test('markdown: bold spans; a «**» with no partner stays as text', () => {
  assert.deepEqual(spansOf('a **b** c'), [
    { text: 'a ', bold: false },
    { text: 'b', bold: true },
    { text: ' c', bold: false },
  ]);
  assert.deepEqual(spansOf('**Regel:** x'), [
    { text: 'Regel:', bold: true },
    { text: ' x', bold: false },
  ]);
  assert.deepEqual(spansOf('a **b'), [{ text: 'a **b', bold: false }]);
  assert.deepEqual(spansOf('**a** und **b'), [
    { text: 'a', bold: true },
    { text: ' und **b', bold: false },
  ]);
  assert.deepEqual(spansOf(''), []);
});

const plain = spans => spans.map(span => span.text).join('');

const SAMPLE = [
  '# Buch — Grammatik',
  '',
  'Ein Absatz über',
  'zwei Zeilen.',
  '',
  '---',
  '',
  '## L1 · flurb und krapf',
  '',
  '**Regel:** das Verb steht auf Platz 2.',
  '',
  '| Platz 1 | Verb | Rest |',
  '|---|:---:|---|',
  '| Ich | **plimme** | heute. |',
  '| Wir | plimmen |  |',
  '',
  'Ich plimme heute.',
  'Я сьогодні плімлю.',
  '',
  '- erstens',
  '- zweitens, das geht',
  '  noch weiter',
  '',
  '---',
  '',
  '## L2 · mönzen',
  '',
  'Text | mit einem Strich.',
  '',
].join('\r\n');

test('markdown: headings, rules, paragraphs that keep their lines, tables, lists', () => {
  const blocks = parseMarkdown(SAMPLE);

  assert.deepEqual(
    blocks.map(block => block.type),
    [
      'heading',
      'paragraph',
      'rule',
      'heading',
      'paragraph',
      'table',
      'paragraph',
      'list',
      'rule',
      'heading',
      'paragraph',
    ],
  );
  assert.equal(blocks[0].level, 1);
  assert.equal(plain(blocks[0].spans), 'Buch — Grammatik');
  assert.deepEqual(blocks[1].lines.map(plain), ['Ein Absatz über', 'zwei Zeilen.']);
  assert.equal(blocks[3].level, 2);

  const table = blocks[5];

  assert.deepEqual(table.head.map(plain), ['Platz 1', 'Verb', 'Rest']);
  assert.deepEqual(table.rows.map(row => row.map(plain)), [
    ['Ich', 'plimme', 'heute.'],
    ['Wir', 'plimmen', ''],
  ]);
  assert.equal(table.rows[0][1][0].bold, true);
  // an example pair: the German line, the Ukrainian line under it
  assert.deepEqual(blocks[6].lines.map(plain), ['Ich plimme heute.', 'Я сьогодні плімлю.']);
  assert.deepEqual(blocks[7].items.map(plain), ['erstens', 'zweitens, das geht noch weiter']);
  // a «|» in running text is no table, and neither is a lone row with no «|---|» line under it
  assert.deepEqual(blocks[10].lines.map(plain), ['Text | mit einem Strich.']);
  assert.deepEqual(
    parseMarkdown('| kein | Tisch |\n\nEnde').map(block => block.type),
    ['paragraph', 'paragraph'],
  );
});

test('markdown: nothing of the text is lost', () => {
  const blocks = parseMarkdown(SAMPLE);
  const seen = JSON.stringify(blocks);

  for (const piece of ['Buch', 'zwei Zeilen.', 'Regel:', 'plimme', 'heute.', 'плімлю', 'noch weiter', 'Strich']) {
    assert.ok(seen.includes(piece), piece);
  }
});

test('markdown: the file cut into its «## » topics, the closing rule left out', () => {
  const topics = topicsOf(parseMarkdown(SAMPLE));

  assert.deepEqual(
    topics.map(topic => topic.title),
    ['L1 · flurb und krapf', 'L2 · mönzen'],
  );
  assert.deepEqual(
    topics[0].blocks.map(block => block.type),
    ['paragraph', 'table', 'paragraph', 'list'],
  );
  assert.deepEqual(topicsOf(parseMarkdown('no topics here')), []);
});

// --- github -------------------------------------------------------------------------------

const reply = (status, body, left = '4999') => ({
  ok: status >= 200 && status < 300,
  status,
  headers: { get: name => (name === 'x-ratelimit-remaining' ? left : null) },
  text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
});

const fileReply = (text, sha = 'sha-1') =>
  reply(200, {
    type: 'file',
    encoding: 'base64',
    size: Buffer.byteLength(text),
    sha,
    content: Buffer.from(text, 'utf8').toString('base64').replace(/(.{20})/g, '$1\n'),
  });

const clientWith = (...answers) => {
  const calls = [];
  const client = createClient({
    token: 'TOKEN',
    owner: 'someone',
    repo: 'base',
    fetch: async (url, options) => {
      calls.push({ url, ...options });

      const answer = answers.shift();

      return typeof answer === 'function' ? answer(options) : answer;
    },
  });

  return { client, calls };
};

const kindOf = async promise => {
  try {
    await promise;
  } catch (error) {
    assert.ok(error instanceof GitHubError, String(error));

    return error.kind;
  }

  return 'no error';
};

test('github: helpers (UTF-8 base64, owner/repo, the address)', () => {
  assert.equal(toBase64('ä'), 'w6Q=');
  assert.equal(fromBase64('0L\n8='), 'п');
  assert.equal(fromBase64(toBase64('плім: äöüß ✓')), 'плім: äöüß ✓');
  assert.deepEqual(parseRepo(' https://github.com/someone/my-base.git '), { owner: 'someone', repo: 'my-base' });
  assert.equal(parseRepo('someone'), null);
  assert.equal(cleanPath(' /a//b/ '), 'a/b');
  assert.equal(
    contentsUrl({ owner: 'someone', repo: 'base' }, '/my dir/ä.txt'),
    'https://api.github.com/repos/someone/base/contents/my%20dir/%C3%A4.txt',
  );
});

test('github: a read is one uncached GET with the token; text and JSON come back decoded', async () => {
  const { client, calls } = clientWith(fileReply('плім äöü'), fileReply('{"v":1,"words":{"ä":["A1.1 L2"]}}', 'sha-2'));

  assert.deepEqual(await client.readText('grammar/a.md'), { text: 'плім äöü', sha: 'sha-1', size: 15 });
  assert.deepEqual(await client.readJson('lektion.json'), {
    value: { v: 1, words: { ä: ['A1.1 L2'] } },
    sha: 'sha-2',
  });
  assert.equal(calls[0].method, 'GET');
  assert.equal(calls[0].url, 'https://api.github.com/repos/someone/base/contents/grammar/a.md');
  assert.equal(calls[0].headers.Authorization, 'Bearer TOKEN');
  assert.equal(calls[0].headers.Accept, 'application/vnd.github+json');
  assert.equal(calls[0].cache, 'no-store');
  assert.equal(calls[0].body, undefined);
});

test('github: every failure has its kind, and keeps the whole answer', async () => {
  const kinds = async (status, left, body = { message: 'x' }) =>
    kindOf(clientWith(reply(status, body, left)).client.readText('a.json'));

  assert.equal(await kinds(401), 'unauthorized');
  assert.equal(await kinds(403), 'forbidden');
  assert.equal(await kinds(403, '0'), 'limit');
  assert.equal(await kinds(404), 'missing');
  assert.equal(await kinds(409), 'conflict');
  assert.equal(await kinds(422), 'refused');
  assert.equal(await kinds(500), 'server');
  assert.equal(await kinds(200, '9', 'not json'), 'unreadable');
  assert.equal(await kinds(200, '9', [{ name: 'a' }]), 'unreadable');
  assert.equal(await kinds(200, '9', { type: 'file', encoding: 'none', content: '' }), 'unreadable');
  assert.equal(
    await kindOf(clientWith(() => Promise.reject(new TypeError('Failed to fetch'))).client.readText('a')),
    'network',
  );
  assert.equal(await kindOf(clientWith(fileReply('{oops')).client.readJson('a.json')), 'unreadable');

  const { client } = clientWith(reply(404, { message: 'Not Found', documentation_url: 'd' }));

  await assert.rejects(client.readText('a.json'), error => {
    assert.equal(error.detail.status, 404);
    assert.equal(error.detail.method, 'GET');
    assert.equal(error.detail.body, '{"message":"Not Found","documentation_url":"d"}');

    return true;
  });
});

test('github: no answer in time is a timeout', async () => {
  const client = createClient({
    token: 'T',
    owner: 'someone',
    repo: 'base',
    timeoutMs: 5,
    fetch: (url, { signal }) =>
      new Promise((resolve, reject) => {
        signal.addEventListener('abort', () => reject(new Error('aborted')));
      }),
  });

  assert.equal(await kindOf(client.readText('a')), 'timeout');
});

test('github: a folder is listed; a folder that is not there yet is empty', async () => {
  const { client } = clientWith(
    reply(200, [
      { name: '2031-03-09.json', type: 'file', sha: 's1', size: 9, url: 'u' },
      { name: 'old', type: 'dir', sha: 's2', size: 0 },
    ]),
    reply(404, { message: 'Not Found' }),
    fileReply('x'),
    reply(401, { message: 'Bad credentials' }),
  );

  assert.deepEqual(await client.list('days'), [
    { name: '2031-03-09.json', type: 'file', sha: 's1', size: 9 },
    { name: 'old', type: 'dir', sha: 's2', size: 0 },
  ]);
  assert.deepEqual(await client.list('answers'), []);
  assert.equal(await kindOf(client.list('vocabulary.json')), 'unreadable');
  assert.equal(await kindOf(client.list('days')), 'unauthorized');
});

test('github: a create sends no sha, so a file that is there is never overwritten', async () => {
  const { client, calls } = clientWith(
    reply(201, { content: { sha: 'file-sha' }, commit: { sha: 'commit-sha' } }),
    reply(422, { message: 'Invalid request.\n\n"sha" wasn\'t supplied.' }),
    reply(422, { message: 'Validation Failed' }),
  );

  assert.deepEqual(await client.create('answers/2031-03-09/a-b1.jsonl', '{"key":"die Mönze"}\n', 'quiz: 1'), {
    sha: 'file-sha',
    commit: 'commit-sha',
  });

  const body = JSON.parse(calls[0].body);

  assert.equal(calls[0].method, 'PUT');
  assert.equal(calls[0].headers['Content-Type'], 'application/json');
  assert.deepEqual(Object.keys(body).sort(), ['content', 'message']);
  assert.equal(Buffer.from(body.content, 'base64').toString('utf8'), '{"key":"die Mönze"}\n');
  assert.equal(await kindOf(client.create('answers/x.jsonl', 'x', 'm')), 'exists');
  assert.equal(await kindOf(client.create('answers/x.jsonl', 'x', 'm')), 'exists', 'whatever words it comes with');
});

// --- base ---------------------------------------------------------------------------------

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  dropCache,
  folderSource,
  githubSource,
  loadBase,
  loadDay,
  loadGrammar,
  readCache,
  saveCache,
} from '../lib/base.js';

const DEMO = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'demo');

/** fetch over the demo folder on disk: what a static server would answer */
const diskFetch = (hide = []) => async url => {
  const file = path.join(DEMO, url.replace(/^demo\//, ''));

  if (hide.some(name => url.endsWith(name)) || !fs.existsSync(file)) {
    return { ok: false, status: 404, text: async () => 'not here' };
  }

  return { ok: true, status: 200, text: async () => fs.readFileSync(file, 'utf8') };
};

test('base: the example base loads whole through a folder source', async () => {
  const source = folderSource('demo', diskFetch());
  const base = await loadBase(source);

  assert.equal(base.words.length, 22);
  assert.equal(base.instructions.length, 2);
  assert.deepEqual(base.days, ['2031-03-16.json', '2031-03-12.json', '2031-03-09.json']);
  assert.deepEqual(base.grammar, ['a2-1.md']);
  assert.deepEqual(base.grammarDraft, ['a1-1.md']);
  assert.match(await loadGrammar(source, 'a1-1.md', true), /вигадана чернетка/);
  assert.deepEqual(base.lektion.words.plimmen, ['A1.1 L1']);
  assert.deepEqual((await loadDay(source, '2031-03-12.json')).slice(0, 2), ['ausfrötzen', 'öftig']);
  assert.match(await loadGrammar(source, 'a2-1.md'), /^# Beispielbuch/);

  // every key of lektion.json and of the day files names a real entry: the example stays whole
  const keys = new Set([...base.words, ...base.instructions].map(one => one.key));

  for (const key of Object.keys(base.lektion.words)) {
    assert.ok(keys.has(key), key);
  }

  for (const day of base.days) {
    for (const key of await loadDay(source, day)) {
      assert.ok(keys.has(key), key);
    }
  }
});

test('base: only vocabulary.json must be there', async () => {
  const bare = await loadBase(
    folderSource('demo', diskFetch(['instructions.json', 'lektion.json', 'days/index.json', 'grammar/index.json', 'grammar-draft/index.json'])),
  );

  assert.equal(bare.words.length, 22);
  assert.deepEqual(bare.instructions, []);
  assert.deepEqual(bare.lektion, { v: 1, words: {} });
  assert.deepEqual(bare.days, []);
  assert.deepEqual(bare.grammar, []);
  assert.deepEqual(bare.grammarDraft, []);
  assert.equal(await kindOf(loadBase(folderSource('demo', diskFetch(['vocabulary.json'])))), 'missing');

  // «not there yet» is the only failure a file may have: a refused key is never read as «no file»
  const refusing = folderSource('demo', async url =>
    url.endsWith('instructions.json') ? { ok: false, status: 401, text: async () => '' } : diskFetch()(url),
  );

  assert.equal(await kindOf(loadBase(refusing)), 'refused');
});

test('base: a broken file is unreadable, with its name; other names in a folder are ignored', async () => {
  const source = files => ({
    json: async name => files[name] ?? Promise.reject(new GitHubError('missing', name)),
    text: async name => files[name],
    names: async folder => files[`${folder}/`] ?? [],
    folders: async () => [],
  });
  const good = [{ key: 'a', de: 'a', uk: 'б', note: '', mark: '', group: 'noun', section: '' }];

  await assert.rejects(loadBase(source({ 'vocabulary.json': [{ key: 'a' }] })), error => {
    assert.equal(error.kind, 'unreadable');
    assert.match(error.message, /vocabulary\.json, row 1/);

    return true;
  });
  assert.equal(await kindOf(loadBase(source({ 'vocabulary.json': good, 'lektion.json': [] }))), 'unreadable');
  assert.equal(await kindOf(loadDay(source({ 'days/x.json': { a: 1 } }), 'x.json')), 'unreadable');

  const base = await loadBase(
    source({ 'vocabulary.json': good, 'days/': ['2031-03-09.json', 'index.json', 'notes.txt'], 'grammar/': ['b.md', 'a.md', 'x.json'] }),
  );

  assert.deepEqual(base.days, ['2031-03-09.json']);
  assert.deepEqual(base.grammar, ['a.md', 'b.md']);
  assert.deepEqual(base.grammarDraft, []);

  const withDrafts = await loadBase(source({ 'vocabulary.json': good, 'grammar-draft/': ['z.md', 'index.json', 'a1-1.md'] }));

  assert.deepEqual(withDrafts.grammarDraft, ['a1-1.md', 'z.md']);
});

test('books: the shelves in his order, each with its name; a checked book hides its own draft', () => {
  assert.deepEqual(
    ['a1-1.md', 'A2-1.md', 'b1-2.md', 'outside-books.md', 'my notes.md', 'readme'].map(bookLabel),
    ['A1.1', 'A2.1', 'B1.2', 'Extra', 'my notes', 'readme'],
  );
  assert.deepEqual(
    bookShelves(['a2-1.md', 'zz.md'], ['outside-books.md', 'a1-2.md', 'a2-1.md', 'b1-1.md', 'a1-1.md', 'aa.md']),
    [
      { name: 'a1-1.md', label: 'A1.1', draft: true },
      { name: 'a1-2.md', label: 'A1.2', draft: true },
      { name: 'a2-1.md', label: 'A2.1', draft: false },
      { name: 'b1-1.md', label: 'B1.1', draft: true },
      { name: 'outside-books.md', label: 'Extra', draft: true },
      { name: 'aa.md', label: 'aa', draft: true },
      { name: 'zz.md', label: 'zz', draft: false },
    ],
  );
  assert.deepEqual(bookShelves(['a2-1.md']), [{ name: 'a2-1.md', label: 'A2.1', draft: false }]);
  assert.deepEqual(bookShelves([], []), []);
});

test('books: the shelf he opened last opens again; before any, the book of the highest level', () => {
  const shelves = bookShelves(['a2-1.md'], ['a1-1.md', 'a1-2.md', 'outside-books.md', 'notes.md']);
  const opens = last => defaultShelf(shelves, last)?.name;

  assert.equal(opens(''), 'a2-1.md', 'not the first shelf, not Extra, not a file of another name');
  assert.equal(opens('a1-2.md'), 'a1-2.md');
  assert.equal(opens('outside-books.md'), 'outside-books.md');
  assert.equal(opens('gone.md'), 'a2-1.md', 'a book that is no longer there');
  assert.equal(defaultShelf(bookShelves([], ['outside-books.md', 'notes.md']), '')?.name, 'outside-books.md');
  assert.equal(defaultShelf([], 'a2-1.md'), null);
});

test('base: a GitHub source reads through the client and lists files only', async () => {
  const source = githubSource({
    readJson: async name => ({ value: { name }, sha: 's' }),
    readText: async name => ({ text: `text of ${name}`, sha: 's' }),
    list: async () => [
      { name: 'a.md', type: 'file' },
      { name: 'old', type: 'dir' },
    ],
  });

  assert.deepEqual(await source.json('x.json'), { name: 'x.json' });
  assert.equal(await source.text('grammar/a.md'), 'text of grammar/a.md');
  assert.deepEqual(await source.names('grammar'), ['a.md']);
});

test('base: the copy kept in the browser comes back; a refused or foreign copy is none', () => {
  const items = new Map();
  const storage = {
    getItem: key => items.get(key) ?? null,
    setItem: (key, value) => items.set(key, value),
    removeItem: key => items.delete(key),
  };
  const base = { words: [{ key: 'a' }], instructions: [], lektion: { v: 1, words: {} }, days: [], grammar: [] };

  assert.equal(readCache(storage), null);
  assert.equal(saveCache(storage, base), true);
  assert.deepEqual(readCache(storage), base);
  dropCache(storage);
  assert.equal(readCache(storage), null);

  items.set('lehre:base', '{"v":1,"base":{"words":[]}}');
  assert.equal(readCache(storage), null);
  items.set('lehre:base', 'not json');
  assert.equal(readCache(storage), null);

  const full = { getItem: () => null, setItem: () => { throw new Error('QuotaExceededError'); }, removeItem: () => {} };

  assert.equal(saveCache(full, base), false);
});

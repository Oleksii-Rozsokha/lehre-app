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
  byGroup,
  counts,
  dayLabel,
  ofDay,
  parseWords,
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

test('words: a state for every mark; the counts add up', () => {
  assert.deepEqual(
    ['', '✓', '✓✓', '✓✓✓', '✗'].map(stateOf),
    ['fresh', 'learning', 'learning', 'known', 'missed'],
  );

  const sum = counts(WORDS);

  assert.deepEqual(sum, { total: 7, known: 1, learning: 2, missed: 2, fresh: 2, unmet: 0 });

  const { total, ...parts } = counts([...WORDS, word('der Neuling', 'новачок', '', 'noun', { isNew: true })]);

  assert.deepEqual([parts.fresh, parts.unmet], [2, 1], 'a word he has not met is not one without a mark');
  assert.equal(Object.values(parts).reduce((sum, count) => sum + count), total);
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

test('github: one listing names every file with its sha; a file it names is read by that sha', async () => {
  const { client, calls } = clientWith(
    reply(200, {
      truncated: false,
      tree: [
        { path: 'days', type: 'tree', sha: 's0' },
        { path: 'days/2031-03-09.json', type: 'blob', sha: 's1', size: 9 },
        { path: 'vocabulary.json', type: 'blob', sha: 's2' },
      ],
    }),
    reply(200, { encoding: 'base64', content: toBase64('плім äöü'), sha: 's2' }),
    reply(200, { truncated: true, tree: [] }),
    reply(200, { encoding: 'utf-8', content: 'x' }),
    reply(404, { message: 'Not Found' }),
    reply(401, { message: 'Bad credentials' }),
  );

  assert.deepEqual(await client.tree(), [{ path: 'days/2031-03-09.json', sha: 's1' }, { path: 'vocabulary.json', sha: 's2' }]);
  assert.equal(await client.readListed({ path: 'vocabulary.json', sha: 's2' }), 'плім äöü');
  assert.deepEqual(calls.map(one => one.url.replace('https://api.github.com/repos/someone/base/', '')), ['git/trees/HEAD?recursive=1', 'git/blobs/s2']);

  // a listing cut off names only a part: that is no list
  assert.equal(await kindOf(client.tree()), 'unreadable');
  assert.equal(await kindOf(client.readListed({ path: 'a', sha: 's' })), 'unreadable');
  await assert.rejects(client.readListed({ path: 'chat/x.jsonl', sha: 's' }), /GET chat\/x\.jsonl: HTTP 404/, 'the error names the file, not its sha');
  assert.equal(await kindOf(client.tree()), 'unauthorized');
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
  isListed,
  loadBase,
  loadDay,
  loadGrammar,
  readCache,
  saveCache,
  withFile,
} from '../lib/base.js';

const DEMO = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'demo');

/** fetch over the demo folder on disk: what a static server would answer */
const diskFetch = () => async url => {
  const file = path.join(DEMO, url.replace(/^demo\//, ''));

  return fs.existsSync(file)
    ? { ok: true, status: 200, text: async () => fs.readFileSync(file, 'utf8') }
    : { ok: false, status: 404, text: async () => 'not here' };
};

/** A source over { path: text or value }; `read` = the paths whose text was asked for. */
const sourceOf = (files, read = []) => {
  const textOf = path => (typeof files[path] === 'string' ? files[path] : JSON.stringify(files[path]));
  const get = async path => {
    read.push(path);

    if (files[path] instanceof Error) {
      throw files[path];
    }

    return textOf(path);
  };

  return {
    tree: async () => Object.keys(files).map(path => ({ path, sha: files[path] instanceof Error ? `lost ${path}` : `sha of ${textOf(path)}` })),
    readListed: ({ path }) => get(path),
    text: get,
    json: async path => JSON.parse(await get(path)),
  };
};
const ROWS = [{ key: 'a', de: 'a', uk: 'б', note: '', mark: '', group: 'noun', section: '' }];
const COUNTED = ROWS.map(({ mark, ...row }) => row);
const SWITCHES = { v: 1, case: 'slip', article: 'slip', umlaut: 'right', near: 'slip', other: 'mistake', slip: 'hold' };

test('base: the example base loads whole through a folder source', async () => {
  const source = folderSource('demo', diskFetch());
  const base = await loadBase(source);

  assert.equal(base.words.length, 22);
  assert.equal(base.instructions.length, 2);
  assert.deepEqual(base.days, ['2031-03-16.json', '2031-03-12.json', '2031-03-09.json']);
  assert.deepEqual(base.grammar, ['a2-1.md']);
  assert.deepEqual(base.grammarDraft, ['a1-1.md', 'outside-books.md']);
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
  const bare = await loadBase(sourceOf({ 'vocabulary.json': ROWS }));

  assert.equal(bare.words.length, 1);
  assert.deepEqual(bare.instructions, []);
  assert.deepEqual(bare.lektion, { v: 1, words: {} });
  assert.deepEqual([bare.days, bare.grammar, bare.grammarDraft, bare.books], [[], [], [], []]);
  assert.equal(await kindOf(loadBase(sourceOf({ 'lektion.json': {} }))), 'missing');

  // «not there yet» = the listing does not name it; a file it names and nobody can read is a failure
  const refused = new GitHubError('refused', 'instructions.json: HTTP 400');

  assert.equal(await kindOf(loadBase(sourceOf({ 'vocabulary.json': ROWS, 'instructions.json': refused }))), 'refused');
});

test('base: a broken file is unreadable, with its name; other names in a folder are ignored', async () => {
  await assert.rejects(loadBase(sourceOf({ 'vocabulary.json': [{ key: 'a' }, ...ROWS] })), error => {
    assert.equal(error.kind, 'unreadable');
    assert.match(error.message, /vocabulary\.json, row 1/);

    return true;
  });
  await assert.rejects(loadBase(sourceOf({ 'vocabulary.json': 'not json' })), /^GitHubError: vocabulary\.json is not JSON/);
  assert.equal(await kindOf(loadBase(sourceOf({ 'vocabulary.json': ROWS, 'lektion.json': [] }))), 'unreadable');
  assert.equal(await kindOf(loadDay(sourceOf({ 'days/x.json': { a: 1 } }), 'x.json')), 'unreadable');

  const read = [];
  const base = await loadBase(
    sourceOf(
      Object.fromEntries(
        ['days/2031-03-09.json', 'days/notes.txt', 'grammar/b.md', 'grammar/a.md', 'grammar/x.json', 'grammar-draft/z.md', 'grammar-draft/a1-1.md', 'README.md', 'books/notes.json']
          .map(path => [path, 'x'])
          .concat([['vocabulary.json', ROWS]]),
      ),
      read,
    ),
  );

  assert.deepEqual(base.days, ['2031-03-09.json']);
  assert.deepEqual(base.grammar, ['a.md', 'b.md']);
  assert.deepEqual(base.grammarDraft, ['a1-1.md', 'z.md']);
  assert.deepEqual(read.filter(path => !path.startsWith('books/')), ['vocabulary.json'], 'a day and a grammar are read when he opens them');
});

test('base: a load reads what is new, by its sha; a file moved to another folder is known', async () => {
  const read = [];
  const line = key => `{"key":"${key}"}\n`;
  const files = {
    'vocabulary.json': ROWS,
    'lektion.json': { v: 1, words: {} },
    'answers/2031-03-09/a-b1.jsonl': line('eins'),
    'taken/2031-03-08/b-b1.jsonl': line('zwei'),
    'taken/2031-03-08/notes.txt': 'x',
  };
  const load = async before => {
    read.length = 0;

    return loadBase(sourceOf(files, read), before);
  };
  const first = await load(null);

  assert.deepEqual([...read].sort(), ['answers/2031-03-09/a-b1.jsonl', 'lektion.json', 'taken/2031-03-08/b-b1.jsonl', 'vocabulary.json']);
  assert.equal(first.files['taken/2031-03-08/b-b1.jsonl'].text, line('zwei'));
  await load(first);
  assert.deepEqual(read, [], 'nothing has changed: the listing alone');

  files['taken/2031-03-09/a-b1.jsonl'] = files['answers/2031-03-09/a-b1.jsonl'];
  delete files['answers/2031-03-09/a-b1.jsonl'];
  files['lektion.json'] = { v: 1, words: { a: ['A1.1 L1'] } };

  const second = await load(first);

  assert.deepEqual(read, ['lektion.json']);
  assert.deepEqual(second.lektion.words.a, ['A1.1 L1']);
  assert.equal('answers/2031-03-09/a-b1.jsonl' in second.files, false, 'what is gone is forgotten');
  assert.ok('taken/2031-03-09/a-b1.jsonl' in second.files);

  // a file this page has written: known by the sha GitHub gave it
  const mine = withFile(second, 'answers/2031-03-10/c-b1.jsonl', { text: line('drei'), sha: `sha of ${line('drei')}` });

  files['answers/2031-03-10/c-b1.jsonl'] = line('drei');
  assert.ok('answers/2031-03-10/c-b1.jsonl' in (await load(mine)).files);
  assert.deepEqual(read, []);

  // a folder that names no sha is read each time
  const bare = sourceOf(files, read);
  const noSha = { ...bare, tree: async () => (await bare.tree()).map(({ path }) => ({ path, sha: null })) };

  read.length = 0;
  await loadBase(noSha, await loadBase(noSha));
  assert.equal(read.filter(path => path === 'vocabulary.json').length, 2);
});

test('base: with a book of marks only what comes after it is read; the rows tell the form, not the folder', async () => {
  const read = [];
  const files = {
    'vocabulary.json': COUNTED,
    'marks/2031-03-01.json': { a: '✓' },
    'marks/2031-03-08.json': { a: '✓✓' },
    'grading/2031-03-01.json': SWITCHES,
    'chat/2031-03-07.jsonl': '',
    'chat/2031-03-09.jsonl': '',
    'taken/2031-03-08/b-b1.jsonl': '',
    'answers/2031-03-09/a-b1.jsonl': '',
  };
  const base = await loadBase(sourceOf(files, read));

  assert.equal(base.isCounted, true);
  assert.deepEqual([...read].sort(), ['answers/2031-03-09/a-b1.jsonl', 'chat/2031-03-09.jsonl', 'grading/2031-03-01.json', 'marks/2031-03-08.json', 'vocabulary.json']);
  // a file the page has sent and the PC has moved into a closed day: not read, and known by its name
  assert.deepEqual(
    ['answers/2031-03-08/b-b1.jsonl', 'answers/2031-03-09/a-b1.jsonl', 'answers/2031-03-09/b-b1.jsonl'].map(path => isListed(base, path)),
    [true, true, false],
  );
  assert.equal((await loadBase(sourceOf({ ...files, 'vocabulary.json': ROWS }))).isCounted, false);
  assert.equal((await loadBase(sourceOf({ 'vocabulary.json': COUNTED }))).isCounted, true, 'no book: still the counted form, and an error when the marks are asked');

  // neither form: a mark in one file and none in the other
  const row = { ...ROWS[0], key: 'b', group: 'instr' };

  await assert.rejects(loadBase(sourceOf({ ...files, 'instructions.json': [row] })), /instructions\.json, row 1 \(b\): an unknown mark/);
  await assert.rejects(loadBase(sourceOf({ ...files, 'vocabulary.json': [...COUNTED, row] })), /vocabulary\.json, row 1: «mark» is missing/);
});

test('base: a file of the marks that cannot be had is kept as missing; no answer at all stops the load', async () => {
  const path = 'answers/2031-03-09/a-b1.jsonl';
  const files = { 'vocabulary.json': COUNTED, 'marks/2031-03-08.json': {}, 'grading/2031-03-08.json': SWITCHES };
  const load = (kind, before) => loadBase(sourceOf({ ...files, [path]: new GitHubError(kind, `GET ${path}`) }), before);

  for (const kind of ['missing', 'unreadable', 'refused']) {
    const base = await load(kind);

    assert.deepEqual(base.files[path], { sha: null, text: null }, kind);
  }

  for (const kind of ['network', 'timeout', 'limit', 'unauthorized', 'forbidden', 'server']) {
    assert.equal(await kindOf(load(kind)), kind);
  }

  // and it is asked for again the next time
  const read = [];

  await loadBase(sourceOf({ ...files, [path]: '' }, read), await load('missing'));
  assert.deepEqual(read, [path]);
});

test('books: the shelves in his order, each with its name; a checked book hides its own draft', () => {
  assert.deepEqual(
    ['a1-1.md', 'A2-1.md', 'b1-2.md', 'outside-books.md', 'my notes.md', 'readme'].map(bookLabel),
    ['A1.1', 'A2.1', 'B1.2', 'Extra', 'my notes', 'readme'],
  );
  assert.deepEqual(
    bookShelves(['a2-1.md', 'zz.md'], ['outside-books.md', 'a1-2.md', 'a2-1.md', 'b1-1.md', 'a1-1.md', 'aa.md']),
    [
      { name: 'a1-1.md', label: 'A1.1', book: 'a1-1', draft: true },
      { name: 'a1-2.md', label: 'A1.2', book: 'a1-2', draft: true },
      { name: 'a2-1.md', label: 'A2.1', book: 'a2-1', draft: false },
      { name: 'b1-1.md', label: 'B1.1', book: 'b1-1', draft: true },
      { name: 'outside-books.md', label: 'Extra', book: null, draft: true },
      { name: 'aa.md', label: 'aa', book: null, draft: true },
      { name: 'zz.md', label: 'zz', book: null, draft: false },
    ],
  );
  assert.deepEqual(bookShelves(['A2-1.md']), [{ name: 'A2-1.md', label: 'A2.1', book: 'a2-1', draft: false }], 'the course names its books small');
  assert.deepEqual(bookShelves([], []), []);
});

test('books: with no choice the book of the highest level opens, not the first shelf, not Extra', () => {
  const opens = (checked, drafts) => defaultShelf(bookShelves(checked, drafts))?.name ?? null;

  assert.equal(opens(['a2-1.md'], ['a1-1.md', 'a1-2.md', 'outside-books.md', 'notes.md']), 'a2-1.md');
  assert.equal(opens([], ['outside-books.md', 'notes.md']), 'outside-books.md');
  assert.equal(opens([], []), null);
});

test('base: a GitHub source reads through the client', async () => {
  const client = {
    tree: async () => [{ path: 'a.json', sha: 's' }],
    readListed: async ({ path, sha }) => `${path} as ${sha}`,
    readJson: async name => ({ value: { name }, sha: 's' }),
    readText: async name => ({ text: `text of ${name}`, sha: 's' }),
    create: async () => ({ sha: 'new' }),
  };
  const source = githubSource(client);

  assert.deepEqual(await source.json('x.json'), { name: 'x.json' });
  assert.equal(await source.text('grammar/a.md'), 'text of grammar/a.md');
  assert.equal(await source.readListed((await source.tree())[0]), 'a.json as s');
  assert.equal(source.create, client.create);
});

test('base: the copy kept in the browser comes back; a refused, broken or older copy is none', async () => {
  const items = new Map();
  const storage = {
    getItem: key => items.get(key) ?? null,
    setItem: (key, value) => items.set(key, value),
    removeItem: key => items.delete(key),
  };
  const base = await loadBase(sourceOf({ 'vocabulary.json': ROWS, 'days/2031-03-09.json': [], 'answers/2031-03-09/a.jsonl': '{"key":"a"}\n' }));

  assert.equal(readCache(storage), null);
  assert.equal(saveCache(storage, base), true);
  assert.deepEqual(readCache(storage), base);
  dropCache(storage);
  assert.equal(readCache(storage), null);

  for (const other of ['{"v":2,"base":{"words":[]}}', JSON.stringify({ v: 2, paths: base.paths, files: base.files }), '{"v":3}', '{"v":3,"paths":[],"files":{"vocabulary.json":{"sha":"s","text":"{"}}}', 'not json', 'null']) {
    items.set('lehre:base', other);
    assert.equal(readCache(storage), null, other);
  }

  const full = { getItem: () => null, setItem: () => { throw new Error('QuotaExceededError'); }, removeItem: () => {} };

  assert.equal(saveCache(full, base), false);
});

// The probe page's logic, run without a network: the page's own <script> is evaluated in a vm
// context with a stub document, localStorage and fetch. Nothing here reaches GitHub.
// PROBE_MUTANT=<name> breaks the page's source in one place first (tools/run-mutants.mjs): every
// mutant must turn at least one test red, which shows the tests can fail.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

import { MUTANTS } from '../tools/mutants.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const PAGE = path.join(here, '..', 'probe', 'index.html');

const html = (() => {
  const source = fs.readFileSync(PAGE, 'utf8');
  const name = process.env.PROBE_MUTANT;

  if (!name) {
    return source;
  }

  const [from, to] = MUTANTS[name] ?? assert.fail(`no such mutant: ${name}`);

  assert.equal(source.split(from).length - 1, 1, `mutant ${name}: its text must occur once`);

  return source.replace(from, () => to);
})();

const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)];
const script = scripts[0]?.[2] ?? '';

// --- the stubs ----------------------------------------------------------------------------

const element = () => ({
  value: '',
  textContent: '',
  className: '',
  type: '',
  checked: false,
  disabled: false,
  listeners: {},
  addEventListener(type, listener) {
    this.listeners[type] = listener;
  },
  fire(type) {
    return this.listeners[type]();
  },
});

const storageOf = (items = new Map(), refuse = false) => ({
  items,
  getItem: key => {
    if (refuse) {
      throw new Error('SecurityError: storage is off');
    }

    return items.has(key) ? items.get(key) : null;
  },
  setItem: (key, value) => {
    if (refuse) {
      throw new Error('SecurityError: storage is off');
    }

    items.set(key, String(value));
  },
  removeItem: key => {
    if (refuse) {
      throw new Error('SecurityError: storage is off');
    }

    items.delete(key);
  },
});

const reply = (status, body, statusText = '') => ({
  ok: status >= 200 && status < 300,
  status,
  statusText,
  headers: { get: name => (name === 'x-ratelimit-remaining' ? '4999' : null) },
  text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
});

/** The page, loaded fresh. `answers`: what fetch gives, one per call (a function is called). */
const load = ({ storage = storageOf(), answers = [], timers = 'real' } = {}) => {
  const elements = new Map();
  const calls = [];
  const pending = [];
  const document = {
    getElementById: id => {
      if (!elements.has(id)) {
        const one = element();
        // the value the HTML gives the field
        const tag = new RegExp(`<input id="${id}"[^>]*>`).exec(html)?.[0] ?? '';

        one.value = /\bvalue="([^"]*)"/.exec(tag)?.[1] ?? '';
        elements.set(id, one);
      }

      return elements.get(id);
    },
  };
  const fetch = (url, options) => {
    calls.push({ url, ...options });

    const answer = answers.shift();

    if (answer === undefined) {
      return Promise.reject(new Error('the test gave no answer for this request'));
    }

    return typeof answer === 'function' ? answer(options) : Promise.resolve(answer);
  };
  const context = vm.createContext({
    document,
    localStorage: storage,
    fetch,
    TextEncoder,
    TextDecoder,
    atob,
    btoa,
    AbortController,
    setTimeout: timers === 'real' ? setTimeout : (run, ms) => pending.push({ run, ms }),
    clearTimeout: timers === 'real' ? clearTimeout : () => {},
  });

  vm.runInContext(script, context);

  const el = id => document.getElementById(id);
  const fill = (token = 'TOKEN', repo = 'me/base') => {
    el('token').value = token;
    el('repo').value = repo;
  };

  return { el, fill, calls, storage, pending, evaluate: code => vm.runInContext(code, context) };
};

const SAMPLE = 'перевірка: äöüß ẞ ✓ ✗';
const fileReply = (text, sha = 'sha-of-file') =>
  reply(200, {
    type: 'file',
    encoding: 'base64',
    size: Buffer.byteLength(text),
    sha,
    // GitHub breaks the base64 into lines
    content: Buffer.from(text, 'utf8').toString('base64').replace(/(.{20})/g, '$1\n'),
  });
const NOT_FOUND = { message: 'Not Found', documentation_url: 'https://docs.github.com/rest/x', status: '404' };

// --- the page as a file -------------------------------------------------------------------

test('one inline script, nothing loaded from anywhere', () => {
  assert.equal(scripts.length, 1);
  assert.equal(scripts[0][1].trim(), '', 'the script tag has no src');
  assert.doesNotMatch(html, /<link\b(?![^>]*href="data:,")/, 'no stylesheet or icon from a URL');
  assert.doesNotMatch(html, /<(img|iframe|object|embed|video|audio|source)\b/);
  assert.doesNotMatch(html, /@import|url\(/);

  const hosts = new Set([...html.matchAll(/https?:\/\/([^/"'\s)\\;]+)/g)].map(found => found[1]));

  // github.com stands in parseRepo's pattern (escaped there) and in no request
  assert.deepEqual([...hosts].sort(), ['api.github.com']);
  assert.match(html, /connect-src https:\/\/api\.github\.com;/);
  assert.match(html, /default-src 'none'/);
});

test('every id the script asks for is in the HTML', () => {
  const asked = new Set([...script.matchAll(/\bel\('([^']+)'\)/g)].map(found => found[1]));
  const viaField = ['readPath', 'writePath'];

  assert.ok(asked.size >= 9);

  for (const id of [...asked, ...viaField]) {
    assert.equal(html.split(`id="${id}"`).length - 1, 1, `id="${id}" once`);
  }
});

// --- pure helpers -------------------------------------------------------------------------

test('base64 is of the UTF-8 bytes, both ways', () => {
  const { evaluate } = load();

  assert.equal(evaluate("toBase64('ä')"), 'w6Q=');
  assert.equal(evaluate("toBase64('п')"), '0L8=');
  assert.equal(evaluate("fromBase64('w6Q=\\n')"), 'ä');
  assert.equal(evaluate("fromBase64('0L\\n8=')"), 'п');
  assert.equal(
    evaluate(`fromBase64(toBase64(${JSON.stringify(SAMPLE)}))`),
    SAMPLE,
  );
  assert.equal(
    evaluate(`toBase64(${JSON.stringify(SAMPLE)})`),
    Buffer.from(SAMPLE, 'utf8').toString('base64'),
  );
});

test('owner/repo: the short form, a pasted address, and what is refused', () => {
  const { evaluate } = load();
  const parse = text => evaluate(`JSON.stringify(parseRepo(${JSON.stringify(text)}))`);

  assert.equal(parse('me/base'), '{"owner":"me","repo":"base"}');
  assert.equal(parse('  https://github.com/me/my-base.git '), '{"owner":"me","repo":"my-base"}');
  assert.equal(parse('https://github.com/me/base/'), '{"owner":"me","repo":"base"}');
  assert.equal(parse('me'), 'null');
  assert.equal(parse('me/base/extra'), 'null');
  assert.equal(parse('me base/x y'), 'null');
});

test('the address: each part of the path is encoded, a leading slash is dropped', () => {
  const { evaluate } = load();
  const url = evaluate(
    `contentsUrl({ owner: 'me', repo: 'base' }, ${JSON.stringify('/my dir/файл ä#1.txt')})`,
  );

  assert.equal(
    url,
    `https://api.github.com/repos/me/base/contents/my%20dir/${encodeURIComponent('файл ä#1.txt')}`,
  );
});

test('the file name of a write: test/<day>-<time>.txt', () => {
  const { el, evaluate } = load();

  assert.match(el('writePath').value, /^test\/\d{4}-\d{2}-\d{2}-\d{6}\.txt$/);
  assert.equal(evaluate('stampOf(new Date(2026, 0, 5, 7, 8, 9))'), '2026-01-05-070809');
  assert.equal(el('readPath').value, 'README.md');
});

// --- read ---------------------------------------------------------------------------------

test('read: one GET with the token, uncached; the content shown as text', async () => {
  const page = load({ answers: [fileReply(`# Titel\n${SAMPLE}\n`)] });

  page.fill('  TOKEN-1 ', 'me/base');
  page.el('readPath').value = 'docs/a b.md';
  await page.el('read').fire('click');

  assert.equal(page.calls.length, 1);

  const [call] = page.calls;

  assert.equal(call.method, 'GET');
  assert.equal(call.url, 'https://api.github.com/repos/me/base/contents/docs/a%20b.md');
  assert.equal(call.headers.Authorization, 'Bearer TOKEN-1');
  assert.equal(call.headers.Accept, 'application/vnd.github+json');
  assert.equal(call.cache, 'no-store');
  assert.equal(call.body, undefined);
  assert.equal(page.el('status').className, 'ok');
  assert.match(page.el('status').textContent, /^ПРАЦЮЄ: прочитано docs\/a b\.md/);
  assert.match(page.el('status').textContent, /sha sha-of-file/);
  assert.equal(page.el('output').textContent, `# Titel\n${SAMPLE}\n`);
  assert.equal(page.el('read').disabled, false);
  assert.equal(page.el('write').disabled, false);
});

test('read: a folder is listed', async () => {
  const page = load({
    answers: [reply(200, [{ name: 'a.txt', type: 'file' }, { name: 'sub', type: 'dir' }])],
  });

  page.fill();
  await page.el('read').fire('click');

  assert.match(page.el('status').textContent, /^ПРАЦЮЄ: «README\.md» — папка, у ній 2/);
  assert.equal(page.el('output').textContent, 'a.txt\n[папка] sub');
});

test('read: a refusal is shown whole (status, hint, the body GitHub sent)', async () => {
  const page = load({ answers: [reply(404, NOT_FOUND, 'Not Found')] });

  page.fill();
  await page.el('read').fire('click');

  assert.equal(page.el('status').className, 'error');
  assert.match(page.el('status').textContent, /^НЕ ПРАЦЮЄ: читання \(404\)/);

  const output = page.el('output').textContent;

  assert.match(output, /GET https:\/\/api\.github\.com\/repos\/me\/base\/contents\/README\.md/);
  assert.match(output, /HTTP 404 Not Found/);
  assert.match(output, /ключ не має доступу/);
  assert.match(output, /Запитів лишилось на цю годину: 4999/);
  assert.ok(output.includes(JSON.stringify(NOT_FOUND)), 'the whole body');
});

test('read: no network is told apart from a refusal', async () => {
  const page = load({ answers: [() => Promise.reject(new TypeError('Failed to fetch'))] });

  page.fill();
  await page.el('read').fire('click');

  assert.match(page.el('status').textContent, /^НЕ ПРАЦЮЄ: читання \(немає відповіді\)/);
  assert.match(page.el('output').textContent, /GitHub не відповів: TypeError: Failed to fetch/);
  assert.equal(page.el('read').disabled, false);
});

test('read: an answer that is not JSON is still shown', async () => {
  const page = load({ answers: [reply(502, '<html>Bad Gateway</html>', 'Bad Gateway')] });

  page.fill();
  await page.el('read').fire('click');

  assert.match(page.el('output').textContent, /HTTP 502 Bad Gateway/);
  assert.match(page.el('output').textContent, /<html>Bad Gateway<\/html>/);
});

test('read: a file too big to come with its content says so', async () => {
  const page = load({
    answers: [reply(200, { type: 'file', encoding: 'none', size: 2000000, sha: 's', content: '' })],
  });

  page.fill();
  await page.el('read').fire('click');

  assert.equal(page.el('status').className, 'error');
  assert.match(page.el('output').textContent, /encoding: none/);
});

test('a missing field: a message, and no request', async () => {
  const page = load();

  await page.el('read').fire('click');
  assert.match(page.el('status').textContent, /введіть ключ/);

  page.fill('T', 'not-a-repo');
  await page.el('write').fire('click');
  assert.match(page.el('status').textContent, /власник\/назва/);

  page.fill('T', 'me/base');
  page.el('readPath').value = ' / ';
  await page.el('read').fire('click');
  assert.match(page.el('status').textContent, /Шлях порожній/);
  assert.equal(page.calls.length, 0);
});

// --- write --------------------------------------------------------------------------------

test('write, a new file: GET says 404, then PUT without sha', async () => {
  const page = load({
    answers: [
      reply(404, NOT_FOUND, 'Not Found'),
      reply(201, { content: { sha: 'new-file-sha' }, commit: { sha: 'commit-1' } }, 'Created'),
    ],
  });

  page.fill();
  page.el('writePath').value = 'test/one.txt';
  await page.el('write').fire('click');

  assert.deepEqual(
    page.calls.map(call => call.method),
    ['GET', 'PUT'],
  );

  const put = page.calls[1];
  const body = JSON.parse(put.body);

  assert.equal(put.url, 'https://api.github.com/repos/me/base/contents/test/one.txt');
  assert.equal(put.headers.Authorization, 'Bearer TOKEN');
  assert.equal(put.headers['Content-Type'], 'application/json');
  assert.deepEqual(Object.keys(body).sort(), ['content', 'message']);
  assert.equal(body.message, 'probe: create test/one.txt');

  const written = Buffer.from(body.content, 'base64').toString('utf8');

  assert.match(written, /^lehre probe\n/);
  assert.ok(written.includes(SAMPLE), 'the Ukrainian and German letters arrive as UTF-8');
  assert.match(page.el('status').textContent, /^ПРАЦЮЄ: створено test\/one\.txt \(відповідь 201\)/);
  assert.match(page.el('output').textContent, /коміт commit-1/);
  assert.match(page.el('output').textContent, /sha файла new-file-sha/);
  assert.equal(page.el('readPath').value, 'test/one.txt', 'the read button now reads it back');
});

test('write, an existing file: PUT carries the sha the GET gave', async () => {
  const page = load({
    answers: [
      fileReply('old text', 'sha-before'),
      reply(200, { content: { sha: 'sha-after' }, commit: { sha: 'commit-2' } }, 'OK'),
    ],
  });

  page.fill();
  page.el('writePath').value = 'test/one.txt';
  await page.el('write').fire('click');

  const body = JSON.parse(page.calls[1].body);

  assert.equal(body.sha, 'sha-before');
  assert.equal(body.message, 'probe: update test/one.txt');
  assert.match(page.el('status').textContent, /^ПРАЦЮЄ: оновлено test\/one\.txt \(відповідь 200\)/);
});

test('write: a refused first look stops there (no PUT)', async () => {
  const page = load({
    answers: [reply(401, { message: 'Bad credentials' }, 'Unauthorized')],
  });

  page.fill();
  await page.el('write').fire('click');

  assert.equal(page.calls.length, 1);
  assert.match(page.el('status').textContent, /^НЕ ПРАЦЮЄ: запис, крок 1 \(401\)/);
  assert.match(page.el('output').textContent, /Bad credentials/);
  assert.match(page.el('output').textContent, /неправильний, прострочений або відкликаний/);
});

test('write: a refused PUT is shown whole', async () => {
  const refusal = { message: 'Resource not accessible by personal access token', status: '403' };
  const page = load({ answers: [reply(404, NOT_FOUND), reply(403, refusal, 'Forbidden')] });

  page.fill();
  await page.el('write').fire('click');

  assert.match(page.el('status').textContent, /^НЕ ПРАЦЮЄ: запис, крок 2 \(403\)/);
  assert.match(page.el('output').textContent, /запис, крок 2: створення/);
  assert.match(page.el('output').textContent, /PUT https:\/\/api\.github\.com\//);
  assert.ok(page.el('output').textContent.includes(JSON.stringify(refusal)));
});

test('write: the path of a folder is refused before any PUT', async () => {
  const page = load({ answers: [reply(200, [{ name: 'a.txt', type: 'file' }])] });

  page.fill();
  page.el('writePath').value = 'test';
  await page.el('write').fire('click');

  assert.equal(page.calls.length, 1);
  assert.match(page.el('status').textContent, /^НЕ ПРАЦЮЄ: «test» — папка, не файл/);
});

// --- the token in the browser -------------------------------------------------------------

test('the token is kept in localStorage and comes back on the next load', async () => {
  const first = load();

  assert.match(first.el('storage').textContent, /ще не збережено/);
  first.el('token').value = 'TOKEN-KEPT';
  first.el('token').fire('input');
  first.el('repo').value = 'me/base';
  first.el('repo').fire('input');

  assert.equal(first.storage.items.get('lehre-probe:token'), 'TOKEN-KEPT');
  assert.match(first.el('storage').textContent, /збережено в цьому браузері 0 дн/);

  const second = load({ storage: first.storage });

  assert.equal(second.el('token').value, 'TOKEN-KEPT');
  assert.equal(second.el('repo').value, 'me/base');
  assert.match(second.el('storage').textContent, /збережено в цьому браузері 0 дн/);

  second.el('forget').fire('click');
  assert.equal(second.el('token').value, '');
  assert.equal(second.storage.items.has('lehre-probe:token'), false);
  assert.match(second.el('storage').textContent, /ще не збережено/);
});

test('the age of the kept token is counted from its first save', () => {
  const items = new Map([
    ['lehre-probe:token', 'T'],
    ['lehre-probe:token-saved-at', String(Date.now() - 9 * 86400000 - 5000)],
  ]);
  const page = load({ storage: storageOf(items) });

  assert.match(page.el('storage').textContent, /збережено в цьому браузері 9 дн/);

  // typing the same token again does not restart the count
  page.el('token').fire('input');
  assert.match(page.el('storage').textContent, /збережено в цьому браузері 9 дн/);
});

test('a browser that refuses storage: the page loads and says so', async () => {
  const page = load({ storage: storageOf(new Map(), true), answers: [fileReply('x')] });

  page.el('token').value = 'T';
  page.el('token').fire('input');
  assert.match(page.el('storage').textContent, /не дав зберегти ключ: .*storage is off/);

  page.el('repo').value = 'me/base';
  await page.el('read').fire('click');
  assert.match(page.el('status').textContent, /^ПРАЦЮЄ: прочитано/);
});

test('the «show the token» box switches the field', () => {
  const page = load();

  page.el('show').checked = true;
  page.el('show').fire('change');
  assert.equal(page.el('token').type, 'text');
  page.el('show').checked = false;
  page.el('show').fire('change');
  assert.equal(page.el('token').type, 'password');
});

// --- one request at a time ----------------------------------------------------------------

test('a second tap while a request runs does nothing', async () => {
  let release;
  const page = load({
    answers: [() => new Promise(resolve => (release = () => resolve(fileReply('x')))), fileReply('y')],
  });

  page.fill();

  const first = page.el('read').fire('click');

  assert.equal(page.el('read').disabled, true);
  assert.equal(page.el('write').disabled, true);

  const second = page.el('read').fire('click');
  const third = page.el('write').fire('click');

  release();
  await Promise.all([first, second, third]);

  assert.equal(page.calls.length, 1);
  assert.equal(page.el('read').disabled, false);
});

test('a request with no answer is given up after the timeout', async () => {
  const page = load({
    timers: 'held',
    answers: [
      ({ signal }) =>
        new Promise((resolve, reject) => {
          signal.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    ],
  });

  page.fill();

  const running = page.el('read').fire('click');

  assert.equal(page.pending.length, 1);
  assert.equal(page.pending[0].ms, 20000);
  page.pending[0].run();
  await running;

  assert.match(page.el('output').textContent, /немає відповіді за 20 секунд/);
  assert.equal(page.el('read').disabled, false);
});

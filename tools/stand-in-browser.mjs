// A stand-in browser for the tests of the page's wiring (test/app.test.mjs, test/quiz-page.test.mjs):
// a document, a storage, and GitHub's answers (the listing, a file by its sha or its path, a new file) over demo/ on disk. No network, no real browser.
// (It lives in tools/: `node --test test/` runs every file of test/ as a test.)

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

const adopt = (parent, nodes) => nodes.forEach(node => typeof node === 'object' && (node.parent = parent));

const element = tag => ({
  tag,
  parent: null,
  className: '',
  attributes: {},
  listeners: {},
  children: [],
  style: {},
  value: '',
  type: '',
  checked: false,
  disabled: false,
  hidden: false,
  setAttribute(name, value) {
    this.attributes[name] = value;

    if (name === 'value' || name === 'type' || name === 'id') {
      this[name] = value;
    }

    if (name === 'checked' || name === 'disabled') {
      this[name] = true;
    }
  },
  addEventListener(name, listener) {
    this.listeners[name] = listener;
  },
  append(...nodes) {
    adopt(this, nodes);
    this.children.push(...nodes);
  },
  after(node) {
    node.remove();
    adopt(this.parent, [node]);
    this.parent.children.splice(this.parent.children.indexOf(this) + 1, 0, node);
  },
  remove() {
    if (this.parent?.children.includes(this)) {
      this.parent.removeChild(this);
    }
  },
  removeChild(node) {
    this.children.splice(this.children.indexOf(node), 1);
  },
  insertBefore(node, next) {
    if (this.children.includes(node)) {
      this.removeChild(node);
    }

    adopt(this, [node]);
    this.children.splice(next ? this.children.indexOf(next) : this.children.length, 0, node);
  },
  classList: { add() {}, remove() {} },
  /** every box is this wide: what the level card counts its place by */
  clientWidth: 300,
  scrollLeft: 0,
  replaceChildren(...nodes) {
    adopt(this, nodes);
    this.children = nodes;
  },
  set textContent(text) {
    this.children = text === '' ? [] : [text];
  },
  get textContent() {
    return textOf(this);
  },
  querySelectorAll: () => [],
  focus() {
    globalThis.document.activeElement = this;
  },
  setSelectionRange() {},
});

export const all = node => (typeof node === 'string' ? [] : [node, ...node.children.flatMap(all)]);
export const textOf = node => (typeof node === 'string' ? node : node.children.map(textOf).join(''));

const answer = (status, body) => ({
  ok: status < 300,
  status,
  headers: { get: () => null },
  text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
});

const shaOf = text => createHash('sha1').update(text).digest('hex');

/**
 * demo/ as a repository: path → text. form «counted» = as it lies, the marks in a book of their own ·
 * «rows» = the older form: each mark in its word's row, the switches in grading.json.
 */
export const demoRepository = form => {
  const folder = path.join(root, 'demo');
  const names = JSON.parse(fs.readFileSync(path.join(folder, 'index.json'), 'utf8'));
  const files = new Map(names.filter(name => name !== 'index.json').map(name => [name, fs.readFileSync(path.join(folder, name), 'utf8')]));

  if (form === 'rows') {
    const of = kind => [...files.keys()].find(name => name.startsWith(`${kind}/`));
    const marks = JSON.parse(files.get(of('marks')));

    for (const name of ['vocabulary.json', 'instructions.json']) {
      files.set(name, JSON.stringify(JSON.parse(files.get(name)).map(row => ({ ...row, mark: marks[row.key] ?? '' }))));
    }

    files.set('grading.json', files.get(of('grading')));
    files.delete(of('grading'));
    files.delete(of('marks'));
  }

  return files;
};

/**
 * Puts the stand-ins into place of the browser's own; returns the test's hands and eyes.
 * @param {{ form?: 'rows' | 'counted' }} [options] the form of the repository (demoRepository)
 */
export const openBrowser = ({ form = 'rows' } = {}) => {
  const rail = element('nav');
  const main = element('main');
  const items = new Map();
  const handlers = {};
  const requests = [];
  /** the repository's files that are not those of demo/: what a test lays there, what the page writes;
   *  null = a file of demo/ that is gone */
  const files = new Map();
  /** network: 'ok' · 'offline' · writing: 'ok' or the status a PUT is answered with · hold: a promise
   *  for the GETs or the PUTs: what is asked now is done now, but its answer arrives when that resolves ·
   *  lost: files the listing names and nobody can read · unnamed: files that are there and the listing, a
   *  little old, does not name yet */
  const github = { network: 'ok', writing: 'ok', hold: { GET: null, PUT: null }, lost: new Set(), unnamed: new Set() };

  globalThis.localStorage = {
    getItem: key => items.get(key) ?? null,
    setItem: (key, value) => items.set(key, String(value)),
    removeItem: key => items.delete(key),
  };
  globalThis.document = {
    createElement: element,
    getElementById: id => ({ rail, main })[id] ?? all(main).find(node => node.id === id) ?? null,
    addEventListener: (name, handler) => {
      handlers[name] = handler;
    },
    documentElement: { dataset: {} },
    activeElement: null,
    visibilityState: 'visible',
    title: '',
  };
  // a movement is over in two frames
  let frames = 0;

  globalThis.requestAnimationFrame = callback => setImmediate(() => callback((frames += 1000)));
  let address = '';

  globalThis.location = {
    get hash() {
      return address;
    },
    set hash(next) {
      const isNew = next !== address;

      address = next;

      if (isNew) {
        setImmediate(() => handlers.hashchange?.());
      }
    },
  };
  globalThis.window = {
    localStorage: globalThis.localStorage,
    addEventListener: (name, handler) => {
      handlers[name] = handler;
    },
    scrollTo: () => {},
  };

  const disk = demoRepository(form);
  /** sha → { name, text } of every text a listing has ever named: git forgets none, an older listing can still be read */
  const texts = new Map();
  /** the repository now: demo/, and over it what a test or the page has put there */
  const repository = () => {
    const now = new Map([...new Map([...disk, ...files])].filter(([, text]) => text !== null));

    now.forEach((text, name) => texts.set(shaOf(text), { name, text }));

    return now;
  };

  const serve = (url, options) => {
    const asked = /^https:\/\/api\.github\.com\/repos\/([^/]+)\/([^/]+)\/(contents|git\/trees|git\/blobs)\/([^?]+)(\?.*)?$/.exec(url);
    const [, owner, , door, rest] = asked ?? [];
    const now = asked ? repository() : null;
    const method = options.method ?? 'GET';
    // a file asked for by its sha stands in the list of requests under its path, the listing as «the listing»
    const name =
      door === 'git/trees'
        ? 'the listing'
        : door === 'git/blobs'
          ? (texts.get(rest)?.name ?? rest)
          : asked
            ? decodeURIComponent(rest)
            : url.replace(/^demo\//, '');

    requests.push({ method, url, name, key: options.headers?.Authorization ?? null, body: options.body });

    if (asked && github.network === 'offline') {
      throw new TypeError('Failed to fetch');
    }

    if (owner === 'other') {
      return answer(401, { message: 'Bad credentials' });
    }

    if (method === 'PUT') {
      if (github.writing !== 'ok') {
        return answer(github.writing, { message: 'refused' });
      }

      if (now.has(name)) {
        return answer(422, { message: 'Invalid request.\n\n"sha" wasn\'t supplied.' });
      }

      const text = Buffer.from(JSON.parse(options.body).content, 'base64').toString('utf8');

      files.set(name, text);

      return answer(201, { content: { sha: shaOf(text) }, commit: { sha: 'commit' } });
    }

    if (door === 'git/trees') {
      const tree = [...now].filter(([one]) => !github.unnamed.has(one)).map(([one, text]) => ({ path: one, type: 'blob', sha: shaOf(text) }));

      return answer(200, { sha: 'tree', tree: [...tree, { path: 'days', type: 'tree', sha: 'x' }], truncated: false });
    }

    if (github.lost.has(name)) {
      return answer(404, { message: 'Not Found' });
    }

    const onDisk = path.join(root, 'demo', name);
    const text = door === 'git/blobs' ? texts.get(rest)?.text : asked ? now.get(name) : fs.existsSync(onDisk) ? fs.readFileSync(onDisk, 'utf8') : undefined;

    if (text === undefined) {
      return answer(404, { message: 'Not Found' });
    }

    const content = Buffer.from(text).toString('base64');

    return answer(200, !asked ? text : { ...(door === 'contents' ? { type: 'file' } : {}), encoding: 'base64', sha: shaOf(text), size: 1, content });
  };

  globalThis.fetch = async (url, options = {}) => {
    const hold = github.hold[options.method ?? 'GET'];
    let outcome;

    try {
      const result = serve(url, options);

      outcome = () => result;
    } catch (error) {
      outcome = () => {
        throw error;
      };
    }

    await hold;

    return outcome();
  };

  const settle = (ms = 30) => new Promise(resolve => setTimeout(resolve, ms));
  const find = label => all(main).find(node => ['button', 'a'].includes(node.tag) && textOf(node) === label);
  const field = id => globalThis.document.getElementById(id);

  return {
    main,
    items,
    handlers,
    requests,
    files,
    github,
    settle,
    go: async hash => {
      globalThis.location.hash = hash;
      await settle();
    },
    find,
    button: label => {
      const found = find(label);

      assert.ok(found, `no «${label}» on the screen: ${textOf(main).slice(0, 200)}`);

      return found;
    },
    field,
    type: (id, text) => {
      field(id).value = text;
      field(id).listeners.input();
    },
    status: () => all(main).filter(node => node.attributes.role === 'status').map(textOf).join(' | '),
  };
};

// A stand-in browser for the tests of the page's wiring (test/app.test.mjs, test/quiz-page.test.mjs):
// a document, a storage, and GitHub's contents API over demo/ on disk. No network, no real browser.
// (It lives in tools/: `node --test test/` runs every file of test/ as a test.)

import assert from 'node:assert/strict';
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

/** Puts the stand-ins into place of the browser's own; returns the test's hands and eyes. */
export const openBrowser = () => {
  const rail = element('nav');
  const main = element('main');
  const items = new Map();
  const handlers = {};
  const requests = [];
  /** the repository's files that are not those of demo/: what a test lays there, what the page writes;
   *  null = a file of demo/ that is gone */
  const files = new Map();
  /** network: 'ok' · 'offline' · writing: 'ok' or the status a PUT is answered with · hold: a promise
   *  for the GETs or the PUTs: what is asked now is done now, but its answer arrives when that resolves */
  const github = { network: 'ok', writing: 'ok', hold: { GET: null, PUT: null } };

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

  /** the names in a folder, those of demo/ and those laid over it: [{ name, type }] */
  const listed = folder => {
    const onDisk = path.join(root, 'demo', folder);
    const names = new Map(
      fs.existsSync(onDisk)
        ? fs.readdirSync(onDisk).filter(name => name !== 'index.json').map(name => [name, 'file'])
        : [],
    );

    for (const [name, text] of files) {
      if (text === null) {
        names.delete(name.slice(folder.length + 1));
      } else if (name.startsWith(`${folder}/`)) {
        const rest = name.slice(folder.length + 1).split('/');

        names.set(rest[0], rest.length > 1 ? 'dir' : 'file');
      }
    }

    // a folder's sha changes with its files, as git's does
    const shaOf = name => [...files.keys()].filter(one => one.startsWith(`${folder}/${name}/`)).sort().join();

    return [...names].map(([name, type]) => ({ name, type, sha: type === 'dir' ? shaOf(name) : 'sha' }));
  };

  const serve = (url, options) => {
    const asked = /^https:\/\/api\.github\.com\/repos\/([^/]+)\/([^/]+)\/contents\/(.+)$/.exec(url);
    const name = asked ? decodeURIComponent(asked[3]) : url.replace(/^demo\//, '');
    const method = options.method ?? 'GET';

    requests.push({ method, url, name, key: options.headers?.Authorization ?? null, body: options.body });

    if (asked && github.network === 'offline') {
      throw new TypeError('Failed to fetch');
    }

    if (asked?.[1] === 'other') {
      return answer(401, { message: 'Bad credentials' });
    }

    if (method === 'PUT') {
      if (github.writing !== 'ok') {
        return answer(github.writing, { message: 'refused' });
      }

      if (typeof files.get(name) === 'string') {
        return answer(422, { message: 'Invalid request.\n\n"sha" wasn\'t supplied.' });
      }

      files.set(name, Buffer.from(JSON.parse(options.body).content, 'base64').toString('utf8'));

      return answer(201, { content: { sha: 'new' }, commit: { sha: 'commit' } });
    }

    const file = path.join(root, 'demo', name);
    const isOnDisk = fs.existsSync(file) && fs.statSync(file).isFile();
    const text = asked && files.has(name) ? files.get(name) : isOnDisk ? fs.readFileSync(file, 'utf8') : null;

    if (text !== null) {
      return answer(
        200,
        asked
          ? { type: 'file', encoding: 'base64', sha: 'sha', size: 1, content: Buffer.from(text).toString('base64') }
          : text,
      );
    }

    const inside = asked ? listed(name) : [];

    return inside.length ? answer(200, inside) : answer(404, { message: 'Not Found' });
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

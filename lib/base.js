// The base as the page holds it, and the two places it can be read from: the private repository
// on GitHub, or a folder beside the page (the example base of invented words).
// One listing names every file with its sha; a load reads the files it needs whose sha is new and keeps
// the rest. Read at a load: vocabulary.json, instructions.json, lektion.json, books/<book>.json (the words
// a book prints), and what the marks come from (lib/mark-source.js): marks/, grading/, chat/, answers/,
// taken/, or in the older form grading.json. Read when it is opened: days/<day>.json, grammar/<book>.md.
// Only vocabulary.json must be there; the rest may come later.
// What this page itself adds: answers/<day>/<quiz>.jsonl; the PC moves it to taken/.

import { bookIdOf, parseBook } from './course.js';
import { GitHubError } from './github.js';
import { filesToCount } from './marks.js';
import { parseWords } from './words.js';

/** @typedef {{ tree: () => Promise<{ path: string, sha: string | null }[]>, readListed: (file: { path: string, sha: string | null }) => Promise<string>, json: (path: string) => Promise<any>, text: (path: string) => Promise<string>, create?: (path: string, text: string, message: string) => Promise<{ sha?: string }> }} Source
 * create: a new file, never over an old one; a source without it only reads (the example base) */

/** @returns {Source} */
export const githubSource = client => ({
  tree: client.tree,
  readListed: client.readListed,
  json: async path => (await client.readJson(path)).value,
  text: async path => (await client.readText(path)).text,
  create: client.create,
});

/**
 * A folder served beside the page. It cannot be listed, so its index.json names its files.
 * @returns {Source}
 */
export const folderSource = (root, fetcher = globalThis.fetch) => {
  const text = async path => {
    let response;

    try {
      response = await fetcher(`${root}/${path}`, { cache: 'no-store' });
    } catch (error) {
      throw new GitHubError('network', String(error), { url: `${root}/${path}` });
    }

    if (!response.ok) {
      throw new GitHubError(
        response.status === 404 ? 'missing' : 'refused',
        `${path}: HTTP ${response.status}`,
        { url: `${root}/${path}`, status: response.status },
      );
    }

    return response.text();
  };
  const json = async path => {
    const body = await text(path);

    try {
      return JSON.parse(body);
    } catch (error) {
      throw new GitHubError('unreadable', `${path} is not JSON: ${error.message}`, { path });
    }
  };

  return {
    text,
    json,
    // no sha: such a folder is read anew each time
    tree: async () => (await json('index.json')).map(path => ({ path, sha: null })),
    readListed: ({ path }) => text(path),
  };
};

const unreadable = message => new GitHubError('unreadable', message);

const parsed = (files, path, fallback) => {
  const text = files[path]?.text;

  if (typeof text !== 'string') {
    return fallback;
  }

  try {
    return JSON.parse(text);
  } catch (error) {
    throw unreadable(`${path} is not JSON: ${error.message}`);
  }
};

const checked = (parse, ...args) => {
  try {
    return parse(...args);
  } catch (error) {
    throw unreadable(error.message);
  }
};

const WORDS = 'vocabulary.json';
const ALWAYS = /^(vocabulary|instructions|lektion|grading)\.json$|^books\/[^/]+\.json$/;
const ANSWERS = /^(answers|taken)\/[^/]+\/[^/]+\.jsonl$/;
/** the files only their names of which a load needs: they are read when he opens them */
const OPENED = /^(days|grammar|grammar-draft)\/[^/]+$/;

/** What the marks come from: with a book of marks the files it must be counted with, else every answer there is. */
const marksFiles = paths =>
  new Set(paths.some(path => path.startsWith('marks/')) ? filesToCount(paths) : paths.filter(path => ANSWERS.test(path)));

/** A failure that says nothing about the file itself: the whole load stops and says why. */
const ABOUT_THE_WAY = ['network', 'timeout', 'limit', 'unauthorized', 'forbidden', 'server'];

/**
 * The books' lists: { books: [{ id, lektionen }], booksProblem }. A list that is there and cannot be used
 * is said, and all the rest still shows: the page does not stand or fall with it.
 */
const booksOf = files => {
  const read = Object.keys(files)
    .filter(path => path.startsWith('books/') && bookIdOf(path.slice('books/'.length)))
    .sort()
    .map(path => {
      try {
        return { id: bookIdOf(path.slice('books/'.length)), lektionen: parseBook(parsed(files, path), path) };
      } catch (error) {
        return error;
      }
    });

  return {
    books: read.filter(one => !(one instanceof Error)),
    booksProblem: read.filter(one => one instanceof Error).map(one => one.message).join('\n') || null,
  };
};

const DAY_FILE = /^\d{4}-\d{2}-\d{2}\.json$/;

/**
 * The base the screens are drawn from, out of its files: the same for a load and for the kept copy.
 * isCounted = the word rows carry no mark: it is counted (lib/mark-source.js). Never guessed from marks/:
 * rows without a mark and no book of marks are an error there, not a list of new words.
 * @param {{ paths: string[], files: Record<string, { sha: string | null, text: string | null }> }} kept
 */
export const baseOf = ({ paths, files }) => {
  const vocabulary = parsed(files, WORDS);
  const lektion = parsed(files, 'lektion.json', { v: 1, words: {} });
  const isCounted = Array.isArray(vocabulary) && vocabulary.length > 0 && vocabulary.every(row => row && row.mark === undefined);

  if (!lektion || typeof lektion !== 'object' || typeof lektion.words !== 'object' || !lektion.words) {
    throw unreadable('lektion.json: no «words»');
  }

  const inFolder = folder =>
    paths.filter(path => path.startsWith(`${folder}/`)).map(path => path.slice(folder.length + 1));

  return {
    paths,
    files,
    isCounted,
    words: checked(parseWords, vocabulary, WORDS, isCounted),
    instructions: checked(parseWords, parsed(files, 'instructions.json', []), 'instructions.json', isCounted),
    lektion,
    ...booksOf(files),
    /** the newest day first */
    days: inFolder('days').filter(name => DAY_FILE.test(name)).sort().reverse(),
    grammar: inFolder('grammar').filter(name => name.endsWith('.md')).sort(),
    /** the books of grammar-draft/: written, not checked by a teacher yet */
    grammarDraft: inFolder('grammar-draft').filter(name => name.endsWith('.md')).sort(),
  };
};

/**
 * Reads the base: one listing, then the files it needs that are new since `before`.
 * @param {Source} source
 * @param {{ files?: Record<string, { sha: string | null, text: string | null }> } | null} [before] what an earlier load gave
 */
export const loadBase = async (source, before = null) => {
  const listed = await source.tree();
  const marks = marksFiles(listed.map(({ path }) => path));
  const wanted = listed.filter(({ path }) => ALWAYS.test(path) || marks.has(path));

  if (!wanted.some(({ path }) => path === WORDS)) {
    throw new GitHubError('missing', `${WORDS} is not in the repository`, { path: WORDS });
  }

  // one sha is one text, wherever it lies: an answer file the PC has moved to taken/ is known too
  const known = new Map(Object.values(before?.files ?? {}).filter(({ text }) => typeof text === 'string').map(one => [one.sha, one]));
  const read = async file => {
    const kept = file.sha && known.get(file.sha);

    if (kept) {
      return kept;
    }

    try {
      return { sha: file.sha, text: await source.readListed(file) };
    } catch (error) {
      if (!marks.has(file.path) || ABOUT_THE_WAY.includes(error?.kind)) {
        throw error;
      }

      // listed and not to be had: the count says so by its name, it never goes on without the file
      return { sha: null, text: null };
    }
  };
  const files = Object.fromEntries(await Promise.all(wanted.map(async file => [file.path, await read(file)])));

  const isKept = path => OPENED.test(path) || ANSWERS.test(path) || path in files;

  return baseOf({ paths: listed.map(({ path }) => path).filter(isKept), files });
};

/** The listing names this answer file: where the page wrote it, or in taken/, where the PC moves it. */
export const isListed = ({ paths }, path) => paths.includes(path) || paths.includes(path.replace(/^answers/, 'taken'));

/** The base with a file this page has just written: what the next listing will name. */
export const withFile = (base, path, file) => ({
  ...base,
  paths: base.paths.includes(path) ? base.paths : [...base.paths, path],
  files: { ...base.files, [path]: file },
});

/** The keys of one day file (days/2031-03-09.json). */
export const loadDay = async (source, name) => {
  const keys = await source.json(`days/${name}`);

  if (!Array.isArray(keys) || keys.some(key => typeof key !== 'string')) {
    throw unreadable(`days/${name}: not a list of keys`);
  }

  return keys;
};

export const loadGrammar = (source, name, draft = false) =>
  source.text(`${draft ? 'grammar-draft' : 'grammar'}/${name}`);

// --- the copy kept in the browser ---------------------------------------------------------

const CACHE_KEY = 'lehre:base';
/** 3 = the files themselves, each with its sha; a copy of an older form is not read */
const CACHE_VERSION = 3;

/** Keeps the base for the next visit and for a visit with no network. A full storage is no failure. */
export const saveCache = (storage, { paths, files }) => {
  try {
    storage.setItem(CACHE_KEY, JSON.stringify({ v: CACHE_VERSION, paths, files }));

    return true;
  } catch (error) {
    return false;
  }
};

/** The kept base, or null: none kept, storage refused, or a copy of another form. */
export const readCache = storage => {
  try {
    const kept = JSON.parse(storage.getItem(CACHE_KEY) ?? 'null');

    return kept?.v === CACHE_VERSION ? baseOf(kept) : null;
  } catch (error) {
    return null;
  }
};

export const dropCache = storage => {
  try {
    storage.removeItem(CACHE_KEY);
  } catch (error) {
    // nothing kept, nothing to drop
  }
};

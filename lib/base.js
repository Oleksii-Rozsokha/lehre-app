// The base as the page holds it, and the two places it can be read from: the private repository
// on GitHub, or a folder beside the page (the example base of invented words).
// The files and their forms: vocabulary.json, instructions.json, lektion.json, days/<day>.json,
// grammar/<book>.md. Only vocabulary.json must be there; the rest may come later.

import { GitHubError } from './github.js';
import { parseWords } from './words.js';

/** @typedef {{ json: (path: string) => Promise<any>, text: (path: string) => Promise<string>, names: (folder: string) => Promise<string[]> }} Source */

/** @returns {Source} */
export const githubSource = client => ({
  json: async path => (await client.readJson(path)).value,
  text: async path => (await client.readText(path)).text,
  names: async folder =>
    (await client.list(folder)).filter(item => item.type === 'file').map(item => item.name),
});

/**
 * A folder served beside the page. It cannot be listed, so each of its folders carries an
 * index.json: the names of its files.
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
    names: async folder => {
      try {
        return await json(`${folder}/index.json`);
      } catch (error) {
        if (error.kind === 'missing') {
          return [];
        }

        throw error;
      }
    },
  };
};

/** A file that may not be there yet gives `fallback`; any other failure stays a failure. */
const optional = async (reading, fallback) => {
  try {
    return await reading;
  } catch (error) {
    if (error instanceof GitHubError && error.kind === 'missing') {
      return fallback;
    }

    throw error;
  }
};

const unreadable = message => new GitHubError('unreadable', message);

const checked = (parse, raw, name) => {
  try {
    return parse(raw, name);
  } catch (error) {
    throw unreadable(error.message);
  }
};

const DAY_FILE = /^\d{4}-\d{2}-\d{2}\.json$/;

/**
 * Everything the first screen needs, read at once. The day files and the grammar texts are read
 * when he opens them (loadDay, loadGrammar).
 * @param {Source} source
 */
export const loadBase = async source => {
  const [vocabulary, instructions, lektion, days, grammar, drafts] = await Promise.all([
    source.json('vocabulary.json'),
    optional(source.json('instructions.json'), []),
    optional(source.json('lektion.json'), { v: 1, words: {} }),
    source.names('days'),
    source.names('grammar'),
    source.names('grammar-draft'),
  ]);

  if (!lektion || typeof lektion !== 'object' || typeof lektion.words !== 'object' || !lektion.words) {
    throw unreadable('lektion.json: no «words»');
  }

  return {
    words: checked(parseWords, vocabulary, 'vocabulary.json'),
    instructions: checked(parseWords, instructions, 'instructions.json'),
    lektion,
    /** the newest day first */
    days: days.filter(name => DAY_FILE.test(name)).sort().reverse(),
    grammar: grammar.filter(name => name.endsWith('.md')).sort(),
    /** the books of grammar-draft/: written, not checked by a teacher yet */
    grammarDraft: drafts.filter(name => name.endsWith('.md')).sort(),
  };
};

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

/** Keeps the base for the next visit and for a visit with no network. A full storage is no failure. */
export const saveCache = (storage, base) => {
  try {
    storage.setItem(CACHE_KEY, JSON.stringify({ v: 1, base }));

    return true;
  } catch (error) {
    return false;
  }
};

/** The kept base, or null: none kept, storage refused, or a copy of another form. */
export const readCache = storage => {
  try {
    const kept = JSON.parse(storage.getItem(CACHE_KEY) ?? 'null');

    if (kept?.v !== 1 || !Array.isArray(kept.base?.words)) {
      return null;
    }

    return kept.base;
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

// The page's one door to GitHub: the contents API of ONE repository, with his token.
// No DOM here: the same module runs in the browser and under `node --test`.
// What GitHub really answers (the codes below) is from memory until the probe page has shown it.

const API = 'https://api.github.com';

/**
 * Why a request failed, as the page needs it to choose a screen:
 * network (no answer) · timeout · unauthorized (401: the token is wrong, expired or revoked) ·
 * forbidden (403: the token may not do this) · limit (403 with no requests left) ·
 * missing (404: no such file, or no access to the repository) · conflict (409) ·
 * exists (422 on a create: the file may be there already, only reading it tells) · refused (another 4xx) · server (5xx) ·
 * unreadable (the answer is not what was asked for: a folder, a file over 1 MB, broken JSON).
 */
export class GitHubError extends Error {
  constructor(kind, message, detail = {}) {
    super(message);
    this.name = 'GitHubError';
    this.kind = kind;
    /** method, url, status and the whole body GitHub sent: shown to him, nothing cut */
    this.detail = detail;
  }
}

/** Text → base64 of its UTF-8 bytes (btoa alone breaks on «ä» and on Cyrillic). */
export const toBase64 = text => {
  let binary = '';

  for (const byte of new TextEncoder().encode(text)) {
    binary += String.fromCharCode(byte);
  }

  return btoa(binary);
};

/** GitHub's base64 (with line breaks) → text, read as UTF-8. */
export const fromBase64 = encoded => {
  const binary = atob(encoded.replace(/\s+/g, ''));
  const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));

  return new TextDecoder('utf-8').decode(bytes);
};

/** «owner/repo», or the repository's address pasted whole; null when it is neither. */
export const parseRepo = text => {
  const found = /^(?:https?:\/\/github\.com\/)?([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/.exec(
    String(text).trim(),
  );

  return found ? { owner: found[1], repo: found[2] } : null;
};

export const cleanPath = path => String(path).trim().split('/').filter(Boolean).join('/');

export const contentsUrl = ({ owner, repo }, path) =>
  `${API}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/` +
  cleanPath(path).split('/').map(encodeURIComponent).join('/');

const kindOf = (status, left, method) => {
  if (status === 401) {
    return 'unauthorized';
  }

  if (status === 403) {
    return left === '0' ? 'limit' : 'forbidden';
  }

  if (status === 404) {
    return 'missing';
  }

  if (status === 409) {
    return 'conflict';
  }

  // a PUT without sha on a file that is there. GitHub's text for it is not promised anywhere («Validation
  // failed»), so the words are not read: whoever creates a file looks whether it is there (lib/answers.js)
  if (status === 422 && method === 'PUT') {
    return 'exists';
  }

  return status >= 500 ? 'server' : 'refused';
};

/**
 * @param {{ token: string, owner: string, repo: string, fetch?: typeof fetch, timeoutMs?: number }} options
 */
export const createClient = ({
  token,
  owner,
  repo,
  fetch: fetcher = globalThis.fetch,
  timeoutMs = 20000,
}) => {
  /** One request; resolves with the parsed JSON body, rejects with a GitHubError. */
  const call = async (method, path, body) => {
    const url = contentsUrl({ owner, repo }, path);
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), timeoutMs);
    let response;
    let text;

    try {
      response = await fetcher(url, {
        method,
        // GitHub lets a browser cache a GET for a minute: a read right after a write would be old
        cache: 'no-store',
        signal: abort.signal,
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${token}`,
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      text = await response.text();
    } catch (error) {
      throw abort.signal.aborted
        ? new GitHubError('timeout', `no answer in ${timeoutMs / 1000} seconds`, { method, url })
        : new GitHubError('network', String(error), { method, url });
    } finally {
      clearTimeout(timer);
    }

    const detail = { method, url, status: response.status, body: text };

    if (!response.ok) {
      const left = response.headers.get('x-ratelimit-remaining');

      throw new GitHubError(
        kindOf(response.status, left, method),
        `${method} ${cleanPath(path)}: HTTP ${response.status}`,
        detail,
      );
    }

    try {
      return JSON.parse(text);
    } catch (error) {
      throw new GitHubError('unreadable', `${method} ${cleanPath(path)}: the answer is not JSON`, detail);
    }
  };

  /** A file's text with its sha. A folder or a file over 1 MB → `unreadable`. */
  const readText = async path => {
    const file = await call('GET', path);

    if (Array.isArray(file) || !file || file.type !== 'file' || file.encoding !== 'base64') {
      throw new GitHubError(
        'unreadable',
        `${cleanPath(path)} is not a file this page can read (a folder, or over 1 MB)`,
        { method: 'GET', path: cleanPath(path) },
      );
    }

    return { text: fromBase64(file.content), sha: file.sha, size: file.size };
  };

  return {
    readText,

    /** A file as JSON; text that does not parse → `unreadable`, with the parser's own words. */
    readJson: async path => {
      const { text, sha } = await readText(path);

      try {
        return { value: JSON.parse(text), sha };
      } catch (error) {
        throw new GitHubError('unreadable', `${cleanPath(path)} is not JSON: ${error.message}`, {
          method: 'GET',
          path: cleanPath(path),
        });
      }
    },

    /** The names in a folder; a folder that is not there yet is empty (`answers/` before the first quiz). */
    list: async path => {
      let items;

      try {
        items = await call('GET', path);
      } catch (error) {
        if (error instanceof GitHubError && error.kind === 'missing') {
          return [];
        }

        throw error;
      }

      if (!Array.isArray(items)) {
        throw new GitHubError('unreadable', `${cleanPath(path)} is a file, not a folder`, {
          method: 'GET',
          path: cleanPath(path),
        });
      }

      return items.map(({ name, type, sha, size }) => ({ name, type, sha, size }));
    },

    /**
     * A NEW file (the phone only adds: base-contract §2). No sha is sent, so a file that is
     * already there is never overwritten: GitHub refuses and the error's kind is `exists`.
     */
    create: async (path, text, message) => {
      const answer = await call('PUT', path, { message, content: toBase64(text) });

      return { sha: answer?.content?.sha, commit: answer?.commit?.sha };
    },
  };
};

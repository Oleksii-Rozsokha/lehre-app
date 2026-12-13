// The places where run-mutants.mjs breaks the page: [the text as it stands, what replaces it].

export const MUTANTS = {
  'no-sha': ['...(sha ? { sha } : {}),', ''],
  'ascii-base64': ['return btoa(binary);', 'return btoa(text);'],
  'latin1-decode': ["return new TextDecoder('utf-8').decode(bytes);", 'return binary;'],
  'no-auth': ['Authorization: `Bearer ${token}`,', ''],
  'cached-get': ["cache: 'no-store',", ''],
  'raw-path': [
    "cleanPath(path).split('/').map(encodeURIComponent).join('/')",
    'cleanPath(path)',
  ],
  'cut-error': [
    "lines.push('GitHub відповів:', result.text || '(порожня відповідь)');",
    "lines.push('GitHub відповів:');",
  ],
  'no-save': ['const failure = store(KEYS.token, token);', 'const failure = null;'],
  'no-guard': ['busy = true;', 'busy = false;'],
  'put-after-401': ['} else if (before.status !== 404) {', '} else if (false) {'],
  'sha-on-create': ['let sha;', "let sha = 'x';"],
  'no-timeout': ['setTimeout(() => abort.abort(), TIMEOUT_MS)', 'setTimeout(() => {}, TIMEOUT_MS)'],
};

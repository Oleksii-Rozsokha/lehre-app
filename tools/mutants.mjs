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

// The same for lib/ and js/: [file, the text as it stands, what replaces it]. run-mutants.mjs
// applies each to a copy of this folder and runs every test there.
export const LIB_MUTANTS = {
  'queue-asks-twice': ['lib/words.js', "word.mark === '' && !sent.has(word.key)", "word.mark === ''"],
  'missed-is-learning': ['lib/words.js', "words.filter(word => word.mark === '✗')", "words.filter(word => word.mark === '✓')"],
  'counts-all-known': ['lib/words.js', 'sum[stateOf(word.mark)] += 1;', 'sum.known += 1;'],
  'no-last-shelf': ['lib/words.js', 'if (homes.length === 0) {', 'if (false) {'],
  'lektion-by-letters': ['lib/words.js', 'x[0] - y[0] || x[1] - y[1] || x[2] - y[2] || a.localeCompare(b)', 'a.localeCompare(b)'],
  'day-keeps-gone': ['lib/words.js', 'keys.map(key => byKey.get(key)).filter(Boolean)', 'keys.map(key => byKey.get(key))'],
  'search-strict-umlaut': ['lib/words.js', ".replace(/ö/g, 'o')", ''],
  'search-german-only': ['lib/words.js', ' || fold(word.uk).includes(wanted)', ''],
  'twice-allowed': ['lib/words.js', 'if (seen.has(row.key)) {', 'if (false) {'],
  'any-mark': ['lib/words.js', 'if (!MARKS.includes(row.mark)) {', 'if (false) {'],
  'table-without-split': ['lib/markdown.js', "if (TABLE_ROW.test(line) && TABLE_SPLIT.test(lines[at + 1] ?? '')) {", 'if (TABLE_ROW.test(line)) {'],
  'item-loses-its-tail': ['lib/markdown.js', 'items[items.length - 1] += ` ${lines[at].trim()}`;', ''],
  'rule-stays-in-topic': ["lib/markdown.js", "while (topic.blocks.at(-1)?.type === 'rule') {", 'while (false) {'],
  'never-bold': ['lib/markdown.js', 'bold: index % 2 === 1', 'bold: false'],
  'windows-lines': ['lib/markdown.js', "text.replace(/\\r\\n?/g, '\\n')", 'text'],
  'limit-is-forbidden': ['lib/github.js', "left === '0' ? 'limit' : 'forbidden'", "'forbidden'"],
  'missing-folder-throws': ['lib/github.js', "if (error instanceof GitHubError && error.kind === 'missing') {", 'if (false) {'],
  'create-overwrites': ['lib/github.js', '{ message, content: toBase64(text) }', "{ message, content: toBase64(text), sha: 'x' }"],
  'lib-cached-get': ['lib/github.js', "cache: 'no-store',", ''],
  'lib-no-auth': ['lib/github.js', 'Authorization: `Bearer ${token}`,', ''],
  'server-is-refused': ['lib/github.js', "return status >= 500 ? 'server' : 'refused';", "return 'refused';"],
  'exists-unknown': ['lib/github.js', "if (status === 422 && method === 'PUT' && /\\bsha\\b/i.test(body)) {", 'if (false) {'],
  'lib-no-timeout': ['lib/github.js', 'setTimeout(() => abort.abort(), timeoutMs)', 'setTimeout(() => {}, timeoutMs)'],
  'latin1-file': ['lib/github.js', "return new TextDecoder('utf-8').decode(bytes);", 'return binary;'],
  'any-failure-is-optional': ['lib/base.js', "if (error instanceof GitHubError && error.kind === 'missing') {", 'if (true) {'],
  'oldest-day-first': ['lib/base.js', '.sort().reverse()', '.sort()'],
  'foreign-copy-taken': ['lib/base.js', 'kept?.v !== 1 || ', ''],
  'index-is-a-day': ['lib/base.js', 'days.filter(name => DAY_FILE.test(name))', 'days'],
  'h-one-level': ['js/ui.js', 'children.flat(Infinity)', 'children.flat()'],
  'h-keeps-null': ['js/ui.js', 'child !== null && ', ''],
  'bar-of-nothing': ['js/ui.js', '.filter(state => sum[state] > 0)', ''],
};

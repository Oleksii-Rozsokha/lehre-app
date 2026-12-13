// The grammar files are Markdown (grammar/a2-1.md: headings, rules, tables, bold, a few lists,
// example pairs on two lines). This reads exactly that much into a tree of blocks; the page builds
// the elements from the tree with textContent, so no text of a file is ever run as HTML.
// Anything this reader does not know stays visible as plain text: nothing is dropped.

/**
 * @typedef {{ text: string, bold: boolean }} Span
 * @typedef {{ type: 'heading', level: number, spans: Span[] }
 *   | { type: 'rule' }
 *   | { type: 'paragraph', lines: Span[][] }
 *   | { type: 'list', items: Span[][] }
 *   | { type: 'table', head: Span[][], rows: Span[][][] }} Block
 */

/** «a **b** c» → a, b (bold), c. A «**» with no partner stays as it is. */
export const spansOf = text => {
  const parts = text.split('**');

  // an odd count of parts = every «**» has its partner; else the last one stays as text
  if (parts.length % 2 === 0) {
    const tail = parts.pop();

    parts[parts.length - 1] += `**${tail}`;
  }

  return parts.map((part, index) => ({ text: part, bold: index % 2 === 1 })).filter(span => span.text);
};

const HEADING = /^(#{1,6})\s+(.*)$/;
const RULE = /^-{3,}\s*$/;
const ITEM = /^[-*]\s+(.*)$/;
const TABLE_ROW = /^\|.*\|\s*$/;
const TABLE_SPLIT = /^\|(\s*:?-{3,}:?\s*\|)+\s*$/;

/** «| a | b |» → [a, b] */
const cellsOf = line =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map(cell => spansOf(cell.trim()));

/**
 * @param {string} text
 * @returns {Block[]}
 */
export const parseMarkdown = text => {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const blocks = [];
  let at = 0;

  while (at < lines.length) {
    const line = lines[at];

    if (!line.trim()) {
      at += 1;
      continue;
    }

    const heading = HEADING.exec(line);

    if (heading) {
      blocks.push({ type: 'heading', level: heading[1].length, spans: spansOf(heading[2].trim()) });
      at += 1;
      continue;
    }

    if (RULE.test(line)) {
      blocks.push({ type: 'rule' });
      at += 1;
      continue;
    }

    // a table: a row, the «|---|» line, then rows to the first line that is none
    if (TABLE_ROW.test(line) && TABLE_SPLIT.test(lines[at + 1] ?? '')) {
      const rows = [];

      at += 2;

      while (at < lines.length && TABLE_ROW.test(lines[at])) {
        rows.push(cellsOf(lines[at]));
        at += 1;
      }

      blocks.push({ type: 'table', head: cellsOf(line), rows });
      continue;
    }

    if (ITEM.test(line)) {
      const items = [];

      while (at < lines.length && lines[at].trim()) {
        const item = ITEM.exec(lines[at]);

        if (item) {
          items.push(item[1].trim());
        } else if (/^\s+\S/.test(lines[at])) {
          // an item's text carried on to the next line
          items[items.length - 1] += ` ${lines[at].trim()}`;
        } else {
          break;
        }

        at += 1;
      }

      blocks.push({ type: 'list', items: items.map(spansOf) });
      continue;
    }

    // a paragraph keeps its lines apart: an example is a German line with the Ukrainian under it
    const paragraph = [];

    while (
      at < lines.length &&
      lines[at].trim() &&
      !HEADING.test(lines[at]) &&
      !RULE.test(lines[at]) &&
      !ITEM.test(lines[at]) &&
      !(TABLE_ROW.test(lines[at]) && TABLE_SPLIT.test(lines[at + 1] ?? ''))
    ) {
      paragraph.push(spansOf(lines[at].trim()));
      at += 1;
    }

    blocks.push({ type: 'paragraph', lines: paragraph });
  }

  return blocks;
};

/** The file cut at its «## » headings: one topic each (the title's spans, then its blocks). */
export const topicsOf = blocks => {
  const topics = [];

  for (const block of blocks) {
    if (block.type === 'heading' && block.level === 2) {
      topics.push({ title: block.spans.map(span => span.text).join(''), blocks: [] });
    } else if (topics.length) {
      topics[topics.length - 1].blocks.push(block);
    }
  }

  // a rule that only closes a topic is not part of it
  for (const topic of topics) {
    while (topic.blocks.at(-1)?.type === 'rule') {
      topic.blocks.pop();
    }
  }

  return topics;
};

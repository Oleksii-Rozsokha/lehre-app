// The element builder of js/ui.js, on a stand-in document (no browser here).

import assert from 'node:assert/strict';
import test from 'node:test';

const element = tag => ({
  tag,
  className: '',
  attributes: {},
  listeners: {},
  children: [],
  style: {},
  setAttribute(name, value) {
    this.attributes[name] = value;
  },
  addEventListener(name, listener) {
    this.listeners[name] = listener;
  },
  append(...nodes) {
    this.children.push(...nodes);
  },
});

globalThis.document = { createElement: element };

const { h, markPill, stateTile } = await import('../js/ui.js');

/** every text and element under a node, in order */
const flat = node => (typeof node === 'string' ? [node] : [node.tag, ...node.children.flatMap(flat)]);

test('h: children may be nested lists; null, undefined and false are left out; a text stays a text', () => {
  const node = h('div', { class: 'row', id: 'x', hidden: true, title: null, onclick: () => 'clicked' }, 'a', [
    h('b', {}, 'b'),
    [h('i', {}, 'c'), null, [false, 'd']],
  ], undefined);

  assert.deepEqual(flat(node), ['div', 'a', 'b', 'b', 'i', 'c', 'd']);
  assert.equal(node.className, 'row');
  assert.deepEqual(node.attributes, { id: 'x', hidden: '' });
  assert.equal(node.listeners.click(), 'clicked');
  // a text of the base can never become an element: it is appended as a string
  assert.deepEqual(h('p', {}, '<img src=x onerror=alert(1)>').children, ['<img src=x onerror=alert(1)>']);
});

test('markPill: a sign and a spoken name for every mark', () => {
  const pills = ['✓✓✓', '✓✓', '✓', '✗', ''].map(mark => markPill({ mark }));

  assert.deepEqual(pills.map(pill => pill.children[0]), ['●●●', '●●○', '●○○', '✗', '○○○']);
  assert.deepEqual(
    pills.map(pill => pill.className),
    ['mark mark--known', 'mark mark--learning', 'mark mark--learning', 'mark mark--missed', 'mark mark--fresh'],
  );
  assert.ok(pills.every(pill => pill.attributes['aria-label']));

  const unmet = markPill({ mark: '', isNew: true });

  assert.deepEqual([unmet.className, unmet.children[0]], ['mark mark--unmet', 'neu']);
});

test('stateTile: the bar has a part for every state that has words; the chips carry the counts', () => {
  const picked = [];
  const tile = stateTile(
    { total: 10, known: 2, learning: 0, missed: 5, fresh: 3 },
    { caption: 'Wörter', picked: 'missed', onPick: state => picked.push(state) },
  );
  const [head, bar, chips] = tile.children;

  assert.deepEqual(flat(head), ['div', 'span', '10', 'span', 'Wörter']);
  assert.deepEqual(
    bar.children.map(part => [part.className, part.style.flex]),
    [
      ['state__part state__part--known', '2 1 0'],
      ['state__part state__part--missed', '5 1 0'],
      ['state__part state__part--fresh', '3 1 0'],
    ],
  );
  assert.deepEqual(
    chips.children.map(chip => chip.children.at(-1)),
    ['Alle 10', 'Kann ich 2', 'Lerne ich 0', 'Fehler 5', 'Ohne Note 3'],
  );
  assert.deepEqual(
    chips.children.map(chip => chip.attributes['aria-pressed']),
    ['false', 'false', 'false', 'true', 'false'],
  );
  chips.children[4].listeners.click();
  assert.deepEqual(picked, ['fresh']);
  // the book's words he has not met: a fifth part and a fifth chip, only where there are any
  const withUnmet = stateTile({ total: 3, known: 0, learning: 0, missed: 0, fresh: 1, unmet: 2 }, { caption: 'x', onPick: () => {} });

  assert.equal(withUnmet.children[1].children.at(-1).className, 'state__part state__part--unmet');
  assert.equal(withUnmet.children[2].children.at(-1).children.at(-1), 'Neu 2');
  // no words at all: no bar (a bar of nothing would be an empty gap)
  assert.equal(stateTile({ total: 0, known: 0, learning: 0, missed: 0, fresh: 0 }, { caption: 'x' }).children.length, 2);
});

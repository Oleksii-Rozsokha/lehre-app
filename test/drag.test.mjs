// Rows and lists dragged with the mouse (js/drag.js), on a stand-in document.

import assert from 'node:assert/strict';
import test from 'node:test';

import { listenForDrags } from '../js/drag.js';

const open = () => {
  const handlers = {};
  const drops = [];
  const doc = { addEventListener: (name, handler) => (handlers[name] = handler) };
  const row = (name, more = {}) => {
    const classes = new Set([name]);

    return {
      scrollLeft: 100,
      scrollTop: 100,
      classes,
      classList: { contains: one => classes.has(one), add: one => classes.add(one), remove: one => classes.delete(one) },
      ...more,
    };
  };
  const event = (more = {}) => ({
    button: 0,
    clientX: 0,
    clientY: 0,
    stopped: 0,
    preventDefault() {
      this.stopped += 1;
    },
    stopPropagation() {},
    ...more,
  });

  listenForDrags(doc, (one, shift) => drops.push([one, shift, one.classes.has('is-dragged')]));

  return { handlers, drops, row, event, on: one => ({ closest: () => one }) };
};

test('a row follows the mouse; the click that ends the drag picks nothing, the next one does', async () => {
  const { handlers, drops, row, event, on } = open();
  const books = row('drag-x');

  handlers.mousedown(event({ target: on(books), clientX: 50 }));
  handlers.mousemove(event({ clientX: 10 }));
  assert.equal(books.scrollLeft, 140);
  assert.equal(books.classes.has('is-dragged'), true);
  handlers.mouseup(event({ clientX: -20 }));
  assert.deepEqual(drops, [[books, -70, true]], 'told before the snapping is back');
  assert.equal(books.classes.has('is-dragged'), false);

  const click = event();

  handlers.click(click);
  assert.equal(click.stopped, 1);

  const second = event();

  handlers.click(second);
  assert.equal(second.stopped, 0);

  // a drag let go outside the window's buttons: no click comes, and a later one is not lost
  handlers.mousedown(event({ target: on(books), clientX: 50 }));
  handlers.mousemove(event({ clientX: 10 }));
  handlers.mouseup(event({ clientX: 10 }));
  await new Promise(resolve => setTimeout(resolve, 5));

  const later = event();

  handlers.click(later);
  assert.equal(later.stopped, 0);

  // the button is up: the mouse moves alone
  handlers.mousemove(event({ clientX: 500 }));
  assert.equal(books.scrollLeft, 180);
});

test('an unsteady click is a click; another button and another place drag nothing', () => {
  const { handlers, drops, row, event, on } = open();
  const books = row('drag-x');

  handlers.mousedown(event({ target: on(books), clientX: 50 }));
  handlers.mousemove(event({ clientX: 55 }));
  handlers.mouseup(event({ clientX: 55 }));

  const click = event();

  handlers.click(click);
  assert.deepEqual([books.scrollLeft, click.stopped, drops.length], [100, 0, 0]);

  handlers.mousedown(event({ target: on(books), clientX: 50, button: 2 }));
  handlers.mousemove(event({ clientX: 10 }));
  handlers.mousedown(event({ target: on(null), clientX: 50 }));
  handlers.mousemove(event({ clientX: 10 }));
  assert.equal(books.scrollLeft, 100);
});

test('a list goes up and down; a link in a row is not carried off as a link', () => {
  const { handlers, row, event, on } = open();
  const list = row('drag-y');

  handlers.mousedown(event({ target: on(list), clientX: 50, clientY: 50 }));
  handlers.mousemove(event({ clientX: 10, clientY: 20 }));
  assert.deepEqual([list.scrollTop, list.scrollLeft], [130, 100]);

  const inside = event({ target: on(list) });
  const outside = event({ target: on(null) });

  handlers.dragstart(inside);
  handlers.dragstart(outside);
  assert.deepEqual([inside.stopped, outside.stopped], [1, 0]);
});

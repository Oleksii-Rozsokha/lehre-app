// Rows that go sideways, and lists that scroll inside themselves, dragged with the mouse. A finger
// needs nothing: the browser scrolls them itself. One set of listeners for the whole page.

/** a movement shorter than this is a click with an unsteady hand */
const START_PX = 5;

/** the rows (.drag-x) and the lists (.drag-y) this holds for */
const ROWS = '.drag-x, .drag-y';

/**
 * @param {Document} doc
 * @param {(row: HTMLElement, shift: number) => void} onDrop a row was let go after a drag of `shift` px
 *   to the right (a card that snaps decides by it where it goes)
 */
export const listenForDrags = (doc, onDrop = () => {}) => {
  /** { row, isDown (the list goes up and down), from (pointer), scroll (the row's), moved } */
  let drag = null;
  /** the click that ends a drag is on its way */
  let isClickDropped = false;

  const placeOf = event => (drag.isDown ? event.clientY : event.clientX);

  doc.addEventListener('mousedown', event => {
    const row = event.button === 0 ? event.target?.closest?.(ROWS) : null;

    isClickDropped = false;
    drag = null;

    if (row) {
      const isDown = row.classList.contains('drag-y');

      drag = { row, isDown, from: 0, scroll: isDown ? row.scrollTop : row.scrollLeft, moved: false };
      drag.from = placeOf(event);
    }
  });

  doc.addEventListener('mousemove', event => {
    if (!drag) {
      return;
    }

    const shift = placeOf(event) - drag.from;

    if (!drag.moved && Math.abs(shift) > START_PX) {
      drag.moved = true;
      drag.row.classList.add('is-dragged');
    }

    if (drag.moved) {
      drag.row[drag.isDown ? 'scrollTop' : 'scrollLeft'] = drag.scroll - shift;
      event.preventDefault();
    }
  });

  doc.addEventListener('mouseup', event => {
    const ended = drag;

    if (!ended) {
      return;
    }

    const shift = placeOf(event) - ended.from;

    drag = null;

    if (ended.moved) {
      isClickDropped = true;
      // the click follows at once; a later one is meant
      setTimeout(() => {
        isClickDropped = false;
      }, 0);
      // before the class goes: with it the snapping comes back and would jump
      onDrop(ended.row, shift);
      ended.row.classList.remove('is-dragged');
    }
  });

  // before any button hears it: a book under the pointer must not be picked by the end of a drag
  doc.addEventListener(
    'click',
    event => {
      if (isClickDropped) {
        isClickDropped = false;
        event.preventDefault();
        event.stopPropagation();
      }
    },
    true,
  );

  // a link in a row would be taken along as a link, and the row would stand still
  doc.addEventListener('dragstart', event => {
    if (event.target?.closest?.(ROWS)) {
      event.preventDefault();
    }
  });
};

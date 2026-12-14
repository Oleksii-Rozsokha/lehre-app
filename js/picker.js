// The yellow level card (a slider: the card stands, the levels move inside it) and the row of the
// level's books. The Wörterbuch, the Quiz and the Grammatik show the same two, over one choice (lib/choice.js).

import { h } from './ui.js';

/** a drag shorter than this lets the card go back */
const TURN_PX = 40;
const MOVE_MS = 380;
/** no movement for this long: the finger has let the card come to rest */
const REST_MS = 90;

const wantsStillness = () => Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
const booksCount = count => `${count} ${count === 1 ? 'Buch' : 'Bücher'}`;

/**
 * The card is made once and kept: built anew at every change, it would lose its place under the
 * finger. `place` puts it on the chosen level after the page was drawn.
 * @param {{ levels: { level: string, books: object[] }[], onPick: (level: string) => void }} options
 */
export const levelCard = ({ levels, onPick }) => {
  let chosen = 0;
  let isMoving = false;
  let rest = null;

  const dots = levels.map(() => h('span', { class: 'level__dot' }));
  const strip = h(
    'div',
    { class: 'level__strip drag-x', onscroll: () => scrolled() },
    levels.map(({ level, books }) =>
      h(
        'div',
        { class: 'level__one' },
        h('span', { class: 'level__label' }, 'Niveau'),
        h(
          'span',
          { class: 'level__line' },
          h('span', { class: 'level__name' }, level),
          h('span', { class: 'level__label' }, booksCount(books.length)),
        ),
      ),
    ),
  );
  const arrow = (label, sign, step) =>
    h('button', { type: 'button', class: 'level__arrow', 'aria-label': label, onclick: () => go(chosen + step) }, sign);
  const back = arrow('Vorheriges Niveau', '‹', -1);
  const on = arrow('Nächstes Niveau', '›', 1);
  const node = h(
    'section',
    { class: 'level', 'aria-label': 'Niveau' },
    strip,
    h('div', { class: 'level__foot' }, back, h('span', { class: 'level__dots', 'aria-hidden': 'true' }, dots), on),
  );

  const nearest = () =>
    Math.max(0, Math.min(levels.length - 1, Math.round(strip.scrollLeft / (strip.clientWidth || 1))));

  const draw = index => {
    dots.forEach((dot, at) => {
      dot.className = `level__dot${at === index ? ' level__dot--on' : ''}`;
    });
    back.disabled = index === 0;
    on.disabled = index === levels.length - 1;
  };

  const choose = index => {
    draw(index);

    if (index !== chosen) {
      chosen = index;
      onPick(levels[index].level);
    }
  };

  function scrolled() {
    draw(nearest());
    clearTimeout(rest);

    if (!isMoving) {
      rest = setTimeout(() => {
        const index = nearest();
        const isAtRest = Math.abs(strip.scrollLeft - index * strip.clientWidth) < 2;

        // between two levels it is still held; the next movement comes here again
        if (isAtRest && !isMoving) {
          choose(index);
        }
      }, REST_MS);
    }
  }

  /** Takes the card to a level: evenly slower to the end, with the snapping off, or it would jerk. */
  function go(index) {
    if (index < 0 || index >= levels.length || isMoving) {
      return;
    }

    const from = strip.scrollLeft;
    const to = index * strip.clientWidth;
    let start = null;

    const step = now => {
      start ??= now;

      const part = wantsStillness() ? 1 : Math.min(1, (now - start) / MOVE_MS);

      strip.scrollLeft = from + (to - from) * (1 - (1 - part) ** 3);

      if (part < 1) {
        requestAnimationFrame(step);

        return;
      }

      isMoving = false;
      strip.classList.remove('is-moving');
      choose(index);
    };

    isMoving = true;
    strip.classList.add('is-moving');
    requestAnimationFrame(step);
  }

  return {
    node,
    strip,
    levels,
    /** the card was let go after a mouse drag of `shift` px to the right */
    drop: shift => go(chosen + (shift < -TURN_PX ? 1 : shift > TURN_PX ? -1 : 0)),
    place: level => {
      if (isMoving) {
        return;
      }

      chosen = Math.max(0, levels.findIndex(one => one.level === level));
      draw(chosen);

      if (Math.abs(strip.scrollLeft - chosen * strip.clientWidth) > 1) {
        strip.scrollLeft = chosen * strip.clientWidth;
      }
    },
  };
};

/**
 * The books of the level, and whatever stands beside them (`more`: { title, sub, isOn, onPick }).
 * @param {{ shelf: { books: object[] }, book: object | null, current: object | null, isFresh: boolean,
 *   onPick: (book: object) => void, more?: object[], noteOf?: (book: object) => string | null }} options isFresh: the level
 *   has just changed, the row slides in · noteOf: what stands under a book's name in place of «Buch»
 */
export const bookRow = ({ shelf, book, current, isFresh, onPick, more = [], noteOf = () => null }) => {
  const card = (title, sub, isOn, onclick) =>
    h(
      'button',
      { type: 'button', class: `book${isOn ? ' book--on' : ''}`, 'aria-pressed': String(isOn), onclick },
      h('span', { class: 'book__title' }, title),
      h('span', { class: 'book__sub' }, sub),
    );

  return h(
    'div',
    { class: `books drag-x${isFresh ? ' books--in' : ''}`, role: 'group', 'aria-label': 'Bücher des Niveaus' },
    shelf.books.map(one =>
      card(one.title, noteOf(one) ?? (one.id === current?.id ? 'Buch · aktuell' : 'Buch'), one.id === book?.id, () => onPick(one)),
    ),
    more.map(one => card(one.title, one.sub, one.isOn, one.onPick)),
  );
};

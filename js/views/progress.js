// «Fortschritt»: the state of all his words, then the same by kind of word.

import { byGroup, counts } from '../../lib/words.js';
import { h, stateTile } from '../ui.js';
import { GROUP_NAMES } from './words.js';

export const progressView = ({ base }) => {
  const sum = counts(base.words);

  return [
    h('h1', { class: 'title' }, 'Fortschritt'),
    stateTile(sum, { caption: `Wörter in der Datenbank · ${sum.known} kann ich` }),
    h(
      'section',
      { class: 'tile' },
      h('h2', { class: 'tile__title' }, 'Nach Wortart'),
      byGroup(base.words).map(({ group, words }) => {
        const known = counts(words).known;
        const fill = h('div', { class: 'kind__fill' });

        fill.style.width = `${Math.round((known / words.length) * 100)}%`;

        return h(
          'div',
          { class: 'kind' },
          h('span', {}, GROUP_NAMES[group]),
          h('span', { class: 'muted small' }, `${known} von ${words.length}`),
          h('div', { class: 'kind__bar' }, fill),
        );
      }),
    ),
  ];
};

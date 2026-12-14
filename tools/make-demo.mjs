// Writes demo/: an example base of INVENTED words in the base's form, for a look at the page with
// no token and for work on it without GitHub. `node tools/make-demo.mjs`. No real word list here.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const demo = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'demo');
const word = (key, de, uk, mark, group, note = '', forms) => ({
  key,
  de,
  uk,
  note,
  mark,
  group,
  section: '',
  ...(forms ? { forms } : {}),
});

const vocabulary = [
  word('der Flurb', 'der Flurb, -e', 'флурб', '✓✓✓', 'noun'),
  word('die Mönze', 'die Mönze, -n', 'мьонце', '✗', 'noun'),
  word('das Krapfel', 'das Krapfel, -', 'крапфель', '', 'noun'),
  word('der Zwirbel', 'der Zwirbel, -', 'цвірбель', '✓', 'noun'),
  word('die Schnöpfe', 'die Schnöpfe, -n', 'шньопфе (щось дуже довге, щоб перевірити перенесення рядка)', '✓✓', 'noun'),
  word('das Glimmerhäuschenfenster', 'das Glimmerhäuschenfenster, -', 'віконце блискучого будиночка', '', 'noun'),
  word('plimmen', 'plimmen', 'плімити', '✓', 'verb', '', 'du plimmst · er plimmt'),
  word('ausfrötzen', 'ausfrötzen', 'вифрьоцувати', '✗', 'verb', '', 'er frötzt aus · hat ausgefrötzt'),
  word('brölen', 'brölen', 'брьолити', '', 'verb'),
  word('schlumpig', 'schlumpig', 'шлюмпний', '✓✓✓', 'adj'),
  word('grünblau-ig', 'grünblau-ig', 'синьо-зеленкуватий', '✓✓', 'adj'),
  word('fnorz', 'fnorz', 'фнорцово', '', 'adv'),
  word('öftig', 'öftig', 'частенько', '✗', 'adv'),
  word('wessiger', 'wessiger', 'чийсь там', '✓', 'pron'),
  word('zwischunter', 'zwischunter', 'поміж-під', '', 'prep'),
  word('zwölfzig', 'zwölfzig', 'дванадцятдесят', '✓✓✓', 'num'),
  word('wieso-wann', 'wieso-wann?', 'чому-коли?', '✓', 'quest'),
  word('jedennoch', 'jedennoch', 'проте-однак', '', 'small'),
  word('Flurbistan', 'Flurbistan', 'Флурбістан', '✓✓', 'name'),
  word('Wie plimmt es?', 'Wie plimmt es?', 'Як плімиться?', '✗', 'phrase'),
  word('Ich hätte gern einen Flurb.', 'Ich hätte gern einen Flurb.', 'Я хотів би флурб.', '', 'phrase'),
  word('Das ist ja schlumpig!', 'Das ist ja schlumpig!', 'Та це ж шлюмпно!', '✓', 'phrase'),
];
const instructions = [
  word('Plimmen Sie.', 'Plimmen Sie.', 'Плімте.', '✓✓✓', 'instr'),
  word('Brölen Sie zu zweit.', 'Brölen Sie zu zweit.', 'Брьольте вдвох.', '', 'instr'),
];
const lektion = {
  v: 1,
  words: {
    'der Flurb': ['A1.1 L1'],
    'die Mönze': ['A1.1 L1', 'A1.2 L9'],
    plimmen: ['A1.1 L1'],
    'Wie plimmt es?': ['A1.1 L1'],
    'das Krapfel': ['A1.1 L2'],
    schlumpig: ['A1.1 L2'],
    zwölfzig: ['A1.1 L2'],
    ausfrötzen: ['A1.2 L9'],
    öftig: ['A1.2 L9'],
    'der Zwirbel': ['A2.1 L1'],
    'die Schnöpfe': ['A2.1 L1'],
    brölen: ['A2.1 L2'],
    'das Glimmerhäuschenfenster': ['A2.1 L2'],
    'Plimmen Sie.': ['A1.1 L1'],
  },
};
/** the words the books print: [title, [[de, uk, group], …]]; A1.2 has no list: that can happen too */
const INVENTED = 'Ackel Bömmel Dunster Eulfe Friemel Grolle Hümpel Jaffe Knuspel Lörre Muffer Nöckel Pieze Quarre Rumsel Sülfe';
const printed = {
  'a1-1': [
    ['Flurb und Mönze', [
      ['der Flurb, -e', 'флурб', 'noun'],
      ['die Mönze, -n', 'мьонце', 'noun'],
      ['plimmen', 'плімити', 'verb'],
      ...INVENTED.split(' ').map((name, index) => [`${['der', 'die', 'das'][index % 3]} ${name}, -n`, `вигадане слово ${index + 1}`, 'noun']),
    ]],
    ['Im Krapfelhaus', [
      ['das Krapfel, -', 'крапфель', 'noun'],
      ['schlumpig', 'шлюмпний', 'adj'],
      ['der Trullerich, -e', 'трулерих', 'noun'],
      ['knörzen', 'кньорцати', 'verb'],
    ]],
    ['Ein Titel, der sehr lang ist und zwei Zeilen braucht', [['Guten Plimm!', 'Доброго пліму!', 'phrase']]],
    ['Ohne Wörter', []],
  ],
  'a2-1': [
    ['Zwirbelzeit', [
      ['der Zwirbel, -', 'цвірбель', 'noun'],
      ['verknörzen', 'перекньорцати', 'verb'],
      ['die Zwunge, -n', 'цвунге', 'noun'],
    ]],
    ['Das Glimmerhaus', [
      ['das Glimmerhäuschenfenster, -', 'віконце блискучого будиночка', 'noun'],
      ['glimmerig', 'блискучкуватий', 'adj'],
    ]],
  ],
};
const first = { 'a1-1': 1, 'a2-1': 1 };
const books = Object.entries(printed).map(([id, lektionen]) => [
  `${id}.json`,
  lektionen.map(([title, words], index) => ({
    n: first[id] + index,
    title,
    words: words.map(([de, uk, group]) => ({ key: group === 'noun' ? de.split(',')[0] : de, de, uk, uk_src: 'book', group, page: 10 + index })),
  })),
]);
const days = {
  '2031-03-09.json': ['der Flurb', 'die Mönze', 'plimmen', 'Wie plimmt es?', 'das Krapfel', 'schlumpig', 'zwölfzig', 'Plimmen Sie.'],
  '2031-03-12.json': ['ausfrötzen', 'öftig', 'der Zwirbel', 'die Schnöpfe', 'wessiger', 'Flurbistan'],
  '2031-03-16.json': ['brölen', 'das Glimmerhäuschenfenster', 'fnorz', 'zwischunter', 'jedennoch', 'Brölen Sie zu zweit.'],
};
const grammar = `# Beispielbuch A2.1 — граматика (вигаданий приклад)

Це приклад із вигаданими словами: так виглядатиме конспект граматики. Кожна пара прикладу:
німецький рядок, під ним український.

---

## L1 · plimmen — дієслово на другому місці

**Що це:** у звичайному реченні дієслово стоїть на 2-му місці.

**Правило:** на 1-му місці може стояти що завгодно, дієслово лишається другим.

| 1-ше місце | Дієслово (2-ге) | Підмет | Коли | Де | Решта |
|---|---|---|---|---|---|
| Ich | plimme | — | heute | im Flurb | sehr gern. |
| Heute | plimme | ich | — | im Flurb | sehr gern. |
| Im Flurb | plimmt | die Mönze | am Abend | — | nie. |

**Приклади:**

Ich plimme heute im Flurb.
Я сьогодні плімлю у флурбі.

Heute plimmt die Mönze nicht.
Сьогодні мьонце не плімить.

**Увага:** після **jedennoch** порядок не змінюється.

- Jedennoch ich plimme. — так
- Jedennoch plimme ich. — ні

---

## L1 · der, die, das — рід слова

**Що це:** кожен іменник має рід; його показує артикль.

| Рід | Артикль | Приклад |
|---|---|---|
| чоловічий | der | der Flurb |
| жіночий | die | die Mönze |
| середній | das | das Krapfel |

---

## L2 · ausfrötzen — відокремлюваний префікс

**Правило:** префікс іде в кінець речення.

Er frötzt den Zwirbel aus.
Він вифрьоцовує цвірбель.
`;

const draft = `# Beispielbuch A1.1 — граматика (вигадана чернетка)

Цю книжку ще ніхто не звірив: так виглядає чернетка.

---

## L1 · sein — бути

**Правило:** форми треба вивчити напамʼять.

| Особа | Форма |
|---|---|
| ich | bin |
| du | bist |

Ich bin ein Flurb.
Я флурб.

---

## L2 · kein — заперечення

Das ist kein Krapfel.
Це не крапфель.
`;

const extra = `# Поза книжками (вигадана чернетка)

Те, чого немає в жодній книжці прикладу.

---

## zwischunter — між і під

**Правило:** після **zwischunter** стоїть **dem**.

Das Krapfel liegt zwischunter dem Flurb.
Крапфель лежить поміж-під флурбом.
`;

/** the marks stand in a book of their own, of a day long over: an answer given in the example moves them at once */
const START = '2001-01-01';
const marked = [...vocabulary, ...instructions].filter(({ mark }) => mark).map(({ key, mark }) => [key, mark]);
const unmarked = list => list.map(({ mark, ...row }) => row);
const written = [];
const write = (name, value) => {
  const file = path.join(demo, name);

  written.push(name);

  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof value === 'string' ? value : `${JSON.stringify(value, null, 1)}\n`);
};

fs.rmSync(demo, { recursive: true, force: true });
write('vocabulary.json', unmarked(vocabulary));
write('instructions.json', unmarked(instructions));
// «glimmerig» has a mark and no entry of his: a book word answered here keeps its mark beside his words
write(`marks/${START}.json`, Object.fromEntries([...marked, ['glimmerig', '✓']]));
write('lektion.json', lektion);
books.forEach(([name, list]) => write(`books/${name}`, list));
write(`grading/${START}.json`, { v: 1, case: 'slip', article: 'slip', umlaut: 'right', near: 'slip', other: 'mistake', slip: 'hold' });

for (const [name, keys] of Object.entries(days)) {
  write(`days/${name}`, keys);
}

write('grammar-draft/a1-1.md', draft);
write('grammar-draft/outside-books.md', extra);
write('grammar/a2-1.md', grammar);
// a folder cannot be listed over the web: its index names its files
write('index.json', [...written].sort());
console.log(`demo: ${vocabulary.length} words, ${instructions.length} instructions, ${Object.keys(days).length} days`);

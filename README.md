# lehre-app

A static page for learning German words: it holds no data and reads a private repository with the reader's own token, kept in the browser.
No build step: the files here are served as they are; nothing needs to be installed.

- Look at it: `node tools/serve.mjs`, open http://127.0.0.1:5197/ and press «Beispiel ansehen» (demo/: an example base of invented words, made by `node tools/make-demo.mjs`).
- Tests: `node --test test/` · that the tests can fail: `node tools/run-mutants.mjs`.
- lib/grading.js is generated from the learning site's source, never edited: `node tools/make-grading.mjs <the site's folder>` (`--check`: is it up to date).
- The Wörterbuch, the Quiz and the Grammatik share one choice (level, book, Lektion; lib/choice.js). books/<book>.json of the private repository holds every word a book prints (lib/course.js); without it a book shows his own words alone.
- A load is one listing of the private repository (git/trees), then the files whose sha is new (lib/base.js); the browser keeps the files themselves. demo/ cannot be listed, so demo/index.json names its files.
- A mark comes from one place, lib/mark-source.js. Where the word rows carry a mark, that one is shown; where they carry none, it is counted, and a file that cannot be read is an error on the screen, never a word without its mark. lib/marks.js counts the marks from the private repository itself: marks/<day>.json (a book: the state at the end of a day) and the answers/ and chat/ files after it, judged by grading/<day>.json. The PC counts the same way; both run test/mark-cases.json and test/base-cases.json, made there and copied here. `node tools/marks-of.mjs <a clone of it>` prints the marks the page would show.
- A word is said by a German voice of the device itself (lib/speech.js), never by one that works over the network. Where there is none, or a press is not heard, the page says why (js/sound.js; the settings hold a word to try).
- A quiz is over a Lektion, the newest day or the whole database, 15 words at a time. A finished batch becomes one new file, answers/<day>/<quiz>-b<n>-<last answer>.jsonl, in the private repository; until it has arrived it waits in the browser, and until a listing names it the browser keeps it beside (a day at most). The page never changes a file that is there. The PC moves what it has taken in to taken/; the page goes on reading there what the marks need.
- probe/ is a one-page check that a browser can read and write the private repository with a token.

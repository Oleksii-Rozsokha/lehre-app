# lehre-app

A static page for learning German words: it holds no data and reads a private repository with the reader's own token, kept in the browser.
No build step: the files here are served as they are; nothing needs to be installed.

- Look at it: `node tools/serve.mjs`, open http://127.0.0.1:5197/ and press «Beispiel ansehen» (demo/: an example base of invented words, made by `node tools/make-demo.mjs`).
- Tests: `node --test test/` · that the tests can fail: `node tools/run-mutants.mjs`.
- lib/grading.js is generated from the learning site's source, never edited: `node tools/make-grading.mjs <the site's folder>` (`--check`: is it up to date).
- probe/ is a one-page check that a browser can read and write the private repository with a token.

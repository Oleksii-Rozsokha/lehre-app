// Serves this folder on 127.0.0.1 for a look in a browser (the page itself needs no server on
// GitHub Pages). `node tools/serve.mjs [port]`; stop it with Ctrl+C.

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.argv[2] ?? 5197);
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
};

http
  .createServer((request, response) => {
    const asked = decodeURIComponent(new URL(request.url, 'http://x').pathname);
    let file = path.join(root, asked);

    // nothing outside this folder, and nothing of git's
    if (!file.startsWith(root) || asked.split('/').includes('.git')) {
      response.writeHead(403).end('no');

      return;
    }

    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) {
      if (!asked.endsWith('/')) {
        response.writeHead(301, { Location: `${asked}/` }).end();

        return;
      }

      file = path.join(file, 'index.html');
    }

    if (!fs.existsSync(file)) {
      response.writeHead(404, { 'Content-Type': 'text/plain' }).end('not here');

      return;
    }

    response.writeHead(200, {
      'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream',
      'Cache-Control': 'no-store',
    });
    response.end(fs.readFileSync(file));
  })
  .listen(port, '127.0.0.1', () => console.log(`http://127.0.0.1:${port}/`));

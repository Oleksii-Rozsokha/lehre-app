// Runs the tests once clean and once per mutant, one process after another. A clean run must be
// green; every mutant must be red (a failed or a cancelled test). `node tools/run-mutants.mjs`;
// `--only grading-` runs the mutants whose names begin so.
// (It lives in tools/: `node --test test/` runs every file of test/ as a test.)
// The probe's mutants are applied in memory (PROBE_MUTANT); the others on a copy of this folder.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { LIB_MUTANTS, MUTANTS } from './mutants.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

const run = (cwd, file, mutant) => {
  const env = { ...process.env };

  delete env.PROBE_MUTANT;
  delete env.NODE_TEST_CONTEXT;

  if (mutant) {
    env.PROBE_MUTANT = mutant;
  }

  // a test that fails while a request hangs leaves the page's 20 s timer behind: do not wait for it
  const result = spawnSync(process.execPath, ['--test', '--test-force-exit', '--test-reporter=tap', file], {
    cwd,
    env,
    encoding: 'utf8',
  });
  const out = `${result.stdout}\n${result.stderr}`;
  const count = name => Number(new RegExp(`^# ${name} (\\d+)`, 'm').exec(out)?.[1] ?? -1);
  // a test that never ends (its promise is dropped) is «cancelled», not «failed»: both are red
  const failed = [...out.matchAll(/^not ok \d+ - (.+)$/gm)].map(found => found[1]);

  return {
    exit: result.status,
    pass: count('pass'),
    fail: count('fail'),
    cancelled: count('cancelled'),
    failed,
    out,
  };
};

const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1] : '';
const chosen = mutants => Object.entries(mutants).filter(([name]) => name.startsWith(only));

let survived = 0;
let cleanExit = 0;

const report = (name, result) => {
  const killed = result.exit !== 0 && result.failed.length > 0;

  survived += killed ? 0 : 1;
  console.log(
    `${killed ? 'KILLED  ' : 'SURVIVED'} ${name}: exit ${result.exit}, fail ${result.fail}, cancelled ${result.cancelled}` +
      (process.argv.includes('--names') && result.failed.length
        ? `\n           ${result.failed.join('\n           ')}`
        : ''),
  );

  if (!killed) {
    console.log(result.out.slice(-600));
  }
};

const clean = file => {
  const result = run(root, file, null);

  cleanExit ||= result.exit;
  console.log(`clean ${file}: exit ${result.exit}, pass ${result.pass}, fail ${result.fail}`);

  if (result.exit !== 0) {
    console.log(result.out.slice(-1500));
  }
};

clean('test/probe.test.mjs');

for (const [name] of chosen(MUTANTS)) {
  report(name, run(root, 'test/probe.test.mjs', name));
}

clean('test/');

for (const [name, [file, from, to]] of chosen(LIB_MUTANTS)) {
  const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'lehre-app-mutant-'));

  try {
    // the whole folder but git's: a test may read any file of it (the probe page, demo/)
    fs.cpSync(root, copy, { recursive: true, filter: from => path.basename(from) !== '.git' });

    const target = path.join(copy, file);
    const source = fs.readFileSync(target, 'utf8');

    if (source.split(from).length !== 2) {
      console.log(`SURVIVED ${name}: its text must occur once in ${file}`);
      survived += 1;
      continue;
    }

    fs.writeFileSync(target, source.replace(from, () => to));
    report(name, run(copy, 'test/', null));
  } finally {
    fs.rmSync(copy, { recursive: true, force: true });
  }
}

const total = chosen(MUTANTS).length + chosen(LIB_MUTANTS).length;

console.log(`mutants: ${total}, survived: ${survived}`);
process.exitCode = cleanExit === 0 && survived === 0 && total > 0 ? 0 : 1;

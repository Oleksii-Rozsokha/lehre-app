// Runs the probe's tests once clean and once per mutant, one process after another.
// A clean run must be green; every mutant must be red. Prints which tests each mutant broke.

import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { MUTANTS } from './mutants.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const file = path.join(here, 'probe.test.mjs');

const run = mutant => {
  const env = { ...process.env };

  delete env.PROBE_MUTANT;
  delete env.NODE_TEST_CONTEXT;

  if (mutant) {
    env.PROBE_MUTANT = mutant;
  }

  const result = spawnSync(process.execPath, ['--test', '--test-reporter=tap', file], {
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

const clean = run(null);

console.log(`clean: exit ${clean.exit}, pass ${clean.pass}, fail ${clean.fail}`);

if (clean.exit !== 0) {
  console.log(clean.out);
}

let survived = 0;

for (const name of Object.keys(MUTANTS)) {
  const result = run(name);
  const killed = result.exit !== 0 && result.failed.length > 0;

  survived += killed ? 0 : 1;
  console.log(
    `${killed ? 'KILLED  ' : 'SURVIVED'} ${name}: exit ${result.exit}, fail ${result.fail}, cancelled ${result.cancelled}` +
      (result.failed.length ? `\n           ${result.failed.join('\n           ')}` : ''),
  );

  if (!killed) {
    console.log(result.out.slice(-600));
  }
}

console.log(`mutants: ${Object.keys(MUTANTS).length}, survived: ${survived}`);
process.exitCode = clean.exit === 0 && survived === 0 ? 0 : 1;

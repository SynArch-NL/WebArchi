// Lints the repository (`pnpm lint`), one part after another, each in a process of its own
// (scripts/lib/lint-parts.mjs). An option goes to every part, as in `pnpm lint --fix` and
// `pnpm lint --prune-suppressions`; one that is about the whole run, such as a report in a file or
// `--max-warnings`, needs `pnpm exec eslint .`. A part that fails does not stop the next, so that one
// run shows every problem.

import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

import { REPO_ROOT } from './lib/healthydata.mjs';
import { lintParts } from './lib/lint-parts.mjs';

// The path by which `pnpm exec eslint` starts it, and typescript-eslint knows a single run.
const ESLINT = join(REPO_ROOT, 'node_modules/eslint/bin/eslint.js');

for (const part of lintParts()) {
  const { status, signal, error } = spawnSync(
    process.execPath,
    [ESLINT, ...part, ...process.argv.slice(2)],
    { cwd: REPO_ROOT, stdio: 'inherit' },
  );
  if (status !== 0) {
    process.exitCode = 1;
  }
  // A part that a signal ended, as when the machine's memory runs out, has said nothing itself.
  if (status === null) {
    console.error(`pnpm lint: ${part[0]} was not linted: ${error?.message ?? signal}.`);
  }
}

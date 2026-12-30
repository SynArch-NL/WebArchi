// Lints the repository (`pnpm lint`), one part after another, each in a process of its own
// (scripts/lib/lint-parts.mjs). An option goes to every part, as in `pnpm lint --fix` and
// `pnpm lint --prune-suppressions`. A part that fails does not stop the next, so that one run shows
// every problem.

import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

import { REPO_ROOT } from './lib/healthydata.mjs';
import { lintParts } from './lib/lint-parts.mjs';

// By this path typescript-eslint sees a single run, which reads each file from the disk once.
const ESLINT = join(REPO_ROOT, 'node_modules/eslint/bin/eslint.js');

for (const part of lintParts()) {
  const { status } = spawnSync(process.execPath, [ESLINT, ...part, ...process.argv.slice(2)], {
    cwd: REPO_ROOT,
    stdio: 'inherit',
  });
  // A part ended by a signal, as when its memory runs out, has no exit code: not linted.
  if (status !== 0) {
    process.exitCode = 1;
  }
}

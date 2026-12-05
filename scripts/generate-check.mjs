// Checks that every generated file is current (`pnpm generate:check`): runs each generator of
// package.json's `generate:<name>` scripts with `--check`, and ends with 1 at the first that is not
// (scripts/lib/generators.mjs).

import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

import { checkGenerators, generators } from './lib/generators.mjs';
import { REPO_ROOT } from './lib/healthydata.mjs';

const list = generators();
if (list.length === 0) {
  throw new Error('package.json has no generate:<name> script: nothing was checked');
}
const { failed } = checkGenerators(list, (file) => {
  const result = spawnSync(process.execPath, [join(REPO_ROOT, file), '--check'], {
    cwd: REPO_ROOT,
    stdio: 'inherit',
  });
  // A generator ended by a signal has no exit code: not checked.
  return result.status ?? 1;
});
if (failed !== null) {
  console.error(`${failed} is not current, or its check failed (see above).`);
  process.exitCode = 1;
}

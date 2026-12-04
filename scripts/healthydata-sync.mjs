// Moves .cache/healthydata to the current origin/main of HealthyData (or to the branch of
// WEBARCHI_HEALTHYDATA_REF, see scripts/lib/healthydata.mjs).
// Normally called by scripts/stack.mjs; usable on its own as `pnpm healthydata:sync`, which needs
// this repository's stack lock as a start of a stack does (`pnpm stack:session pnpm
// healthydata:sync`): the stacks of this checkout build HealthyData from the clone, and a sync
// beside a build would change the files under it (issue #321).

import './lib/require-stack-lock.mjs';
import { syncHealthyData } from './lib/healthydata.mjs';

try {
  syncHealthyData();
} catch (error) {
  console.error(`HealthyData sync failed: ${error instanceof Error ? error.message : error}`);
  process.exitCode = 1;
}

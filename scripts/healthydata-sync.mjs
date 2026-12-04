// Moves .cache/healthydata to the current origin/main of HealthyData (or to the branch of
// WEBARCHI_HEALTHYDATA_REF, see scripts/lib/healthydata.mjs).
// Normally called by scripts/stack.mjs; usable on its own as `pnpm healthydata:sync`.

import { syncHealthyData } from './lib/healthydata.mjs';

try {
  syncHealthyData();
} catch (error) {
  console.error(`HealthyData sync failed: ${error instanceof Error ? error.message : error}`);
  process.exitCode = 1;
}

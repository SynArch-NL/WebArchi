// Moves .cache/healthydata to the current origin/main of HealthyData (or to the branch of
// WEBARCHI_HEALTHYDATA_REF, see scripts/lib/healthydata.mjs).
// scripts/stack.mjs does the same at every start; this is the sync on its own, which needs the stack
// lock where STACK_LOCK_DIR is set, as a stack may be building from the clone:
//
//   pnpm stack:session pnpm healthydata:sync

import { syncHealthyData } from './lib/healthydata.mjs';
import { requireStackLockWhereSet } from './lib/stack-lock.mjs';

requireStackLockWhereSet();

try {
  syncHealthyData();
} catch (error) {
  console.error(`HealthyData sync failed: ${error instanceof Error ? error.message : error}`);
  process.exitCode = 1;
}

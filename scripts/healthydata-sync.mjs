// Zet .cache/healthydata op de actuele origin/main van HealthyData.
// Normaal aangeroepen door scripts/stack.mjs; los bruikbaar als `pnpm healthydata:sync`.

import { syncHealthyData } from './lib/healthydata.mjs';

try {
  syncHealthyData();
} catch (error) {
  console.error(`HealthyData sync failed: ${error instanceof Error ? error.message : error}`);
  process.exitCode = 1;
}

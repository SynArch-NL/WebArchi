// Controleert of draaiende WebArchi-stacks HealthyData op de actuele origin/main draaien.
// Gebruik: `pnpm healthydata:check` (alle stacks) of `node scripts/healthydata-check.mjs test`.

import { STACKS, checkStack, remoteMainRevision } from './lib/healthydata.mjs';

const requested = process.argv.slice(2);
const stackNames = requested.length > 0 ? requested : Object.keys(STACKS);
const unknown = stackNames.filter((name) => !(name in STACKS));
if (unknown.length > 0) {
  console.error(`Unknown stack(s): ${unknown.join(', ')}. Use: ${Object.keys(STACKS).join(', ')}`);
  process.exit(2);
}

const expected = remoteMainRevision();
const results = stackNames.map((name) => checkStack(name, expected));
for (const result of results) {
  console.log(`${result.ok ? 'OK  ' : result.running ? 'FAIL' : 'SKIP'} ${result.message}`);
}

// Explicitly requested stacks must run; without arguments only running stacks count.
const failed = results.filter((result) => !result.ok && (result.running || requested.length > 0));
process.exitCode = failed.length > 0 ? 1 : 0;

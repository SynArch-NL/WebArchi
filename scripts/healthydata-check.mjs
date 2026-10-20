// Checks whether running WebArchi stacks run HealthyData at the current origin/main (the smoke
// stack: the branch of WEBARCHI_HEALTHYDATA_REF when it is set, see scripts/lib/healthydata.mjs).
// Usage: `pnpm healthydata:check` (all stacks) or `node scripts/healthydata-check.mjs test`.

import { STACKS, checkStack, healthyDataBranch, remoteRevision } from './lib/healthydata.mjs';

const requested = process.argv.slice(2);
const stackNames = requested.length > 0 ? requested : Object.keys(STACKS);
const unknown = stackNames.filter((name) => !(name in STACKS));
if (unknown.length > 0) {
  console.error(`Unknown stack(s): ${unknown.join(', ')}. Use: ${Object.keys(STACKS).join(', ')}`);
  process.exit(2);
}

const expected = new Map();
const results = stackNames.map((name) => {
  const branch = healthyDataBranch(name);
  if (!expected.has(branch)) {
    expected.set(branch, remoteRevision({ branch }));
  }
  return checkStack(name, expected.get(branch));
});
for (const result of results) {
  console.log(`${result.ok ? 'OK  ' : result.running ? 'FAIL' : 'SKIP'} ${result.message}`);
}

// Explicitly requested stacks must run; without arguments only running stacks count.
const failed = results.filter((result) => !result.ok && (result.running || requested.length > 0));
process.exitCode = failed.length > 0 ? 1 : 0;

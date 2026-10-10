// Generates the types of packages/healthydata-client from the snapshot of HealthyData's contract.
//
//   node scripts/generate-healthydata-client.mjs           write the generated types
//   node scripts/generate-healthydata-client.mjs --check   fail if they are not current
//
// The snapshot itself follows HealthyData `main` through scripts/healthydata-contract.mjs.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  OPENAPI_SNAPSHOT_PATH,
  OPENAPI_TYPES_PATH,
  renderTypes,
} from './lib/healthydata-openapi.mjs';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const check = process.argv.includes('--check');

try {
  const target = join(REPO_ROOT, OPENAPI_TYPES_PATH);
  const content = await renderTypes(
    readFileSync(join(REPO_ROOT, OPENAPI_SNAPSHOT_PATH), 'utf8'),
    target,
  );
  if (check) {
    if (!existsSync(target) || readFileSync(target, 'utf8') !== content) {
      console.error(
        `${OPENAPI_TYPES_PATH} is not current with ${OPENAPI_SNAPSHOT_PATH}. ` +
          'Run "pnpm generate:healthydata-client".',
      );
      process.exitCode = 1;
    } else {
      console.log(`${OPENAPI_TYPES_PATH} is current with the HealthyData contract.`);
    }
  } else {
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, content);
    console.log(`Wrote ${OPENAPI_TYPES_PATH}.`);
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}

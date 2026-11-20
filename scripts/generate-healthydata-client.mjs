// Generates the client of packages/healthydata-client from the snapshot of HealthyData's contract:
// its types, one function per operation, and the fetch client (scripts/lib/openapi-client.mjs).
//
//   node scripts/generate-healthydata-client.mjs           write the generated folder
//   node scripts/generate-healthydata-client.mjs --check   fail if it is not current
//
// The snapshot itself follows HealthyData `main` through scripts/healthydata-contract.mjs.

import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  OPENAPI_GENERATED_DIR,
  OPENAPI_SNAPSHOT_PATH,
  renderGeneratedClient,
} from './lib/healthydata-openapi.mjs';
import { staleFiles } from './lib/openapi-client.mjs';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const check = process.argv.includes('--check');

try {
  const folder = join(REPO_ROOT, OPENAPI_GENERATED_DIR);
  const files = await renderGeneratedClient(
    readFileSync(join(REPO_ROOT, OPENAPI_SNAPSHOT_PATH), 'utf8'),
    folder,
  );
  if (check) {
    const stale = staleFiles(folder, files);
    if (stale.length > 0) {
      console.error(
        `${OPENAPI_GENERATED_DIR} is not current with ${OPENAPI_SNAPSHOT_PATH} ` +
          `(${stale.join(', ')}). Run "pnpm generate:healthydata-client".`,
      );
      process.exitCode = 1;
    } else {
      console.log(`${OPENAPI_GENERATED_DIR} is current with the HealthyData contract.`);
    }
  } else {
    rmSync(folder, { recursive: true, force: true });
    for (const [file, content] of files) {
      mkdirSync(dirname(join(folder, file)), { recursive: true });
      writeFileSync(join(folder, file), content);
    }
    console.log(`Wrote ${OPENAPI_GENERATED_DIR} (${String(files.size)} files).`);
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}

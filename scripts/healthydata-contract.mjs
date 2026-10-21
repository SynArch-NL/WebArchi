// Compares HealthyData's contract with the snapshot that packages/healthydata-client is generated
// from, or updates the snapshot (docs/development-agreements.md §9, HealthyData contract).
//
//   node scripts/healthydata-contract.mjs check  [--url <HealthyData URL>] [--ca <root certificate>]
//   node scripts/healthydata-contract.mjs update [--url <HealthyData URL>] [--ca <root certificate>]
//
// The URL defaults to the HealthyData of the smoke stack, which must run HealthyData `main`
// (pnpm healthydata:check); the script refuses otherwise, so that the snapshot never follows an
// older HealthyData. With another URL, its revision is not checked. After an update, run
// "pnpm generate:healthydata-client" and adapt the clients to what changed.

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { healthyDataEndpoint, trustStackRoot } from './lib/healthydata-access.mjs';
import { checkStack } from './lib/healthydata.mjs';
import {
  OPENAPI_SNAPSHOT_PATH,
  compareSnapshots,
  renderSnapshot,
} from './lib/healthydata-openapi.mjs';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const [action, ...flags] = process.argv.slice(2);
const urlFlag = flags.indexOf('--url');
const caFlag = flags.indexOf('--ca');
// The OpenAPI document is public: no credential, only the root of the stack's CA over https.
const smoke = healthyDataEndpoint('test');
const baseUrl = urlFlag >= 0 ? flags[urlFlag + 1] : smoke.url;
const caFile = caFlag >= 0 ? flags[caFlag + 1] : smoke.caFile;

if ((action !== 'check' && action !== 'update') || baseUrl === undefined || caFile === undefined) {
  console.error(
    'Usage: node scripts/healthydata-contract.mjs <check|update> [--url <URL>] [--ca <file>]',
  );
  process.exit(2);
}

try {
  if (urlFlag < 0) {
    const stack = checkStack('test');
    if (!stack.ok) {
      throw new Error(`${stack.message}. Update the smoke stack first (pnpm stack:test:up).`);
    }
  } else {
    console.log(`The revision of ${baseUrl} is not checked; it should run HealthyData main.`);
  }
  // Over https the document is verified against the root: the smoke stack's, or --ca.
  trustStackRoot({ url: baseUrl, caFile });
  const response = await fetch(new URL('docs/openapi.json', `${baseUrl.replace(/\/$/, '')}/`), {
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    throw new Error(`${baseUrl} answered HTTP ${response.status} for its OpenAPI document`);
  }
  const path = join(REPO_ROOT, OPENAPI_SNAPSHOT_PATH);
  const actual = await renderSnapshot(await response.json(), path);
  if (action === 'update') {
    writeFileSync(path, actual);
    console.log(`Wrote ${OPENAPI_SNAPSHOT_PATH} from ${baseUrl}.`);
  } else {
    const difference = compareSnapshots(readFileSync(path, 'utf8'), actual);
    if (difference.equal) {
      console.log(`The contract of ${baseUrl} equals ${OPENAPI_SNAPSHOT_PATH}.`);
    } else {
      const parts = [
        ...difference.added.map((name) => `added ${name}`),
        ...difference.removed.map((name) => `removed ${name}`),
        ...difference.changed.map((name) => `changed ${name}`),
      ];
      console.error(
        `The contract of ${baseUrl} differs from ${OPENAPI_SNAPSHOT_PATH}` +
          `${parts.length > 0 ? `: ${parts.join(', ')}` : ' outside its paths and schemas'}. ` +
          'Run "pnpm healthydata:contract:update" and "pnpm generate:healthydata-client".',
      );
      process.exitCode = 1;
    }
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}

// Validation measurements on the webarchi-smoke stack (iteration 16, docs/testing.md): the duration
// and HealthyData calls of the validation read, next to the export that reads the model the same
// way, for the demo model (Archisurance) and the largest generated model within the capacity budget
// (about 197,000 triples). Not part of the smoke suite: the import of the large model takes about a
// minute. Starts from a clean smoke stack, which is rebuilt afterwards:
//
//   pnpm stack:session bash -c 'trap "pnpm stack:test:down" EXIT; pnpm stack:test:down && pnpm stack:test:up && pnpm measure:validation'
//
// Every read runs alone, five times (WEBARCHI_VALIDATION_TIMES), so the durations do not compete.
// The large model is deleted afterwards. The results are written to
// test-results/measurements/validation.json.

import '../../scripts/lib/require-stack-lock.mjs';

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { writeArchimateFile } from '../../packages/archimate-io/src/index.ts';
import { buildLargeModel } from '../../packages/core/testing/index.ts';
import { DEMO_MODEL_ID } from '../../packages/semantic-install/src/index.ts';
import { REPO_ROOT, checkStack } from '../../scripts/lib/healthydata.mjs';
import { reportedCalls } from './smoke/read-smoke.mjs';
import { installSession } from '../../scripts/lib/app-api-session.mjs';

const APP_API_URL = process.env.WEBARCHI_SMOKE_APP_API_URL ?? 'http://localhost:3201';
// Every call to the app-api carries the smoke stack's admin session (ADR-0016; the helper).
installSession({ appApiUrl: APP_API_URL });
const TIMES = Number(process.env.WEBARCHI_VALIDATION_TIMES ?? 5);
const IMPORT_TIMEOUT_MS = 330_000;
const READ_TIMEOUT_MS = 30_000;
/** The largest generated model within the capacity budget, as the storage measurements build it. */
const LARGE_SIZE = {
  elements: 3_300,
  relationships: 6_600,
  views: 132,
  objectsPerView: 40,
  foldersPerLayer: 20,
};

const log = (message) => {
  console.log(`${new Date().toISOString().slice(11, 19)} ${message}`);
};

async function timed(path) {
  const started = performance.now();
  const response = await fetch(`${APP_API_URL}${path}`, {
    signal: AbortSignal.timeout(READ_TIMEOUT_MS),
  });
  const body = new Uint8Array(await response.arrayBuffer());
  const ms = Math.round((performance.now() - started) * 10) / 10;
  if (!response.ok) {
    throw new Error(`GET ${path} answered HTTP ${response.status}`);
  }
  return { ms, calls: reportedCalls(response), body };
}

/** The minimum, median, and maximum of the durations, and the calls. */
function summary(measurements) {
  const ms = measurements.map((item) => item.ms).sort((a, b) => a - b);
  return {
    times: measurements.length,
    ms: { min: ms[0], median: ms[Math.floor(ms.length / 2)], max: ms.at(-1) },
    calls: [...new Set(measurements.map((item) => item.calls))],
  };
}

async function measureModel(label, id) {
  const validation = [];
  const exports = [];
  let issues = 0;
  for (let time = 0; time < TIMES; time++) {
    const measured = await timed(`/api/models/${id}/validation`);
    issues = JSON.parse(new TextDecoder().decode(measured.body)).issues.length;
    validation.push(measured);
    exports.push(await timed(`/api/models/${id}/export`));
  }
  const result = {
    label,
    issues,
    validation: summary(validation),
    export: summary(exports),
  };
  log(`${label}: ${JSON.stringify(result)}`);
  return result;
}

const check = checkStack('test');
if (!check.ok) {
  throw new Error(check.message);
}
log(check.message);

const results = [await measureModel('Archisurance (the demo model)', DEMO_MODEL_ID)];

const large = buildLargeModel(LARGE_SIZE, 2);
const bytes = writeArchimateFile(large);
log(`import of the large model (${bytes.length} bytes)`);
const started = performance.now();
const response = await fetch(`${APP_API_URL}/api/models/import?fileName=large.archimate`, {
  method: 'POST',
  headers: { 'content-type': 'application/octet-stream', accept: 'application/json' },
  body: bytes,
  signal: AbortSignal.timeout(IMPORT_TIMEOUT_MS),
});
const imported = await response.json();
if (response.status !== 201) {
  throw new Error(`the import answered HTTP ${response.status}: ${imported.code ?? ''}`);
}
log(`imported ${imported.counts.triples} triples in ${Math.round(performance.now() - started)} ms`);
try {
  results.push({
    ...(await measureModel(`the large model (${imported.counts.triples} triples)`, imported.id)),
    triples: imported.counts.triples,
  });
} finally {
  const deleted = await fetch(`${APP_API_URL}/api/models/${imported.id}`, {
    method: 'DELETE',
    signal: AbortSignal.timeout(IMPORT_TIMEOUT_MS),
  });
  log(`deleted the large model: HTTP ${deleted.status}`);
}

const outputDir = join(REPO_ROOT, 'test-results', 'measurements');
mkdirSync(outputDir, { recursive: true });
const output = join(outputDir, 'validation.json');
writeFileSync(
  output,
  `${JSON.stringify({ finishedAt: new Date().toISOString(), healthyData: check.message, results }, null, 2)}\n`,
);
log(`results written to ${output}`);

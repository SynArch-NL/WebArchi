// Measurements of the Open Group Exchange Format on the webarchi-smoke stack (iteration 17,
// docs/testing.md): the duration and HealthyData calls of the exchange export (validated against
// the XSDs, and without the validation) next to the .archimate export that reads the model the
// same way, for the demo model (Archisurance) and the largest generated model within the capacity
// budget (about 197,000 triples), with the CSV export; the import of Archisurance's exchange
// file and into a model; and Save As Template, its download, and a new model from it. Not part of the
// smoke suite: the import of the large model takes about a minute. Starts from a clean smoke
// stack:
//
//   pnpm stack:session bash -c 'trap "pnpm stack:test:down" EXIT; pnpm stack:test:down && pnpm stack:test:up && pnpm measure:exchange'
//
// Every request runs alone, five times (WEBARCHI_EXCHANGE_TIMES), so the durations do not compete.
// The models it imports are deleted afterwards. The results are written to
// test-results/measurements/exchange.json.

import '../../scripts/lib/require-stack-lock.mjs';

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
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
const TIMES = Number(process.env.WEBARCHI_EXCHANGE_TIMES ?? 5);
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
    bytes: measurements.at(-1)?.body.length,
  };
}

async function importFile(bytes, fileName) {
  const started = performance.now();
  const response = await fetch(
    `${APP_API_URL}/api/models/import?fileName=${encodeURIComponent(fileName)}`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream', accept: 'application/json' },
      body: bytes,
      signal: AbortSignal.timeout(IMPORT_TIMEOUT_MS),
    },
  );
  const json = await response.json();
  if (response.status !== 201) {
    throw new Error(
      `the import of ${fileName} answered HTTP ${response.status}: ${json.code ?? ''}`,
    );
  }
  return { json, ms: Math.round((performance.now() - started) * 10) / 10 };
}

async function deleteModel(id) {
  const response = await fetch(`${APP_API_URL}/api/models/${id}`, {
    method: 'DELETE',
    signal: AbortSignal.timeout(IMPORT_TIMEOUT_MS),
  });
  log(`deleted ${id}: HTTP ${response.status}`);
}

async function measureExports(label, id) {
  const archimate = [];
  const exchange = [];
  const unvalidated = [];
  const csv = [];
  for (let time = 0; time < TIMES; time++) {
    archimate.push(await timed(`/api/models/${id}/export`));
    csv.push(await timed(`/api/models/${id}/export?format=csv`));
    exchange.push(await timed(`/api/models/${id}/export?format=exchange&language=en`));
    unvalidated.push(
      await timed(`/api/models/${id}/export?format=exchange&language=en&validate=false`),
    );
  }
  const result = {
    label,
    archimate: summary(archimate),
    exchange: summary(exchange),
    exchangeWithoutValidation: summary(unvalidated),
    csv: summary(csv),
  };
  log(`${label}: ${JSON.stringify(result)}`);
  return { result, exchangeFile: exchange.at(-1)?.body };
}

const check = checkStack('test');
if (!check.ok) {
  throw new Error(check.message);
}
log(check.message);

const results = [];
const demo = await measureExports('Archisurance (the demo model)', DEMO_MODEL_ID);
results.push(demo.result);

// The import of Archisurance's exchange file, each into a new model that is deleted again.
const imports = [];
for (let time = 0; time < TIMES; time++) {
  const { json, ms } = await importFile(demo.exchangeFile, 'Archisurance.xml');
  imports.push(ms);
  await deleteModel(json.id);
}
imports.sort((a, b) => a - b);
const importResult = {
  label: "the import of Archisurance's exchange file",
  times: imports.length,
  ms: { min: imports[0], median: imports[Math.floor(imports.length / 2)], max: imports.at(-1) },
};
log(JSON.stringify(importResult));
results.push(importResult);

// The import of Archisurance into an empty model, and into the model it gave with update, each
// into a new model that is deleted again (iteration 17, workset 6).
const archisurance = readFileSync(
  join(
    REPO_ROOT,
    'archi-master/tests/com.archimatetool.testsupport/testdata/models/Archisurance.archimate',
  ),
);
const intoEmpty = [];
const intoItself = [];
for (let time = 0; time < TIMES; time++) {
  const created = await fetch(`${APP_API_URL}/api/models`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ name: 'Measured' }),
  });
  const { id } = await created.json();
  for (const [list, query] of [
    [intoEmpty, ''],
    [intoItself, '?update=true'],
  ]) {
    const started = performance.now();
    const response = await fetch(`${APP_API_URL}/api/models/${id}/import${query}`, {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream', accept: 'application/json' },
      body: archisurance,
      signal: AbortSignal.timeout(IMPORT_TIMEOUT_MS),
    });
    if (response.status !== 200) {
      throw new Error(`the import into ${id} answered HTTP ${response.status}`);
    }
    await response.json();
    list.push(Math.round((performance.now() - started) * 10) / 10);
  }
  await deleteModel(id);
}
for (const [label, list] of [
  ['Archisurance into an empty model', intoEmpty],
  ['Archisurance into itself with update', intoItself],
]) {
  list.sort((a, b) => a - b);
  const result = {
    label,
    times: list.length,
    ms: { min: list[0], median: list[Math.floor(list.length / 2)], max: list.at(-1) },
  };
  log(JSON.stringify(result));
  results.push(result);
}

// Templates (workset 11): Save As Template of the demo model without thumbnails and with 17
// small thumbnails, the download of the template, and a new model from it, each deleted again.
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]).toString(
  'base64',
);
async function sendJson(path, method, body) {
  const started = performance.now();
  const response = await fetch(`${APP_API_URL}${path}`, {
    method,
    headers:
      body === undefined
        ? { accept: 'application/json' }
        : { 'content-type': 'application/json', accept: 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(IMPORT_TIMEOUT_MS),
  });
  const json = response.status === 204 ? undefined : await response.json();
  if (!response.ok) {
    throw new Error(`${method} ${path} answered HTTP ${response.status}: ${json?.code ?? ''}`);
  }
  return { json, ms: Math.round((performance.now() - started) * 10) / 10 };
}
const templateTimes = { save: [], saveWithThumbnails: [], download: [], newModel: [] };
for (let time = 0; time < TIMES; time++) {
  const plain = await sendJson('/api/templates', 'POST', {
    modelId: DEMO_MODEL_ID,
    name: 'Measured template',
  });
  templateTimes.save.push(plain.ms);
  const withThumbnails = await sendJson('/api/templates', 'POST', {
    modelId: DEMO_MODEL_ID,
    name: 'Measured template',
    thumbnails: Array.from({ length: 17 }, (_, index) => ({ number: index + 1, png: PNG })),
  });
  templateTimes.saveWithThumbnails.push(withThumbnails.ms);
  const download = await timed(`/api/templates/${withThumbnails.json.id}/export`);
  templateTimes.download.push(download.ms);
  const created = await sendJson('/api/models', 'POST', { templateId: plain.json.id });
  templateTimes.newModel.push(created.ms);
  await deleteModel(created.json.id);
  for (const id of [plain.json.id, withThumbnails.json.id]) {
    await sendJson(`/api/templates/${id}`, 'DELETE');
  }
}
for (const [key, label] of [
  ['save', 'Save As Template of Archisurance, without thumbnails'],
  ['saveWithThumbnails', 'Save As Template of Archisurance, with 17 thumbnails'],
  ['download', 'the download of that template'],
  ['newModel', 'a new model from the template'],
]) {
  const list = templateTimes[key].sort((a, b) => a - b);
  const result = {
    label,
    times: list.length,
    ms: { min: list[0], median: list[Math.floor(list.length / 2)], max: list.at(-1) },
  };
  log(JSON.stringify(result));
  results.push(result);
}

const large = buildLargeModel(LARGE_SIZE, 2);
const bytes = writeArchimateFile(large);
log(`import of the large model (${bytes.length} bytes)`);
const imported = await importFile(bytes, 'large.archimate');
log(`imported ${imported.json.counts.triples} triples in ${imported.ms} ms`);
try {
  const measured = await measureExports(
    `the large model (${imported.json.counts.triples} triples)`,
    imported.json.id,
  );
  results.push({ ...measured.result, triples: imported.json.counts.triples });
} finally {
  await deleteModel(imported.json.id);
}

const outputDir = join(REPO_ROOT, 'test-results', 'measurements');
mkdirSync(outputDir, { recursive: true });
const output = join(outputDir, 'exchange.json');
writeFileSync(
  output,
  `${JSON.stringify({ finishedAt: new Date().toISOString(), healthyData: check.message, results }, null, 2)}\n`,
);
log(`results written to ${output}`);

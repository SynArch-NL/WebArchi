// The restore of a large delete on the webarchi-smoke stack, measured on its own (iteration 12):
// the delete of the element with the most relationships, with its relationships and every
// component that shows them, and its inverse, a restore, repeated one after the other. For each
// it gives the duration of the request, the time in which a HealthyData call was open, and the
// number of calls (`Server-Timing`). On an imported copy of Archisurance, never the demo model,
// and with WEBARCHI_RESTORE_LARGE=1 also on the largest generated model within the capacity
// budget. Not part of the smoke suite; it starts from a clean smoke stack:
//
//   pnpm stack:session bash -c 'trap "pnpm stack:test:down" EXIT; pnpm stack:test:down && pnpm stack:test:up && pnpm measure:restore'
//
// WEBARCHI_RESTORE_TIMES sets the repetitions on Archisurance (30 by default; a third of them on
// the large model). The results are written to test-results/measurements/restore.json, with
// WEBARCHI_RESTORE_LABEL in the file name when it is set.

import '../../scripts/lib/require-stack-lock.mjs';

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { loadArchimateFile, writeArchimateFile } from '../../packages/archimate-io/src/index.ts';
import { isSubtypeOf } from '../../packages/core/src/index.ts';
import { buildLargeModel } from '../../packages/core/testing/index.ts';
import { REPO_ROOT, checkStack } from '../../scripts/lib/healthydata.mjs';
import { installSession } from '../../scripts/lib/app-api-session.mjs';

const APP_API_URL = process.env.WEBARCHI_SMOKE_APP_API_URL ?? 'http://localhost:3201';
// Every call to the app-api carries the smoke stack's admin session (ADR-0016; the helper).
installSession({ appApiUrl: APP_API_URL });
const TIMES = Number(process.env.WEBARCHI_RESTORE_TIMES ?? 30);
const LARGE = process.env.WEBARCHI_RESTORE_LARGE === '1';
const LABEL = process.env.WEBARCHI_RESTORE_LABEL;
const IMPORT_TIMEOUT_MS = 330_000;
const WRITE_TIMEOUT_MS = 180_000;
/** The largest generated model within the capacity budget, as the mutation measurements build it. */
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

/** A request with its duration and the HealthyData time and calls of `Server-Timing`. */
async function request(method, path, body) {
  const started = performance.now();
  const response = await fetch(`${APP_API_URL}${path}`, {
    method,
    headers: {
      accept: 'application/json',
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
  });
  const text = await response.text();
  const timing = /healthydata;dur=([\d.]+);desc="(\d+) calls"/.exec(
    response.headers.get('server-timing') ?? '',
  );
  return {
    status: response.status,
    json: text === '' ? undefined : JSON.parse(text),
    ms: Math.round((performance.now() - started) * 10) / 10,
    healthyData: timing === null ? undefined : Number(timing[1]),
    calls: timing === null ? undefined : Number(timing[2]),
  };
}

/** The median, 95th percentile, minimum, and maximum of durations. */
function summary(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (share) => sorted[Math.min(sorted.length - 1, Math.ceil(share * sorted.length) - 1)];
  return {
    count: sorted.length,
    min: sorted[0],
    median: at(0.5),
    p95: at(0.95),
    max: sorted.at(-1),
  };
}

const list = (object, name) => (Array.isArray(object?.[name]) ? object[name] : []);

/** The element with the most relationships, and how many it has. */
function hubOf(model) {
  const elements = [];
  const degree = new Map();
  for (const top of model.folders) {
    const visit = (folder) => {
      for (const item of list(folder, 'elements')) {
        if (isSubtypeOf(item.eClass, 'ArchimateRelationship')) {
          for (const end of [item.source, item.target]) {
            degree.set(end, (degree.get(end) ?? 0) + 1);
          }
        } else if (isSubtypeOf(item.eClass, 'ArchimateElement')) {
          elements.push(item.id);
        }
      }
      list(folder, 'folders').forEach(visit);
    };
    visit(top);
  }
  const id = [...elements].sort((a, b) => (degree.get(b) ?? 0) - (degree.get(a) ?? 0))[0];
  return { id, relationships: degree.get(id) ?? 0 };
}

async function importModel(model, fileName) {
  const started = performance.now();
  const response = await fetch(
    `${APP_API_URL}/api/models/import?fileName=${encodeURIComponent(fileName)}`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream', accept: 'application/json' },
      body: writeArchimateFile(model),
      signal: AbortSignal.timeout(IMPORT_TIMEOUT_MS),
    },
  );
  const json = await response.json();
  if (response.status !== 201) {
    throw new Error(`the import of ${fileName} answered HTTP ${response.status}: ${json.code}`);
  }
  log(
    `imported ${fileName}: ${json.counts.triples} triples in ${Math.round(performance.now() - started)} ms`,
  );
  return json;
}

/** Deletes the hub and restores it `times` times, one after the other. */
async function measureRestore(label, modelId, model, times) {
  const hub = hubOf(model);
  const base = `/api/models/${modelId}`;
  const runs = {
    delete: [],
    restore: [],
    restoreHealthyData: [],
    restoreCalls: [],
    deleteCalls: [],
  };
  for (let run = 0; run < times; run++) {
    const read = await request('GET', `${base}/versions?ids=${encodeURIComponent(hub.id)}`);
    const expected = read.json?.items?.[0]?.version;
    const deleted = await request('POST', `${base}/operations`, {
      operation: {
        type: 'delete',
        targets: [{ target: { kind: 'concept', id: hub.id }, expected }],
      },
    });
    if (deleted.status !== 200) {
      throw new Error(`the delete answered HTTP ${deleted.status}: ${deleted.json?.code ?? ''}`);
    }
    const restored = await request('POST', `${base}/operations`, {
      operation: deleted.json.inverse,
    });
    if (restored.status !== 200) {
      throw new Error(`the restore answered HTTP ${restored.status}: ${restored.json?.code ?? ''}`);
    }
    runs.delete.push(deleted.ms);
    runs.deleteCalls.push(deleted.calls);
    runs.restore.push(restored.ms);
    runs.restoreHealthyData.push(restored.healthyData);
    runs.restoreCalls.push(restored.calls);
  }
  const result = {
    relationships: hub.relationships,
    /** Every duration, in the order of the runs, to tell single outliers from a trend. */
    runs: {
      delete: runs.delete,
      restore: runs.restore,
      restoreHealthyData: runs.restoreHealthyData,
    },
    delete: summary(runs.delete),
    deleteCalls: summary(runs.deleteCalls),
    restore: summary(runs.restore),
    restoreHealthyData: summary(runs.restoreHealthyData),
    restoreCalls: summary(runs.restoreCalls),
  };
  log(
    `${label}, the element with ${hub.relationships} relationships: delete median ` +
      `${result.delete.median} ms; restore median ${result.restore.median} ms, p95 ` +
      `${result.restore.p95} ms, HealthyData median ${result.restoreHealthyData.median} ms in ` +
      `${result.restoreCalls.median} calls`,
  );
  return result;
}

const check = checkStack('test');
if (!check.ok) {
  throw new Error(check.message);
}
log(check.message);
const health = await request('GET', '/api/health');
const revision = health.json?.appApi?.revision ?? health.json?.revision ?? 'unknown';
log(`app-api revision ${revision}`);

const results = [];
{
  const model = loadArchimateFile(
    readFileSync(
      join(
        REPO_ROOT,
        'archi-master/tests/com.archimatetool.testsupport/testdata/models/Archisurance.archimate',
      ),
    ),
  ).model;
  const imported = await importModel(model, 'Archisurance.archimate');
  results.push({
    model: 'Archisurance',
    ...(await measureRestore('Archisurance', imported.id, model, TIMES)),
  });
  await request('DELETE', `/api/models/${imported.id}`);
}
if (LARGE) {
  const model = buildLargeModel(LARGE_SIZE, 2);
  const imported = await importModel(model, 'large-1.archimate');
  results.push({
    model: `large (${imported.counts.triples} triples)`,
    ...(await measureRestore(
      'the large model',
      imported.id,
      model,
      Math.max(3, Math.round(TIMES / 3)),
    )),
  });
  await request('DELETE', `/api/models/${imported.id}`);
}

const outputDir = join(REPO_ROOT, 'test-results', 'measurements');
mkdirSync(outputDir, { recursive: true });
const output = join(outputDir, LABEL === undefined ? 'restore.json' : `restore-${LABEL}.json`);
writeFileSync(
  output,
  `${JSON.stringify({ finishedAt: new Date().toISOString(), healthyData: check.message, appApi: revision, results }, null, 2)}\n`,
);
log(`results written to ${output}`);

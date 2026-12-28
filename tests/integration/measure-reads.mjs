// Read measurements on the webarchi-smoke stack (iteration 5, workset 8; docs/testing.md): the
// duration and HealthyData calls of every read route of ADR-0011, for the demo model
// (Archisurance) and the largest generated model within the capacity budget (about 197,000
// triples). Not part of the smoke suite: the import of the large model takes about a minute.
// Starts from a clean smoke stack, which is rebuilt afterwards:
//
//   pnpm stack:session bash -c 'trap "pnpm stack:test:down" EXIT; pnpm stack:test:down && pnpm stack:test:up && pnpm measure:reads'
//
// Per model it reads the model, the tree and every folder, a sample of concepts with their
// relations and views (the ones with the most relations and view references among them), every
// view, and three searches. The routes are read one at a time, so the durations do not compete.
// The results are written to test-results/measurements/reads.json.

import '../../scripts/lib/require-stack-lock.mjs';

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { loadArchimateFile, writeArchimateFile } from '../../packages/archimate-io/src/index.ts';
import { isSubtypeOf } from '../../packages/core/src/index.ts';
import { buildLargeModel } from '../../packages/core/testing/index.ts';
import { DEMO_MODEL_ID } from '../../packages/semantic-install/src/index.ts';
import { REPO_ROOT, checkStack } from '../../scripts/lib/healthydata.mjs';
import { reportedCalls } from './smoke/read-smoke.mjs';
import { installSession } from '../../scripts/lib/app-api-session.mjs';

const APP_API_URL = process.env.WEBARCHI_SMOKE_APP_API_URL ?? 'http://localhost:3201';
// Every call to the app-api carries the smoke stack's admin session (ADR-0016; the helper).
installSession({ appApiUrl: APP_API_URL });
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
const SAMPLE = 60;

const log = (message) => {
  console.log(`${new Date().toISOString().slice(11, 19)} ${message}`);
};

async function read(path) {
  const started = performance.now();
  const response = await fetch(`${APP_API_URL}${path}`, {
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(READ_TIMEOUT_MS),
  });
  const json = await response.json();
  const ms = Math.round((performance.now() - started) * 10) / 10;
  if (!response.ok) {
    throw new Error(`GET ${path} answered HTTP ${response.status}: ${json.code ?? ''}`);
  }
  return { json, ms, calls: reportedCalls(response) };
}

/** The minimum, median, 95th percentile, and maximum of a list of measurements. */
function summary(measurements) {
  const ms = measurements.map((item) => item.ms).sort((a, b) => a - b);
  const calls = measurements.map((item) => item.calls).sort((a, b) => a - b);
  const at = (list, fraction) =>
    list[Math.min(list.length - 1, Math.floor(list.length * fraction))];
  return {
    count: measurements.length,
    ms: { min: ms[0], median: at(ms, 0.5), p95: at(ms, 0.95), max: ms.at(-1) },
    calls: { min: calls[0], median: at(calls, 0.5), max: calls.at(-1) },
  };
}

const list = (object, name) => (Array.isArray(object?.[name]) ? object[name] : []);

/** The folders, concepts, and views of a model, with what makes a read of each heavy. */
function inventory(model) {
  const folders = [];
  const concepts = [];
  const views = [];
  const visit = (folder) => {
    folders.push({
      id: folder.id,
      items: list(folder, 'folders').length + list(folder, 'elements').length,
    });
    list(folder, 'folders').forEach(visit);
    for (const element of list(folder, 'elements')) {
      if (isSubtypeOf(element.eClass, 'DiagramModel')) {
        let components = 0;
        const count = (object) => {
          for (const child of list(object, 'children')) {
            components += 1 + list(child, 'sourceConnections').length;
            count(child);
          }
        };
        count(element);
        views.push({ id: element.id, components });
      } else {
        concepts.push(element);
      }
    }
  };
  model.folders.forEach(visit);
  const relations = new Map();
  for (const concept of concepts) {
    for (const end of [concept.source, concept.target]) {
      if (typeof end === 'string') {
        relations.set(end, (relations.get(end) ?? 0) + 1);
      }
    }
  }
  // The sample: the concepts with the most relations, then every k-th of the rest.
  const byRelations = [...concepts].sort(
    (a, b) => (relations.get(b.id) ?? 0) - (relations.get(a.id) ?? 0),
  );
  const step = Math.max(1, Math.floor(byRelations.length / (SAMPLE / 2)));
  const sample = [
    ...byRelations.slice(0, SAMPLE / 2),
    ...byRelations.slice(SAMPLE / 2).filter((_, index) => index % step === 0),
  ].slice(0, SAMPLE);
  return { folders, concepts, views, sample, relations };
}

async function measureModel(label, id, model) {
  const { folders, concepts, views, sample, relations } = inventory(model);
  log(`${label}: ${folders.length} folders, ${concepts.length} concepts, ${views.length} views`);
  const result = {
    label,
    id,
    folders: folders.length,
    concepts: concepts.length,
    views: views.length,
  };

  result.model = await read(`/api/models/${id}`);
  delete result.model.json;
  const tree = await read(`/api/models/${id}/tree`);
  result.tree = { ms: tree.ms, calls: tree.calls };

  const folderReads = [];
  for (const folder of folders) {
    const measured = await read(`/api/models/${id}/tree/${encodeURIComponent(folder.id)}`);
    folderReads.push({
      id: folder.id,
      items: folder.items,
      ms: measured.ms,
      calls: measured.calls,
    });
  }
  const largestFolder = [...folderReads].sort((a, b) => b.items - a.items)[0];
  result.folder = { ...summary(folderReads), largest: largestFolder };
  log(`${label}: folders ${JSON.stringify(result.folder)}`);

  for (const route of ['', '/relations', '/views']) {
    const reads = [];
    for (const concept of sample) {
      const measured = await read(
        `/api/models/${id}/concepts/${encodeURIComponent(concept.id)}${route}`,
      );
      reads.push({
        id: concept.id,
        relations: relations.get(concept.id) ?? 0,
        ms: measured.ms,
        calls: measured.calls,
      });
    }
    const name = route === '' ? 'concept' : route.slice(1);
    result[name] = { ...summary(reads), mostRelations: reads[0] };
    log(`${label}: ${name} ${JSON.stringify(result[name])}`);
  }

  const viewReads = [];
  for (const view of views) {
    const measured = await read(`/api/models/${id}/views/${encodeURIComponent(view.id)}`);
    viewReads.push({
      id: view.id,
      components: view.components,
      ms: measured.ms,
      calls: measured.calls,
    });
  }
  result.view = {
    ...summary(viewReads),
    largest: [...viewReads].sort((a, b) => b.components - a.components)[0],
  };
  log(`${label}: views ${JSON.stringify(result.view)}`);

  result.search = {};
  for (const [name, query] of [
    ['names', 'text=a'],
    ['documentation and properties', 'text=a&in=documentation,properties'],
    ['one concept type', 'types=BusinessActor'],
  ]) {
    const measured = await read(`/api/models/${id}/search?${query}`);
    result.search[name] = {
      ms: measured.ms,
      calls: measured.calls,
      matches: measured.json.matches.length,
    };
  }
  log(`${label}: search ${JSON.stringify(result.search)}`);
  return result;
}

const check = checkStack('test');
if (!check.ok) {
  throw new Error(check.message);
}
log(check.message);

const archisurance = loadArchimateFile(
  readFileSync(
    join(
      REPO_ROOT,
      'archi-master/tests/com.archimatetool.testsupport/testdata/models/Archisurance.archimate',
    ),
  ),
).model;
const results = [await measureModel('Archisurance (the demo model)', DEMO_MODEL_ID, archisurance)];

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
results.push({
  ...(await measureModel(
    `the large model (${imported.counts.triples} triples)`,
    imported.id,
    large,
  )),
  triples: imported.counts.triples,
});

const outputDir = join(REPO_ROOT, 'test-results', 'measurements');
mkdirSync(outputDir, { recursive: true });
const output = join(outputDir, 'reads.json');
writeFileSync(
  output,
  `${JSON.stringify({ finishedAt: new Date().toISOString(), healthyData: check.message, results }, null, 2)}\n`,
);
log(`results written to ${output}`);

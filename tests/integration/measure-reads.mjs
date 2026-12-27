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

import { readFileSync } from 'node:fs';

import { loadArchimateFile } from '../../packages/archimate-io/src/index.ts';
import { isSubtypeOf } from '../../packages/core/src/index.ts';
import { DEMO_MODEL_ID } from '../../packages/semantic-install/src/index.ts';
import {
  admin,
  foundBy,
  largeModel,
  list,
  log,
  runningTrilibre,
  summaryOf,
  writeResults,
} from './measuring.mjs';
import { MODEL_FILES } from './smoke/models.mjs';

/** @typedef {import('./measuring.mjs').ArchimateModel} ArchimateModel */
/** @typedef {import('./measuring.mjs').Folder} Folder */

const SAMPLE = 60;

/**
 * One read: how long it took, and with how many calls to Trilibre.
 * @param {string} path
 */
async function read(path) {
  const { json, ms, trilibre } = await admin.read(path);
  return { json, ms, calls: trilibre?.calls ?? Number.NaN };
}

/**
 * The durations of the reads of one route, and their calls.
 * @param {readonly { ms: number, calls: number }[]} reads
 */
function summary(reads) {
  const { count, ...ms } = summaryOf(reads.map((read) => read.ms));
  const { min, median, max } = summaryOf(reads.map(({ calls }) => calls));
  return { count, ms, calls: { min, median, max } };
}

/**
 * The folders, concepts, and views of a model, with what makes a read of each heavy. They are in the
 * order of the model tree, a folder's subfolders before its own content, and the sample depends on
 * it: the `inventory` of the edits (measuring.mjs) has another order, and views of one kind only.
 * @param {ArchimateModel} model
 */
function contentToRead(model) {
  /** @type {{ id: string, items: number }[]} */
  const folders = [];
  /** @type {{ id: string, ends: string[] }[]} */
  const concepts = [];
  /** @type {{ id: string, components: number }[]} */
  const views = [];
  const visit = (/** @type {Folder} */ folder) => {
    folders.push({
      id: folder.id,
      items: folder.folders.length + folder.elements.length,
    });
    folder.folders.forEach(visit);
    for (const element of folder.elements) {
      if (isSubtypeOf(element.eClass, 'DiagramModel')) {
        let components = 0;
        const count = (/** @type {any} */ object) => {
          for (const child of list(object, 'children')) {
            components += 1 + list(child, 'sourceConnections').length;
            count(child);
          }
        };
        count(element);
        views.push({ id: element.id, components });
      } else {
        const { source, target } = /** @type {{ source?: string, target?: string }} */ (element);
        concepts.push({
          id: element.id,
          ends: [source, target].filter((end) => end !== undefined),
        });
      }
    }
  };
  model.folders.forEach(visit);
  /** @type {Map<string, number>} */
  const relations = new Map();
  for (const end of concepts.flatMap(({ ends }) => ends)) {
    relations.set(end, (relations.get(end) ?? 0) + 1);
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

/**
 * @param {string} label
 * @param {string} id
 * @param {ArchimateModel} model
 */
async function measureModel(label, id, model) {
  const { folders, concepts, views, sample, relations } = contentToRead(model);
  log(`${label}: ${folders.length} folders, ${concepts.length} concepts, ${views.length} views`);
  const details = await read(`/api/models/${id}`);
  const tree = await read(`/api/models/${id}/tree`);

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
  const folder = {
    ...summary(folderReads),
    largest: [...folderReads].sort((a, b) => b.items - a.items)[0],
  };
  log(`${label}: folders ${JSON.stringify(folder)}`);

  /** @type {Record<string, object>} */
  const concept = {};
  for (const route of ['', '/relations', '/views']) {
    const reads = [];
    for (const sampled of sample) {
      const measured = await read(
        `/api/models/${id}/concepts/${encodeURIComponent(sampled.id)}${route}`,
      );
      reads.push({
        id: sampled.id,
        relations: relations.get(sampled.id) ?? 0,
        ms: measured.ms,
        calls: measured.calls,
      });
    }
    const name = route === '' ? 'concept' : route.slice(1);
    concept[name] = { ...summary(reads), mostRelations: reads[0] };
    log(`${label}: ${name} ${JSON.stringify(concept[name])}`);
  }

  const viewReads = [];
  for (const { id: viewId, components } of views) {
    const measured = await read(`/api/models/${id}/views/${encodeURIComponent(viewId)}`);
    viewReads.push({
      id: viewId,
      components,
      ms: measured.ms,
      calls: measured.calls,
    });
  }
  const view = {
    ...summary(viewReads),
    largest: [...viewReads].sort((a, b) => b.components - a.components)[0],
  };
  log(`${label}: views ${JSON.stringify(view)}`);

  /** @type {Record<string, object>} */
  const search = {};
  for (const [name, query] of /** @type {const} */ ([
    ['names', 'text=a'],
    ['documentation and properties', 'text=a&in=documentation,properties'],
    ['one concept type', 'types=BusinessActor'],
  ])) {
    const { json, ms, calls } = await read(`/api/models/${id}/search?${query}`);
    search[name] = { ms, calls, ...foundBy(json) };
  }
  log(`${label}: search ${JSON.stringify(search)}`);
  return {
    label,
    id,
    folders: folders.length,
    concepts: concepts.length,
    views: views.length,
    model: { ms: details.ms, calls: details.calls },
    tree: { ms: tree.ms, calls: tree.calls },
    folder,
    ...concept,
    view,
    search,
  };
}

const healthyData = runningTrilibre();
log(healthyData);

const { model: archisurance } = loadArchimateFile(readFileSync(MODEL_FILES.archisurance.path));
/** @type {object[]} */
const results = [await measureModel('Archisurance (the demo model)', DEMO_MODEL_ID, archisurance)];

const large = largeModel();
const { json: imported } = await admin.importModel(large, 'large.archimate');
const { triples } = imported.counts;
const measured = await measureModel(`the large model (${triples} triples)`, imported.id, large);
results.push({ ...measured, triples });

writeResults('reads', { healthyData, results });

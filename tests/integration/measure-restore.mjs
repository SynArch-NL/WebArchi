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

import { readFileSync } from 'node:fs';

import { loadArchimateFile } from '../../packages/archimate-io/src/index.ts';
import {
  admin,
  inventory,
  largeModel,
  log,
  runningTrilibre,
  summaryOf,
  writeResults,
} from './measuring.mjs';
import { MODEL_FILES } from './smoke/models.mjs';

const TIMES = Number(process.env.WEBARCHI_RESTORE_TIMES ?? 30);
const LARGE = process.env.WEBARCHI_RESTORE_LARGE === '1';
const LABEL = process.env.WEBARCHI_RESTORE_LABEL;

/**
 * Trilibre's part of an answer, which these measurements are about.
 * @param {import('./measuring.mjs').Answer} answer
 */
function trilibreOf({ trilibre }) {
  if (trilibre === undefined) {
    throw new Error('the app-api did not report its calls to Trilibre');
  }
  return trilibre;
}

/**
 * Deletes the element with the most relationships and restores it `times` times, one after the other.
 * @param {string} label
 * @param {string} modelId
 * @param {import('./measuring.mjs').ArchimateModel} model
 * @param {number} times
 */
async function measureRestore(label, modelId, model, times) {
  const { hub, degree } = inventory(model);
  const relationships = degree(hub.id);
  const deletes = [];
  const restores = [];
  for (let run = 0; run < times; run++) {
    const { json: versions } = await admin.read(
      `/api/models/${modelId}/versions?ids=${encodeURIComponent(hub.id)}`,
    );
    const deleted = await admin.operate(modelId, {
      type: 'delete',
      targets: [{ target: { kind: 'concept', id: hub.id }, expected: versions.items[0].version }],
    });
    deletes.push(deleted);
    restores.push(await admin.operate(modelId, deleted.json.inverse));
  }
  /** Every duration, in the order of the runs, to tell single outliers from a trend. */
  const runs = {
    delete: deletes.map(({ ms }) => ms),
    restore: restores.map(({ ms }) => ms),
    restoreHealthyData: restores.map((answer) => trilibreOf(answer).ms),
  };
  const result = {
    relationships,
    runs,
    delete: summaryOf(runs.delete),
    deleteCalls: summaryOf(deletes.map((answer) => trilibreOf(answer).calls)),
    restore: summaryOf(runs.restore),
    restoreHealthyData: summaryOf(runs.restoreHealthyData),
    restoreCalls: summaryOf(restores.map((answer) => trilibreOf(answer).calls)),
  };
  log(
    `${label}, the element with ${relationships} relationships: delete median ` +
      `${result.delete.median} ms; restore median ${result.restore.median} ms, p95 ` +
      `${result.restore.p95} ms, Trilibre median ${result.restoreHealthyData.median} ms in ` +
      `${result.restoreCalls.median} calls`,
  );
  return result;
}

const healthyData = runningTrilibre();
log(healthyData);
const { json: health } = await admin.read('/api/health');
const revision = health.appApi?.revision ?? health.revision ?? 'unknown';
log(`app-api revision ${revision}`);

/** @type {object[]} */
const results = [];
/** Writes what is measured so far: before each delete of a model, whose failure ends the script. */
const writeMeasured = () => {
  writeResults(LABEL === undefined ? 'restore' : `restore-${LABEL}`, {
    healthyData,
    appApi: revision,
    results,
  });
};
{
  const { model } = loadArchimateFile(readFileSync(MODEL_FILES.archisurance.path));
  const { json: imported } = await admin.importModel(model, MODEL_FILES.archisurance.name);
  results.push({
    model: 'Archisurance',
    ...(await measureRestore('Archisurance', imported.id, model, TIMES)),
  });
  writeMeasured();
  await admin.deleteModel(imported.id);
}
if (LARGE) {
  const model = largeModel();
  const { json: imported } = await admin.importModel(model, 'large-1.archimate');
  const times = Math.max(3, Math.round(TIMES / 3));
  results.push({
    model: `large (${imported.counts.triples} triples)`,
    ...(await measureRestore('the large model', imported.id, model, times)),
  });
  writeMeasured();
  await admin.deleteModel(imported.id);
}

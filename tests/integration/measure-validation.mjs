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

import { DEMO_MODEL_ID } from '../../packages/semantic-install/src/index.ts';
import { withCleanUp } from '../../scripts/lib/smoke-runner.mjs';
import { admin, largeModel, log, readsOf, runningTrilibre, writeResults } from './measuring.mjs';

const TIMES = Number(process.env.WEBARCHI_VALIDATION_TIMES ?? 5);

/**
 * @param {string} label
 * @param {string} id
 */
async function measureModel(label, id) {
  const validation = [];
  const exports = [];
  let issues = 0;
  for (let time = 0; time < TIMES; time++) {
    const measured = await admin.read(`/api/models/${id}/validation`);
    issues = measured.json.issues.length;
    validation.push(measured);
    exports.push(await admin.read(`/api/models/${id}/export`));
  }
  const result = { label, issues, validation: readsOf(validation), export: readsOf(exports) };
  log(`${label}: ${JSON.stringify(result)}`);
  return result;
}

const healthyData = runningTrilibre();
log(healthyData);

/** @type {object[]} */
const results = [await measureModel('Archisurance (the demo model)', DEMO_MODEL_ID)];

const { json: large } = await admin.importModel(largeModel(), 'large.archimate');
const { triples } = large.counts;
await withCleanUp(
  async () => {
    const measured = await measureModel(`the large model (${triples} triples)`, large.id);
    results.push({ ...measured, triples });
    // Before the delete, whose failure ends the script.
    writeResults('validation', { healthyData, results });
  },
  () => admin.deleteModel(large.id),
);

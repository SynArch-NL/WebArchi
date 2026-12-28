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

import { readFileSync } from 'node:fs';

import { DEMO_MODEL_ID } from '../../packages/semantic-install/src/index.ts';
import { withCleanUp } from '../../scripts/lib/smoke-runner.mjs';
import {
  admin,
  answered,
  largeModel,
  log,
  readsOf,
  runningTrilibre,
  timesOf,
  writeResults,
} from './measuring.mjs';
import { MODEL_FILES } from './smoke/models.mjs';

/** @typedef {import('./measuring.mjs').Answer} Answer */

const TIMES = Number(process.env.WEBARCHI_EXCHANGE_TIMES ?? 5);

/** The reads of one kind of file, with the size of the last. @param {Answer[]} answers */
const filesOf = (answers) => ({ ...readsOf(answers), bytes: answers.at(-1)?.bytes.length });

/**
 * @param {string} label
 * @param {string} id
 */
async function measureExports(label, id) {
  const archimate = [];
  const exchange = [];
  const unvalidated = [];
  const csv = [];
  for (let time = 0; time < TIMES; time++) {
    archimate.push(await admin.read(`/api/models/${id}/export`));
    csv.push(await admin.read(`/api/models/${id}/export?format=csv`));
    exchange.push(await admin.read(`/api/models/${id}/export?format=exchange&language=en`));
    unvalidated.push(
      await admin.read(`/api/models/${id}/export?format=exchange&language=en&validate=false`),
    );
  }
  const result = {
    label,
    archimate: filesOf(archimate),
    exchange: filesOf(exchange),
    exchangeWithoutValidation: filesOf(unvalidated),
    csv: filesOf(csv),
  };
  log(`${label}: ${JSON.stringify(result)}`);
  return { result, exchangeFile: /** @type {Answer} */ (exchange.at(-1)).bytes };
}

const healthyData = runningTrilibre();
log(healthyData);

/** @type {object[]} */
const results = [];
/**
 * @param {string} label
 * @param {number[]} durations
 */
const report = (label, durations) => {
  const result = { label, ...timesOf(durations) };
  log(JSON.stringify(result));
  results.push(result);
};
const demo = await measureExports('Archisurance (the demo model)', DEMO_MODEL_ID);
results.push(demo.result);

// The import of Archisurance's exchange file, each into a new model that is deleted again.
const imports = [];
for (let time = 0; time < TIMES; time++) {
  const { json, ms } = await admin.importFile(demo.exchangeFile, 'Archisurance.xml');
  imports.push(ms);
  await admin.deleteModel(json.id);
}
report("the import of Archisurance's exchange file", imports);

// The import of Archisurance into an empty model, and into the model it gave with update, each
// into a new model that is deleted again (iteration 17, workset 6).
const archisurance = readFileSync(MODEL_FILES.archisurance.path);
/**
 * A request that has to answer this status.
 * @param {number} status
 * @param {string} method
 * @param {string} path
 * @param {unknown} [body]
 */
const send = async (status, method, path, body) =>
  answered(await admin.request(method, path, body), status, `${method} ${path}`);
/** @type {number[]} */
const intoEmpty = [];
/** @type {number[]} */
const intoItself = [];
for (let time = 0; time < TIMES; time++) {
  const { id } = (await send(201, 'POST', '/api/models', { name: 'Measured' })).json;
  const path = `/api/models/${id}/import`;
  intoEmpty.push((await send(200, 'POST', path, archisurance)).ms);
  intoItself.push((await send(200, 'POST', `${path}?update=true`, archisurance)).ms);
  await admin.deleteModel(id);
}
report('Archisurance into an empty model', intoEmpty);
report('Archisurance into itself with update', intoItself);

// Templates (workset 11): Save As Template of the demo model without thumbnails and with 17
// small thumbnails, the download of the template, and a new model from it, each deleted again.
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]).toString(
  'base64',
);
const template = { modelId: DEMO_MODEL_ID, name: 'Measured template' };
const thumbnails = Array.from({ length: 17 }, (_, index) => ({ number: index + 1, png: PNG }));
/** @type {number[]} */
const save = [];
/** @type {number[]} */
const saveWithThumbnails = [];
/** @type {number[]} */
const download = [];
/** @type {number[]} */
const newModel = [];
for (let time = 0; time < TIMES; time++) {
  const plain = await send(201, 'POST', '/api/templates', template);
  save.push(plain.ms);
  const withThumbnails = await send(201, 'POST', '/api/templates', { ...template, thumbnails });
  saveWithThumbnails.push(withThumbnails.ms);
  download.push((await admin.read(`/api/templates/${withThumbnails.json.id}/export`)).ms);
  const created = await send(201, 'POST', '/api/models', { templateId: plain.json.id });
  newModel.push(created.ms);
  await admin.deleteModel(created.json.id);
  for (const { json } of [plain, withThumbnails]) {
    await send(204, 'DELETE', `/api/templates/${json.id}`);
  }
}
report('Save As Template of Archisurance, without thumbnails', save);
report('Save As Template of Archisurance, with 17 thumbnails', saveWithThumbnails);
report('the download of that template', download);
report('a new model from the template', newModel);

const { json: large } = await admin.importModel(largeModel(), 'large.archimate');
const { triples } = large.counts;
await withCleanUp(
  async () => {
    const { result } = await measureExports(`the large model (${triples} triples)`, large.id);
    results.push({ ...result, triples });
    // Before the delete, whose failure ends the script.
    writeResults('exchange', { healthyData, results });
  },
  () => admin.deleteModel(large.id),
);

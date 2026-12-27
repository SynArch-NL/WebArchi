// The models that the smoke suite works with: the files that it imports, the import and the export of
// one as any caller, and the list of what the suite stores and deletes again at its end. And the step
// of a new model.

import { loadArchimateFile } from '../../../packages/archimate-io/src/index.ts';
import { DEMO_MODEL_ID } from '../../../packages/semantic-install/src/index.ts';
import { REPO_ROOT } from '../../../scripts/lib/healthydata.mjs';
import { assert, withinBudget } from '../../../scripts/lib/smoke-runner.mjs';
import { JSON_HEADERS } from './clients.mjs';

/** @typedef {import('./clients.mjs').Client} Client */

/** The folder of Archi's own tests, with the files that they read. */
export const ARCHI_TESTS = `${REPO_ROOT}/archi-master/tests`;
const FIXTURES = `${REPO_ROOT}/packages/archimate-io/test/fixtures`;

/** The model files that more than one part of the suite reads, with the names that it imports them by. */
export const MODEL_FILES = Object.freeze({
  archisurance: Object.freeze({
    name: 'Archisurance.archimate',
    path: `${ARCHI_TESTS}/com.archimatetool.testsupport/testdata/models/Archisurance.archimate`,
  }),
  kitchenSink: Object.freeze({
    name: 'kitchen-sink.saved.archimate',
    path: `${FIXTURES}/kitchen-sink/kitchen-sink.saved.archimate`,
  }),
  edgeCases: Object.freeze({
    name: 'edge-cases.archimate',
    path: `${FIXTURES}/archi-5.5/edge-cases.archimate`,
  }),
});

/**
 * The import and the export of a model, and the models that the suite stores.
 * @param {object} options
 * @param {string} options.appApiUrl
 * @param {number} options.readBudgetMs the hard limit of a read
 * @param {number} options.writeBudgetMs the hard limit of a write, with its validation
 */
export function createModels({ appApiUrl, readBudgetMs, writeBudgetMs }) {
  /** @type {string[]} */
  const stored = [];
  return {
    /** The IDs of the models that the suite stores, which its last steps delete again. */
    stored: /** @type {readonly string[]} */ (stored),
    /**
     * Has the last steps delete a model that a step stored.
     * @param {string} id
     */
    keep(id) {
      stored.push(id);
    },
    /**
     * Imports a file, whatever the app-api answers, and keeps the model that it stored.
     * @param {Pick<Client, 'fetch'>} client
     * @param {Uint8Array} bytes
     * @param {string} fileName
     */
    async importModel(client, bytes, fileName) {
      const started = performance.now();
      const response = await client.fetch(
        `${appApiUrl}/api/models/import?fileName=${encodeURIComponent(fileName)}`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/octet-stream', accept: 'application/json' },
          body: bytes,
          signal: AbortSignal.timeout(writeBudgetMs),
        },
      );
      const json = /** @type {any} */ (await response.json());
      if (response.status === 201) {
        stored.push(json.id);
      }
      return { response, json, durationMs: performance.now() - started };
    },
    /**
     * The model file of a stored model.
     * @param {Pick<Client, 'fetch'>} client
     * @param {string} id
     */
    async exportModel(client, id) {
      const started = performance.now();
      const response = await client.fetch(`${appApiUrl}/api/models/${id}/export`, {
        signal: AbortSignal.timeout(readBudgetMs),
      });
      assert(response.ok, `export of ${id} answered HTTP ${response.status}`);
      const bytes = new Uint8Array(await response.arrayBuffer());
      return { response, bytes, durationMs: performance.now() - started };
    },
    /**
     * The Open Group exchange file of a stored model.
     * @param {Pick<Client, 'fetch'>} client
     * @param {string} id
     */
    async exportExchange(client, id) {
      const started = performance.now();
      return withinBudget(`the exchange export of ${id}`, readBudgetMs, async (signal) => {
        const response = await client.fetch(
          `${appApiUrl}/api/models/${id}/export?format=exchange&language=en`,
          { signal },
        );
        assert(response.ok, `the exchange export of ${id} answered HTTP ${response.status}`);
        const contentType = response.headers.get('content-type') ?? '';
        assert(contentType.startsWith('application/xml'), `the export is ${contentType}`);
        return { text: await response.text(), durationMs: performance.now() - started };
      });
    },
  };
}

/**
 * The step of a new model.
 * @param {import('./context.mjs').SmokeContext} context
 */
export async function newModelStep({
  step,
  appApiUrl,
  readBudgetMs,
  writeBudgetMs,
  clients: { admin },
  models,
}) {
  // A new model as Archi creates one, and the delete of a model (iteration 9).
  await step('app-api creates a model as Archi does, and deletes it again', async () => {
    const started = performance.now();
    const response = await admin.fetch(`${appApiUrl}/api/models`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ name: 'Smoke model' }),
      signal: AbortSignal.timeout(writeBudgetMs),
    });
    const created = /** @type {any} */ (await response.json());
    assert(
      response.status === 201,
      `the create answered HTTP ${response.status}: ${created.code ?? ''}`,
    );
    const createMs = performance.now() - started;
    const { json: tree } = await admin.getJson(`${appApiUrl}/api/models/${created.id}/tree`);
    assert(tree.items.length === 9, `the new model has ${tree.items.length} top-level folders`);
    const views = tree.items.find((/** @type {any} */ item) => item.folderType === 'diagrams');
    const { json: content } = await admin.getJson(
      `${appApiUrl}/api/models/${created.id}/tree/${views.id}`,
    );
    assert(
      content.items.length === 1 && content.items[0].name === 'Default View',
      'the new model has no "Default View"',
    );
    const { bytes } = await models.exportModel(admin, created.id);
    const file = loadArchimateFile(bytes);
    assert(file.modelCheck.length === 0, "Archi's checker refuses the exported new model");
    const deleted = await admin.fetch(`${appApiUrl}/api/models/${created.id}`, {
      method: 'DELETE',
      signal: AbortSignal.timeout(writeBudgetMs),
    });
    assert(deleted.status === 204, `the delete answered HTTP ${deleted.status}`);
    const gone = await admin.fetch(`${appApiUrl}/api/models/${created.id}`, {
      signal: AbortSignal.timeout(readBudgetMs),
    });
    assert(gone.status === 404, `the deleted model answered HTTP ${gone.status}`);
    return `create ${Math.round(createMs)} ms`;
  });
}

/**
 * The step that deletes what the suite stored.
 * @param {import('./context.mjs').SmokeContext} context
 */
export async function deleteModelsStep({
  step,
  appApiUrl,
  writeBudgetMs,
  clients: { admin },
  models,
}) {
  // The suite leaves the smoke stack with the demo model only, as it found it.
  await step('app-api deletes the models that the suite imported', async () => {
    const { stored } = models;
    /** @type {number[]} */
    const durations = [];
    for (const id of stored) {
      const started = performance.now();
      const remove = () =>
        admin.fetch(`${appApiUrl}/api/models/${id}`, {
          method: 'DELETE',
          signal: AbortSignal.timeout(writeBudgetMs),
        });
      let response = await remove();
      if (response.status === 403) {
        // A model another role of the suite imported: the admin gives themselves owner, visibly,
        // as a grant administrator does (decision 5.11), and deletes it then.
        const self = await admin.fetch(`${appApiUrl}/api/models/${id}/access/${admin.id}`, {
          method: 'PUT',
          headers: JSON_HEADERS,
          body: JSON.stringify({ role: 'owner' }),
          signal: AbortSignal.timeout(writeBudgetMs),
        });
        assert(self.status === 200, `the admin's own grant on ${id} answered HTTP ${self.status}`);
        response = await remove();
      }
      assert(response.status === 204, `the delete of ${id} answered HTTP ${response.status}`);
      durations.push(performance.now() - started);
    }
    const { json } = await admin.getJson(`${appApiUrl}/api/models`);
    const left = json.items.filter((/** @type {any} */ item) => stored.includes(item.id));
    assert(left.length === 0, `${left.length} deleted models are still listed`);
    assert(
      json.items.some((/** @type {any} */ item) => item.id === DEMO_MODEL_ID),
      'the demo model is no longer listed',
    );
    return `${stored.length} models, the slowest in ${Math.round(Math.max(...durations))} ms`;
  });
}

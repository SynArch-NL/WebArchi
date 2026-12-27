// The model of the access matrix (ADR-0016, iteration 20 workset 6b): the owner imports it, shares it
// with the reader and the editor, and saves a template of it. Beside the matrix (access-matrix.mjs),
// the roles list it, paste from it (#289), and edit it, and the owner deletes it at the end.

import {
  parseAuditLines,
  readHealthyDataLog,
} from '../../../scripts/lib/healthydata-certificates.mjs';
import { assert, withCleanUp } from '../../../scripts/lib/smoke-runner.mjs';
import { MATRIX_IMAGE, matrixModelFile } from '../access-calls.mjs';
import { JSON_HEADERS } from './clients.mjs';

/** @typedef {import('./context.mjs').SmokeContext} SmokeContext */
/** @typedef {{ id: string }} Listed */

/**
 * The step that makes the model and its template, for the matrix and the steps after it.
 * @param {SmokeContext} context
 */
export async function matrixModelStep({ step, appApiUrl, clients, shared }) {
  const { owner } = clients;
  await step(
    'the owner of the suite imports the matrix model, shares it with the reader and the editor, and saves a template of it',
    async () => {
      const model = await owner.callJson(
        `${appApiUrl}/api/models/import?fileName=SmokeMatrix.archimate`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/octet-stream' },
          body: matrixModelFile(),
        },
      );
      assert(
        model.response.status === 201,
        `the import answered HTTP ${model.response.status}: ${model.json.code ?? ''}`,
      );
      const modelId = model.json.id;
      shared.give('matrixModel', { id: modelId });
      const image = await owner.callJson(`${appApiUrl}/api/models/${modelId}/operations`, {
        method: 'POST',
        headers: JSON_HEADERS,
        body: JSON.stringify({ operation: { type: 'addImage', ...MATRIX_IMAGE } }),
      });
      assert(
        image.response.status === 200 && image.json.image === MATRIX_IMAGE.path,
        `the image answered HTTP ${image.response.status} ${JSON.stringify(image.json)}`,
      );
      for (const role of /** @type {const} */ (['reader', 'editor'])) {
        const given = await owner.callJson(
          `${appApiUrl}/api/models/${modelId}/access/${clients[role].id}`,
          { method: 'PUT', headers: JSON_HEADERS, body: JSON.stringify({ role }) },
        );
        assert(
          given.response.status === 200,
          `the grant of ${role} answered HTTP ${given.response.status}`,
        );
      }
      const template = await owner.callJson(`${appApiUrl}/api/templates`, {
        method: 'POST',
        headers: JSON_HEADERS,
        body: JSON.stringify({
          modelId,
          name: 'Smoke matrix template',
          thumbnails: [{ number: 1, png: MATRIX_IMAGE.data }],
        }),
      });
      assert(
        template.response.status === 201 && template.json.access.owner === true,
        `the template answered HTTP ${template.response.status}: ${template.json?.code ?? ''}`,
      );
      shared.give('matrixTemplate', { id: template.json.id });
      return `model ${modelId}, template ${template.json.id}`;
    },
  );
}

/**
 * The steps of the roles on the shared model, beside the matrix.
 * @param {SmokeContext} context
 */
export async function matrixModelRoleSteps({
  step,
  appApiUrl,
  writeBudgetMs,
  clientCertificatesApply,
  clients,
  shared,
}) {
  const { nobody, editor, owner } = clients;
  await step('app-api lists the matrix model to each role as the role sees it', async () => {
    const { id: modelId } = shared.need('matrixModel');
    /** @type {Record<string, any>} */
    const seen = {};
    for (const role of /** @type {const} */ ([
      'nobody',
      'reader',
      'editor',
      'owner',
      'modeladmin',
      'admin',
    ])) {
      const { response, json } = await clients[role].callJson(`${appApiUrl}/api/models`);
      assert(response.status === 200, `the list as ${role} answered HTTP ${response.status}`);
      seen[role] = json.items.find((/** @type {Listed} */ item) => item.id === modelId)?.access;
    }
    assert(seen.nobody === undefined, 'a user without a grant sees the matrix model');
    assert(
      seen.reader?.role === 'reader' && seen.reader.manage === false,
      `the reader sees ${JSON.stringify(seen.reader)}`,
    );
    assert(seen.editor?.role === 'editor', `the editor sees ${JSON.stringify(seen.editor)}`);
    assert(
      seen.owner?.role === 'owner' && seen.owner.manage === true,
      `the owner sees ${JSON.stringify(seen.owner)}`,
    );
    for (const role of ['modeladmin', 'admin']) {
      assert(
        seen[role]?.role === null && seen[role].manage === true,
        `${role} sees ${JSON.stringify(seen[role])}`,
      );
    }
    const { id: templateId } = shared.need('matrixTemplate');
    const templates = await nobody.callJson(`${appApiUrl}/api/templates`);
    const listed = templates.json.items.find(
      (/** @type {Listed} */ item) => item.id === templateId,
    );
    assert(
      listed?.access.owner === false && listed.access.manage === false,
      `a user sees the template as ${JSON.stringify(listed?.access)}`,
    );
    return 'nobody: hidden; reader, editor, owner: their role; model admin and admin: no role, manage';
  });

  await step(
    'a paste that names the matrix model as the model copied from gets its image as its editor, and not without a grant or as its reader',
    async () => {
      const { id: modelId } = shared.need('matrixModel');
      // A model that a request names in its body is authorised like the one in its path (#289):
      // the paste reads the images of its snapshot from the model that the snapshot names, for a
      // caller with the role of a copy on it, and leaves them out otherwise.
      const path = 'images/smoke-paste.png';
      const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
      const added = await owner.callJson(`${appApiUrl}/api/models/${modelId}/operations`, {
        method: 'POST',
        headers: JSON_HEADERS,
        body: JSON.stringify({
          operation: { type: 'addImage', path, data: png.toString('base64') },
        }),
      });
      assert(
        added.response.status === 200 && added.json.image === path,
        `the owner's image answered HTTP ${added.response.status} ${JSON.stringify(added.json)}`,
      );
      /** @type {Record<string, number>} */
      const seen = {};
      for (const role of /** @type {const} */ (['nobody', 'reader', 'editor'])) {
        const caller = clients[role];
        const own = await caller.callJson(`${appApiUrl}/api/models`, {
          method: 'POST',
          headers: JSON_HEADERS,
          body: JSON.stringify({ name: `Smoke paste target of ${role}` }),
        });
        assert(own.response.status === 201, `the create answered HTTP ${own.response.status}`);
        await withCleanUp(
          async () => {
            const search = await caller.callJson(
              `${appApiUrl}/api/models/${own.json.id}/search?views=true`,
            );
            const view = search.json.matches?.find(
              (/** @type {{ kind: string }} */ match) => match.kind === 'view',
            );
            assert(view !== undefined, `the new model of ${role} shows no view`);
            const pasted = await caller.callJson(
              `${appApiUrl}/api/models/${own.json.id}/operations`,
              {
                method: 'POST',
                headers: JSON_HEADERS,
                body: JSON.stringify({
                  operation: {
                    type: 'paste',
                    view: view.id,
                    snapshot: {
                      model: modelId,
                      viewClass: 'ArchimateDiagramModel',
                      objects: [
                        {
                          eClass: 'DiagramModelImage',
                          id: 'smoke-paste',
                          imagePath: path,
                          bounds: { eClass: 'Bounds', x: 0, y: 0, width: 100, height: 100 },
                        },
                      ],
                      connections: [],
                      concepts: [],
                      profiles: [],
                    },
                    offset: { x: 0, y: 0 },
                  },
                }),
              },
            );
            assert(
              pasted.response.status === 200 && pasted.json.pasted?.length === 1,
              `the paste as ${role} answered HTTP ${pasted.response.status} ${JSON.stringify(pasted.json)}`,
            );
            const image = await caller.fetch(
              `${appApiUrl}/api/models/${own.json.id}/image?path=${encodeURIComponent(path)}`,
              {
                headers: { accept: 'application/json' },
                signal: AbortSignal.timeout(writeBudgetMs),
              },
            );
            seen[role] = image.status;
            await image.arrayBuffer();
          },
          async () => {
            const removed = await caller.fetch(`${appApiUrl}/api/models/${own.json.id}`, {
              method: 'DELETE',
              headers: { accept: 'application/json' },
              signal: AbortSignal.timeout(writeBudgetMs),
            });
            if (removed.status !== 204) {
              console.warn(
                `warning: the delete of the paste target of ${role} answered HTTP ${removed.status}`,
              );
            }
          },
        );
      }
      assert(
        seen.nobody === 404 && seen.reader === 404 && seen.editor === 200,
        `the image in the own model answered ${JSON.stringify(seen)}`,
      );
      return 'the editor: copied; a user without a grant and the reader: left out';
    },
  );

  await step(
    "the editor's edit names the editor as the model's last change and as x-on-behalf-of in Trilibre's audit line",
    async () => {
      const { id: modelId } = shared.need('matrixModel');
      const stepStarted = Date.now();
      const { json: before } = await editor.callJson(`${appApiUrl}/api/models/${modelId}`);
      const edited = await editor.callJson(`${appApiUrl}/api/models/${modelId}/operations`, {
        method: 'POST',
        headers: JSON_HEADERS,
        body: JSON.stringify({
          operation: {
            type: 'rename',
            target: { kind: 'model' },
            name: 'Smoke matrix model, renamed by the editor',
            expected: before.version,
          },
        }),
      });
      assert(
        edited.response.status === 200 && edited.json.lastChange?.by === editor.iri,
        `the edit answered HTTP ${edited.response.status}, last changed by ${edited.json?.lastChange?.by}`,
      );
      const applies = clientCertificatesApply();
      if (applies !== true) {
        return `the model names the editor; the audit log is not checked: ${applies}`;
      }
      const entries = parseAuditLines(readHealthyDataLog('test')).filter(
        (entry) =>
          entry.event === 'request' &&
          entry.client === 'webarchi-app-api' &&
          (entry.time === undefined || entry.time >= stepStarted - 1_000),
      );
      assert(
        entries.some((entry) => entry.onBehalfOf === editor.iri),
        `no audit line since this step names ${editor.iri} as onBehalfOf`,
      );
      return 'the model and the audit log name the editor';
    },
  );
}

/**
 * The step that deletes the template and the model again.
 * @param {SmokeContext} context
 */
export async function matrixModelEndStep({
  step,
  appApiUrl,
  writeBudgetMs,
  clients: { admin, owner },
  shared,
}) {
  await step(
    'the owner deletes the template and the matrix model, and their grants go with them',
    async () => {
      const { id: modelId } = shared.need('matrixModel');
      // The model goes also when no template was saved of it.
      const saved = shared.withdraw('matrixTemplate');
      if (saved !== undefined) {
        const template = await owner.fetch(`${appApiUrl}/api/templates/${saved.id}`, {
          method: 'DELETE',
          headers: { accept: 'application/json' },
          signal: AbortSignal.timeout(writeBudgetMs),
        });
        assert(
          template.status === 204,
          `the delete of the template answered HTTP ${template.status}`,
        );
      }
      const model = await owner.fetch(`${appApiUrl}/api/models/${modelId}`, {
        method: 'DELETE',
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(writeBudgetMs),
      });
      assert(model.status === 204, `the delete of the model answered HTTP ${model.status}`);
      const { json: grants } = await admin.getJson(`${appApiUrl}/api/models/${modelId}/access`);
      assert(grants.items.length === 0, `${grants.items.length} grants are left`);
      const cleanup = await admin.fetch(`${appApiUrl}/api/access/cleanup`, {
        method: 'POST',
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(writeBudgetMs),
      });
      const cleanupJson = /** @type {any} */ (await cleanup.json());
      assert(cleanup.status === 200, `the cleanup answered HTTP ${cleanup.status}`);
      return `no grants left; the cleanup removed ${cleanupJson.removed}`;
    },
  );
}

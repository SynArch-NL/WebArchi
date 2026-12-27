// Templates (iteration 17): Save As Template of the demo model, the list, a thumbnail, the download and
// upload of the .architemplate file, a new model from the template and from the file, a rename, and the
// deletes, which leave no template behind.

import { loadArchimateFile } from '../../../packages/archimate-io/src/index.ts';
import { readTemplate } from '../../../packages/exchange/src/index.ts';
import { DEMO_MODEL_ID } from '../../../packages/semantic-install/src/index.ts';
import { assert, withCleanUp } from '../../../scripts/lib/smoke-runner.mjs';
import { JSON_HEADERS } from './clients.mjs';

/**
 * The step of the templates.
 * @param {import('./context.mjs').SmokeContext} context
 */
export async function templateStep({
  step,
  appApiUrl,
  readBudgetMs,
  writeBudgetMs,
  clients: { admin },
  models,
}) {
  await step(
    'app-api saves the demo model as a template and makes a new model from it',
    async () => {
      const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
      /**
       * @param {string} path
       * @param {string} method
       * @param {unknown} [body]
       */
      const json = (path, method, body) =>
        admin.callJson(`${appApiUrl}${path}`, {
          method,
          // A request without a body has no media type: Fastify refuses an empty JSON body.
          ...(body === undefined ? {} : { headers: JSON_HEADERS, body: JSON.stringify(body) }),
        });
      const started = performance.now();
      const saved = await json('/api/templates', 'POST', {
        modelId: DEMO_MODEL_ID,
        name: 'Smoke template',
        description: 'From the demo model',
        thumbnails: [{ number: 1, png: png.toString('base64') }],
      });
      assert(
        saved.response.status === 201,
        `the save answered HTTP ${saved.response.status}: ${saved.json.code ?? ''}`,
      );
      const saveMs = performance.now() - started;
      const template = saved.json;
      const templates = [template.id];
      await withCleanUp(
        async () => {
          const { json: list } = await admin.getJson(`${appApiUrl}/api/templates`);
          assert(
            list.items.some((/** @type {any} */ item) => item.id === template.id),
            'the template is not listed',
          );
          const { json: listed } = await admin.getJson(`${appApiUrl}/api/models`);
          assert(
            !listed.items.some((/** @type {any} */ item) => item.id === template.id),
            'the template is listed as a model',
          );
          const { body: thumbnail } = await admin.getText(
            `${appApiUrl}/api/templates/${template.id}/thumbnails/1`,
            'image/png',
          );
          assert(thumbnail.length > 0, 'the thumbnail is empty');

          const download = await admin.fetch(`${appApiUrl}/api/templates/${template.id}/export`, {
            signal: AbortSignal.timeout(readBudgetMs),
          });
          assert(download.ok, `the download answered HTTP ${download.status}`);
          const bytes = new Uint8Array(await download.arrayBuffer());
          const file = readTemplate(bytes);
          assert(file.manifest.name === 'Smoke template', 'the manifest has another name');
          assert(
            loadArchimateFile(file.modelFile).modelCheck.length === 0,
            "Archi's checker refuses the template's model",
          );

          const upload = await admin.fetch(
            `${appApiUrl}/api/templates/import?fileName=smoke.architemplate`,
            {
              method: 'POST',
              headers: { 'content-type': 'application/octet-stream', accept: 'application/json' },
              body: bytes,
              signal: AbortSignal.timeout(writeBudgetMs),
            },
          );
          const uploaded = /** @type {any} */ (await upload.json());
          assert(
            upload.status === 201,
            `the upload answered HTTP ${upload.status}: ${uploaded.code ?? ''}`,
          );
          templates.push(uploaded.id);

          const renamed = await json(`/api/templates/${uploaded.id}`, 'PATCH', { name: 'Renamed' });
          assert(renamed.json.name === 'Renamed', 'the rename did not take');

          const created = await json('/api/models', 'POST', { templateId: template.id });
          assert(
            created.response.status === 201,
            `the new model answered HTTP ${created.response.status}`,
          );
          models.keep(created.json.id);
          assert(
            created.json.name === '(new) Archisurance',
            `the new model is called ${created.json.name}`,
          );
          const { bytes: exported } = await models.exportModel(admin, created.json.id);
          assert(
            loadArchimateFile(exported).modelCheck.length === 0,
            "Archi's checker refuses the new model",
          );

          const opened = await models.importModel(admin, bytes, 'smoke.architemplate');
          assert(
            opened.response.status === 201,
            `the open answered HTTP ${opened.response.status}`,
          );
          assert(
            opened.json.name === '(new) Archisurance',
            `the opened model is called ${opened.json.name}`,
          );
        },
        async () => {
          for (const id of templates) {
            const deleted = await json(`/api/templates/${id}`, 'DELETE');
            assert(
              deleted.response.status === 204,
              `the delete of template ${id} answered HTTP ${deleted.response.status}`,
            );
          }
        },
      );
      const { json: after } = await admin.getJson(`${appApiUrl}/api/templates`);
      assert(
        !after.items.some((/** @type {any} */ item) => templates.includes(item.id)),
        'a deleted template is still listed',
      );
      return `save ${Math.round(saveMs)} ms`;
    },
  );
}

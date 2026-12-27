// The access to models (ADR-0016, iteration 20 worksets 6a and 6b): what the admin gives the reader
// and the editor before the parts that call as them; the owner's grant of a model that a user creates
// or imports; the grant administrator's view of a model without a grant, giving oneself access visibly,
// the last owner kept, the grants that go with the model, and the cleanup; and the admin's takeover of
// the models that a deleted user owned alone. The model that the roles share is in matrix-model.mjs.

import { readFileSync } from 'node:fs';

import { DEMO_MODEL_ID } from '../../../packages/semantic-install/src/index.ts';
import { SMOKE_MAIL_DOMAIN } from '../../../scripts/lib/app-api-secrets.mjs';
import { assert, withCleanUp } from '../../../scripts/lib/smoke-runner.mjs';
import { JSON_HEADERS } from './clients.mjs';
import { MODEL_FILES } from './models.mjs';

/** @typedef {import('./context.mjs').SmokeContext} SmokeContext */

/**
 * The step that lets the reader read the models of the read smoke.
 * @param {SmokeContext} context
 */
export async function readerAccessStep({
  step,
  appApiUrl,
  writeBudgetMs,
  clients: { admin, reader },
  shared,
}) {
  await step(
    'the admin gives the reader of the suite read access to the demo model and the imported kitchen sink',
    async () => {
      /** @param {string} id */
      const give = async (id) => {
        const response = await admin.fetch(`${appApiUrl}/api/models/${id}/access/${reader.id}`, {
          method: 'PUT',
          headers: JSON_HEADERS,
          body: JSON.stringify({ role: 'reader' }),
          signal: AbortSignal.timeout(writeBudgetMs),
        });
        assert(response.status === 200, `the grant on ${id} answered HTTP ${response.status}`);
      };
      // The demo model first: the read smoke reads it also when the kitchen sink was not imported.
      await give(DEMO_MODEL_ID);
      await give(shared.need('kitchenSink').id);
      return '2 models';
    },
  );
}

/**
 * The step that lets the editor change the model of the operations smoke.
 * @param {SmokeContext} context
 */
export async function editorAccessStep({
  step,
  appApiUrl,
  writeBudgetMs,
  clients: { admin, editor },
  shared,
}) {
  await step(
    'the admin makes the editor of the suite an editor of the imported Archisurance',
    async () => {
      const response = await admin.fetch(
        `${appApiUrl}/api/models/${shared.need('archisurance').id}/access/${editor.id}`,
        {
          method: 'PUT',
          headers: JSON_HEADERS,
          body: JSON.stringify({ role: 'editor' }),
          signal: AbortSignal.timeout(writeBudgetMs),
        },
      );
      assert(response.status === 200, `the grant answered HTTP ${response.status}`);
    },
  );
}

/**
 * The step of a new model's grants, which the admin administers without reading the model.
 * @param {SmokeContext} context
 */
export async function modelAccessStep({
  step,
  appApiUrl,
  readBudgetMs,
  writeBudgetMs,
  clients: { admin },
  signIn,
  withToken,
}) {
  await step(
    "app-api gives a model's creator its owner grant, shows the admin the grants but not the content, and keeps the last owner",
    async () => {
      const email = `smoke-owner-${Date.now().toString(36)}@${SMOKE_MAIL_DOMAIN}`;
      const password = 'a smoke password for the owner';
      const created = await admin.fetch(`${appApiUrl}/api/users`, {
        method: 'POST',
        headers: JSON_HEADERS,
        body: JSON.stringify({
          email,
          displayName: 'Smoke owner',
          level: 'user',
          password,
          mustChangePassword: false,
        }),
        signal: AbortSignal.timeout(writeBudgetMs),
      });
      const createdJson = /** @type {any} */ (await created.json());
      assert(
        created.status === 201,
        `the create of the user answered HTTP ${created.status}: ${createdJson.code ?? ''}`,
      );
      const userId = createdJson.user.id;
      return withCleanUp(
        async () => {
          const login = await signIn(email, password);
          assert(
            login.response.status === 200,
            `the sign-in answered HTTP ${login.response.status}`,
          );
          const owner = withToken('the user who creates the model', login.json.token);
          const model = await owner.fetch(`${appApiUrl}/api/models`, {
            method: 'POST',
            headers: JSON_HEADERS,
            body: JSON.stringify({ name: 'Smoke model with grants' }),
            signal: AbortSignal.timeout(writeBudgetMs),
          });
          const modelJson = /** @type {any} */ (await model.json());
          assert(
            model.status === 201,
            `the create of the model answered HTTP ${model.status}: ${modelJson.code ?? ''}`,
          );
          const modelId = modelJson.id;
          const accessUrl = `${appApiUrl}/api/models/${modelId}/access`;
          await withCleanUp(
            async () => {
              const { json: grants } = await owner.getJson(accessUrl);
              assert(
                grants.items.length === 1 &&
                  grants.items[0].role === 'owner' &&
                  grants.items[0].user.id === userId &&
                  grants.items[0].grantedBy === login.json.user.iri,
                `the new model's grants are ${JSON.stringify(grants.items)}`,
              );
              // The admin (the suite's own session) sees the model without a role, and not its content.
              const { json: list } = await admin.getJson(`${appApiUrl}/api/models`);
              const listed = list.items.find((/** @type {any} */ item) => item.id === modelId);
              assert(
                listed?.access.role === null && listed.access.manage === true,
                `the admin's list shows the model as ${JSON.stringify(listed?.access)}`,
              );
              const refused = await admin.fetch(`${appApiUrl}/api/models/${modelId}`, {
                headers: { accept: 'application/json' },
                signal: AbortSignal.timeout(readBudgetMs),
              });
              const refusedJson = /** @type {any} */ (await refused.json());
              assert(
                refused.status === 403 &&
                  refusedJson.code === 'Forbidden' &&
                  refusedJson.required?.role === 'reader',
                `the admin's read answered HTTP ${refused.status} ${refusedJson.code ?? ''}`,
              );
              const lowered = await admin.fetch(`${accessUrl}/${userId}`, {
                method: 'PUT',
                headers: JSON_HEADERS,
                body: JSON.stringify({ role: 'reader' }),
                signal: AbortSignal.timeout(writeBudgetMs),
              });
              const loweredJson = /** @type {any} */ (await lowered.json());
              assert(
                lowered.status === 400 && loweredJson.code === 'LastOwner',
                `lowering the last owner answered HTTP ${lowered.status} ${loweredJson.code ?? ''}`,
              );
              const { json: me } = await admin.getJson(`${appApiUrl}/api/session`);
              const self = await admin.fetch(`${accessUrl}/${me.user.id}`, {
                method: 'PUT',
                headers: JSON_HEADERS,
                body: JSON.stringify({ role: 'reader' }),
                signal: AbortSignal.timeout(writeBudgetMs),
              });
              assert(self.status === 200, `the admin's own grant answered HTTP ${self.status}`);
              const { json: read } = await admin.getJson(`${appApiUrl}/api/models/${modelId}`);
              assert(
                read.access.role === 'reader' && read.access.manage === true,
                `the admin reads the model as ${JSON.stringify(read.access)}`,
              );
              const { json: after } = await admin.getJson(accessUrl);
              assert(
                after.items.length === 2 &&
                  after.items.some(
                    (/** @type {any} */ item) =>
                      item.user.id === me.user.id &&
                      item.role === 'reader' &&
                      item.grantedBy === me.user.iri,
                  ),
                `the grants after the admin's own are ${JSON.stringify(after.items)}`,
              );
              const adminDelete = await admin.fetch(`${appApiUrl}/api/models/${modelId}`, {
                method: 'DELETE',
                headers: { accept: 'application/json' },
                signal: AbortSignal.timeout(writeBudgetMs),
              });
              const adminDeleteJson = /** @type {any} */ (await adminDelete.json());
              assert(
                adminDelete.status === 403 && adminDeleteJson.required?.role === 'owner',
                `the reader's delete answered HTTP ${adminDelete.status} ${adminDeleteJson.code ?? ''}`,
              );
            },
            async () => {
              const deleted = await owner.fetch(`${appApiUrl}/api/models/${modelId}`, {
                method: 'DELETE',
                signal: AbortSignal.timeout(writeBudgetMs),
              });
              assert(deleted.status === 204, `the owner's delete answered HTTP ${deleted.status}`);
            },
          );
          // The grants went with the model; the cleanup finds what else is orphaned, if anything.
          const { json: gone } = await admin.getJson(accessUrl);
          assert(
            gone.items.length === 0,
            `the deleted model still has ${gone.items.length} grants`,
          );
          const cleanup = await admin.fetch(`${appApiUrl}/api/access/cleanup`, {
            method: 'POST',
            headers: { accept: 'application/json' },
            signal: AbortSignal.timeout(writeBudgetMs),
          });
          const cleanupJson = /** @type {any} */ (await cleanup.json());
          assert(
            cleanup.status === 200 && Number.isInteger(cleanupJson.removed),
            `the cleanup answered HTTP ${cleanup.status}: ${cleanupJson.code ?? ''}`,
          );
          return `owner grant, the admin's list and 403 with required, 400 LastOwner, a visible self-grant, 403 on the delete, the grants gone; cleanup removed ${cleanupJson.removed}`;
        },
        async () => {
          const removed = await admin.fetch(`${appApiUrl}/api/users/${userId}`, {
            method: 'DELETE',
            headers: { accept: 'application/json' },
            signal: AbortSignal.timeout(writeBudgetMs),
          });
          if (removed.status !== 204) {
            console.warn(`warning: the delete of ${email} answered HTTP ${removed.status}`);
          }
        },
      );
    },
  );
}

/**
 * The step of an imported model's grant.
 * @param {SmokeContext} context
 */
export async function importedModelAccessStep({
  step,
  appApiUrl,
  writeBudgetMs,
  clients: { owner },
}) {
  await step(
    "a model the owner imports is the owner's, with the grant in the import's batch",
    async () => {
      const bytes = readFileSync(MODEL_FILES.archisurance.path);
      const imported = await owner.callJson(
        `${appApiUrl}/api/models/import?fileName=${encodeURIComponent('Archisurance.archimate')}`,
        { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: bytes },
      );
      assert(
        imported.response.status === 201,
        `the import answered HTTP ${imported.response.status}`,
      );
      await withCleanUp(
        async () => {
          const { json: grants } = await owner.callJson(
            `${appApiUrl}/api/models/${imported.json.id}/access`,
          );
          assert(
            grants.items.length === 1 &&
              grants.items[0].role === 'owner' &&
              grants.items[0].user.id === owner.id,
            `the imported model's grants are ${JSON.stringify(grants.items)}`,
          );
        },
        async () => {
          const deleted = await owner.fetch(`${appApiUrl}/api/models/${imported.json.id}`, {
            method: 'DELETE',
            headers: { accept: 'application/json' },
            signal: AbortSignal.timeout(writeBudgetMs),
          });
          assert(deleted.status === 204, `the owner's delete answered HTTP ${deleted.status}`);
        },
      );
      return 'one owner grant, by and to the importer';
    },
  );
}

/**
 * The step of the models of a user who is deleted.
 * @param {SmokeContext} context
 */
export async function takeoverStep({
  step,
  appApiUrl,
  writeBudgetMs,
  clients: { admin },
  signIn,
  withToken,
}) {
  await step('the admin takes over the models a deleted user owned alone', async () => {
    const email = `smoke-leaver-${Date.now().toString(36)}@${SMOKE_MAIL_DOMAIN}`;
    const password = 'a leaver password 1234';
    const created = await admin.fetch(`${appApiUrl}/api/users`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({
        email,
        displayName: 'Leaver',
        level: 'user',
        password,
        mustChangePassword: false,
      }),
      signal: AbortSignal.timeout(writeBudgetMs),
    });
    const createdJson = /** @type {any} */ (await created.json());
    assert(created.status === 201, `the create of the user answered HTTP ${created.status}`);
    const login = await signIn(email, password);
    assert(login.response.status === 200, `the sign-in answered HTTP ${login.response.status}`);
    const leaver = withToken('the user who leaves', login.json.token);
    const model = await leaver.fetch(`${appApiUrl}/api/models`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ name: 'Smoke model of a leaver' }),
      signal: AbortSignal.timeout(writeBudgetMs),
    });
    const modelJson = /** @type {any} */ (await model.json());
    assert(model.status === 201, `the create of the model answered HTTP ${model.status}`);
    await withCleanUp(
      async () => {
        const { json: owned } = await admin.getJson(
          `${appApiUrl}/api/users/${createdJson.user.id}`,
        );
        assert(
          owned.ownedModels?.some((/** @type {any} */ item) => item.id === modelJson.id) === true,
          `the user's owned models are ${JSON.stringify(owned.ownedModels)}`,
        );
        const deleted = await admin.fetch(`${appApiUrl}/api/users/${createdJson.user.id}`, {
          method: 'DELETE',
          headers: { accept: 'application/json' },
          signal: AbortSignal.timeout(writeBudgetMs),
        });
        assert(deleted.status === 204, `the delete of the user answered HTTP ${deleted.status}`);
        const { json: grants } = await admin.getJson(
          `${appApiUrl}/api/models/${modelJson.id}/access`,
        );
        assert(
          grants.items.length === 1 &&
            grants.items[0].user.id === admin.id &&
            grants.items[0].role === 'owner' &&
            grants.items[0].grantedBy === admin.iri,
          `the grants after the deletion are ${JSON.stringify(grants.items)}`,
        );
        const { json: read } = await admin.getJson(`${appApiUrl}/api/models/${modelJson.id}`);
        assert(
          read.access.role === 'owner',
          `the admin reads the model as ${JSON.stringify(read.access)}`,
        );
      },
      async () => {
        const removed = await admin.fetch(`${appApiUrl}/api/models/${modelJson.id}`, {
          method: 'DELETE',
          headers: { accept: 'application/json' },
          signal: AbortSignal.timeout(writeBudgetMs),
        });
        if (removed.status !== 204) {
          console.warn(`warning: the delete of ${modelJson.id} answered HTTP ${removed.status}`);
        }
      },
    );
    return 'the admin owns the model, by their own grant';
  });
}

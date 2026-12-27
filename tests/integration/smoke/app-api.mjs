// The app-api by itself: its readiness, its contract, and the metamodel that it serves. And its answer
// for a model that is not there.

import { waitForMetamodel } from '../../../scripts/lib/app-api-readiness.mjs';
import { assert } from '../../../scripts/lib/smoke-runner.mjs';

/** @typedef {import('./context.mjs').SmokeContext} SmokeContext */

/**
 * The steps of the app-api before any model.
 * @param {SmokeContext} context
 */
export async function appApiSteps({ step, appApiUrl, clients: { admin } }) {
  await step('app-api has loaded the installed metamodel', async () => {
    const readiness = await waitForMetamodel(appApiUrl, { timeoutMs: 120_000, fetch: admin.fetch });
    assert(
      readiness.ok,
      `metamodel status ${readiness.status}${readiness.detail ? ` (${readiness.detail})` : ''}`,
    );
    return `after ${Math.round(readiness.waitedMs / 1000)} s`;
  });

  await step('app-api reports Trilibre as up', async () => {
    const { response, json } = await admin.getJson(`${appApiUrl}/api/health`);
    assert(json.status === 'ok', `app-api status is ${json.status}`);
    assert(json.dependencies?.healthyData?.status === 'up', 'Trilibre is not up for the app-api');
    const timing = response.headers.get('server-timing') ?? '';
    assert(timing.startsWith('healthydata;dur='), `missing Server-Timing header, got "${timing}"`);
    return `revision ${json.revision}, ${timing}`;
  });

  await step('app-api publishes its OpenAPI contract', async () => {
    const { json } = await admin.getJson(`${appApiUrl}/api/docs/openapi.json`);
    assert(json.openapi?.startsWith('3.') === true, 'not an OpenAPI 3 document');
    assert('/api/health' in (json.paths ?? {}), 'OpenAPI lacks /api/health');
    for (const path of [
      '/api/models',
      '/api/models/import',
      '/api/models/{modelId}',
      '/api/models/{modelId}/export',
      '/api/models/{modelId}/tree',
      '/api/models/{modelId}/tree/{folderId}',
      '/api/models/{modelId}/concepts/{conceptId}',
      '/api/models/{modelId}/concepts/{conceptId}/relations',
      '/api/models/{modelId}/concepts/{conceptId}/views',
      '/api/models/{modelId}/views/{viewId}',
      '/api/models/{modelId}/image',
      '/api/models/{modelId}/search',
      '/api/models/{modelId}/find',
      '/api/models/{modelId}/operations',
    ]) {
      assert(path in (json.paths ?? {}), `OpenAPI lacks ${path}`);
    }
  });

  await step('app-api serves the installed metamodel', async () => {
    const started = performance.now();
    const { json } = await admin.getJson(`${appApiUrl}/api/metamodel`);
    assert(
      json.conceptTypes?.length === 72,
      `expected 72 concept types, got ${json.conceptTypes?.length}`,
    );
    assert(
      json.viewpoints?.length === 25,
      `expected 25 viewpoints, got ${json.viewpoints?.length}`,
    );
    const keys = json.relationshipRules?.BusinessActor?.BusinessRole;
    assert(keys === 'fiotv', `unexpected rule BusinessActor -> BusinessRole: ${keys}`);
    return `${json.conceptTypes.length} concept types in ${Math.round(performance.now() - started)} ms`;
  });
}

/**
 * The step of a model that is not there.
 * @param {SmokeContext} context
 */
export async function unknownModelStep({ step, appApiUrl, readBudgetMs, clients: { admin } }) {
  await step('app-api answers an unknown model with 404', async () => {
    const response = await admin.fetch(`${appApiUrl}/api/models/no-such-model/export`, {
      signal: AbortSignal.timeout(readBudgetMs),
    });
    assert(response.status === 404, `answered HTTP ${response.status}`);
    const json = /** @type {any} */ (await response.json());
    assert(json.code === 'ModelNotFound', `answered ${json.code}`);
  });
}

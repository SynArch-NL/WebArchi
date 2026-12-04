import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { AppInstance } from '../src/app-instance.ts';
import { buildApp } from '../src/app.ts';
import type { HealthyDataProbe } from '../src/healthydata/client.ts';
import { createMetamodelService, type MetamodelStatus } from '../src/metamodel/service.ts';
import { createModelReader } from '../src/models/reader.ts';
import { fakeHealthyData } from './fake-healthydata.ts';
import { UNUSED_EDITOR, UNUSED_TEMPLATES, UNUSED_IMPORTER } from './unused-editor.ts';

let probe: HealthyDataProbe = { status: 'up', durationMs: 1 };
let metamodel: MetamodelStatus = { status: 'loaded', durationMs: 4 };
let app: AppInstance | undefined;

function appUnderTest(): AppInstance {
  if (app === undefined) {
    throw new Error('The app was not built; see the beforeAll failure.');
  }
  return app;
}

// Building Fastify with swagger is the slow, cold part. Do it once per file within a generous
// hook timeout instead of inside every test's 5 s budget, which timed out under machine load.
beforeAll(async () => {
  app = await buildApp({
    config: { logLevel: 'silent', revision: 'test-revision', importMaxBytes: 1024 * 1024 },
    models: UNUSED_IMPORTER,
    catalog: {
      list: () => Promise.reject(new Error('unused')),
      exportFile: () => Promise.reject(new Error('unused')),
      validate: () => Promise.reject(new Error('unused')),
      readModel: () => Promise.reject(new Error('unused')),
    },
    healthyData: { ...fakeHealthyData(), probeHealth: () => Promise.resolve(probe) },
    reader: createModelReader({ client: fakeHealthyData(), baseIri: 'https://synarch.nl/id/' }),
    editor: UNUSED_EDITOR,
    templates: UNUSED_TEMPLATES,
    metamodel: {
      ...createMetamodelService(() => Promise.reject(new Error('unused'))),
      status: () => metamodel,
    },
  });
  await app.ready();
}, 30_000);

// Guarded: when beforeAll failed, app is undefined and closing it must not mask the real error.
afterAll(async () => {
  await app?.close();
});

describe('GET /api/health', () => {
  it('reports ok when HealthyData is up', async () => {
    probe = { status: 'up', durationMs: 3.2 };

    const response = await appUnderTest().inject({ method: 'GET', url: '/api/health' });

    expect(response.statusCode).toBe(200);
    expect(response.headers['server-timing']).toBe('healthydata;dur=3.2');
    expect(response.json()).toEqual({
      status: 'ok',
      service: 'webarchi-app-api',
      revision: 'test-revision',
      dependencies: {
        healthyData: { status: 'up', durationMs: 3.2 },
        metamodel: { status: 'loaded', durationMs: 4 },
      },
    });
  });

  it('reports degraded while the metamodel is not loaded', async () => {
    probe = { status: 'up', durationMs: 1 };
    metamodel = { status: 'failed', durationMs: 2, detail: 'HealthyData answered HTTP 500' };

    const response = await appUnderTest().inject({ method: 'GET', url: '/api/health' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      status: 'degraded',
      dependencies: { metamodel: { status: 'failed', durationMs: 2 } },
    });
    // The reason is in the log, not in the answer of a public route (#308).
    expect(response.body).not.toContain('HTTP 500');
    metamodel = { status: 'loaded', durationMs: 4 };
  });

  it('stays 200 but reports degraded when HealthyData is down', async () => {
    probe = { status: 'down', durationMs: 5, detail: 'HTTP 503' };

    const response = await appUnderTest().inject({ method: 'GET', url: '/api/health' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      status: 'degraded',
      dependencies: { healthyData: { status: 'down', durationMs: 5 } },
    });
    expect(response.body).not.toContain('HTTP 503');
  });
});

describe('GET /api/docs/openapi.json', () => {
  it('publishes the route contracts without listing itself', async () => {
    const response = await appUnderTest().inject({ method: 'GET', url: '/api/docs/openapi.json' });
    const document = response.json<{ openapi: string; paths: Record<string, unknown> }>();

    expect(response.statusCode).toBe(200);
    expect(document.openapi).toBe('3.1.0');
    expect(Object.keys(document.paths)).toEqual([
      '/api/health',
      '/api/metamodel',
      '/api/models',
      '/api/models/{modelId}/export',
      '/api/models/{modelId}/validation',
      '/api/models/import',
      '/api/templates',
      '/api/templates/{templateId}',
      '/api/templates/{templateId}/thumbnails/{number}',
      '/api/templates/{templateId}/export',
      '/api/templates/import',
      '/api/models/{modelId}',
      '/api/models/{modelId}/tree',
      '/api/models/{modelId}/tree/{folderId}',
      '/api/models/{modelId}/concepts/{conceptId}',
      '/api/models/{modelId}/concepts/{conceptId}/relations',
      '/api/models/{modelId}/concepts/{conceptId}/views',
      '/api/models/{modelId}/views/{viewId}',
      '/api/models/{modelId}/views/{viewId}/image',
      '/api/models/{modelId}/views/{viewId}/snapshot',
      '/api/models/{modelId}/views/{viewId}/label-preview',
      '/api/models/{modelId}/tree/{folderId}/label-preview',
      '/api/models/{modelId}/images',
      '/api/models/{modelId}/profiles',
      '/api/models/{modelId}/image',
      '/api/models/{modelId}/search',
      '/api/models/{modelId}/find',
      '/api/models/{modelId}/tree-path/{objectId}',
      '/api/models/{modelId}/property-keys',
      '/api/models/{modelId}/property-key-usage',
      '/api/models/{modelId}/property-values',
      '/api/models/{modelId}/versions',
      '/api/models/{modelId}/import',
      '/api/models/{modelId}/operations',
    ]);
  });
});

import { afterEach, describe, expect, it } from 'vitest';

import type { AppInstance } from '../src/app-instance.ts';
import { buildApp } from '../src/app.ts';
import type { HealthyDataProbe } from '../src/healthydata/client.ts';

let app: AppInstance | undefined;

async function appWithHealthyData(probe: HealthyDataProbe): Promise<AppInstance> {
  app = await buildApp({
    config: { logLevel: 'silent', revision: 'test-revision' },
    healthyData: { probeHealth: () => Promise.resolve(probe) },
  });
  return app;
}

afterEach(async () => {
  await app?.close();
  app = undefined;
});

describe('GET /api/health', () => {
  it('reports ok when HealthyData is up', async () => {
    const instance = await appWithHealthyData({ status: 'up', durationMs: 3.2 });

    const response = await instance.inject({ method: 'GET', url: '/api/health' });

    expect(response.statusCode).toBe(200);
    expect(response.headers['server-timing']).toBe('healthydata;dur=3.2');
    expect(response.json()).toEqual({
      status: 'ok',
      service: 'webarchi-app-api',
      revision: 'test-revision',
      dependencies: { healthyData: { status: 'up', durationMs: 3.2 } },
    });
  });

  it('stays 200 but reports degraded when HealthyData is down', async () => {
    const instance = await appWithHealthyData({
      status: 'down',
      durationMs: 5,
      detail: 'HTTP 503',
    });

    const response = await instance.inject({ method: 'GET', url: '/api/health' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      status: 'degraded',
      dependencies: { healthyData: { status: 'down', detail: 'HTTP 503' } },
    });
  });
});

describe('GET /api/docs/openapi.json', () => {
  it('publishes the health contract without listing itself', async () => {
    const instance = await appWithHealthyData({ status: 'up', durationMs: 1 });

    const response = await instance.inject({ method: 'GET', url: '/api/docs/openapi.json' });
    const document = response.json<{ openapi: string; paths: Record<string, unknown> }>();

    expect(response.statusCode).toBe(200);
    expect(document.openapi).toBe('3.1.0');
    expect(Object.keys(document.paths)).toEqual(['/api/health']);
  });
});

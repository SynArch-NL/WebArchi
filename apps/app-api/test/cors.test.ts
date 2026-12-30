// Cross-origin requests of another shell (WEBARCHI_APP_API_CORS_ORIGINS): the app-api answers an
// origin of the list with the CORS headers, on a preflight and on the request itself, answers
// any other origin without them, and sends none at all when no origin is configured, as the web
// app needs none through its proxy.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { AppInstance } from '../src/app-instance.ts';
import { operationsApp } from './operations-app.ts';

const SHELL = 'https://shell.example';

async function appWith(corsOrigins: readonly string[]): Promise<AppInstance> {
  const { app } = await operationsApp([], { access: {}, corsOrigins });
  await app.ready();
  return app;
}

let withShell: AppInstance;
let withoutOrigins: AppInstance;

beforeAll(async () => {
  [withShell, withoutOrigins] = await Promise.all([appWith([SHELL]), appWith([])]);
}, 60_000);

afterAll(async () => {
  await Promise.all([withShell.close(), withoutOrigins.close()]);
});

describe('the CORS headers for another shell', () => {
  it('answers a preflight of a configured origin', async () => {
    const response = await withShell.inject({
      method: 'OPTIONS',
      url: '/api/models/m1/operations',
      headers: {
        origin: SHELL,
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'content-type',
      },
    });

    expect(response.statusCode).toBe(204);
    expect(response.headers['access-control-allow-origin']).toBe(SHELL);
    expect(response.headers['access-control-allow-methods']).toBe('GET, POST, PUT, PATCH, DELETE');
    expect(response.headers['access-control-allow-headers']).toBe(
      'content-type, if-none-match, authorization, x-webarchi-stream',
    );
    expect(response.headers['access-control-max-age']).toBe('600');
    expect(response.headers['access-control-allow-credentials']).toBeUndefined();
    expect(String(response.headers.vary)).toContain('Origin');
  });

  it('answers a request of a configured origin with the headers, and exposes those that a shell reads', async () => {
    const response = await withShell.inject({
      method: 'GET',
      url: '/api/health',
      headers: { origin: SHELL },
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers['access-control-allow-origin']).toBe(SHELL);
    expect(response.headers['access-control-expose-headers']).toBe(
      'content-disposition, etag, location, retry-after, server-timing, x-webarchi-last-change, x-webarchi-session',
    );
  });

  it('answers another origin without the headers', async () => {
    const response = await withShell.inject({
      method: 'GET',
      url: '/api/health',
      headers: { origin: 'https://elsewhere.example' },
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('sends no CORS headers when no origin is configured', async () => {
    const response = await withoutOrigins.inject({
      method: 'GET',
      url: '/api/health',
      headers: { origin: SHELL },
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers['access-control-allow-origin']).toBeUndefined();

    const preflight = await withoutOrigins.inject({
      method: 'OPTIONS',
      url: '/api/models/m1/operations',
      headers: { origin: SHELL, 'access-control-request-method': 'POST' },
    });
    expect(preflight.statusCode).toBe(404);
    expect(preflight.headers['access-control-allow-origin']).toBeUndefined();
  });
});

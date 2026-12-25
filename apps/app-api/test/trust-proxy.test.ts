// The proxies the app-api trusts (WEBARCHI_APP_API_TRUST_PROXY, ADR-0016): with the web's address
// configured, a request from that address gets the client's address and host from the forwarded
// headers that nginx overwrites; a request from anywhere else, and every request without the
// setting, keeps its socket's address and the Host header it carried.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { AppInstance } from '../src/app-instance.ts';
import { operationsApp } from './operations-app.ts';

const NGINX = '10.231.17.10';

async function appWith(trustProxy: readonly string[]): Promise<AppInstance> {
  const { app } = await operationsApp([], { access: {}, trustProxy });
  // A route of the test only, which tells what the app-api takes for the client.
  app.get('/test/client', { schema: { 'x-access': { public: true } } }, (request) => ({
    ip: request.ip,
    host: request.host,
  }));
  await app.ready();
  return app;
}

let trusting: AppInstance | undefined;
let plain: AppInstance | undefined;

/** The app of a test, which `beforeAll` built. */
function built(app: AppInstance | undefined): AppInstance {
  if (app === undefined) {
    throw new Error('the app was not built');
  }
  return app;
}

beforeAll(async () => {
  trusting = await appWith([NGINX]);
  plain = await appWith([]);
}, 30_000);

// Closed only when built, so that a failing beforeAll is reported on its own.
afterAll(async () => {
  await trusting?.close();
  await plain?.close();
});

const forwarded = {
  'x-forwarded-for': '203.0.113.5',
  'x-forwarded-host': 'preview.example.org',
  'x-forwarded-proto': 'https',
};

describe('the proxies the app-api trusts', () => {
  it('takes the client and the host from the forwarded headers of the trusted proxy', async () => {
    const response = await built(trusting).inject({
      method: 'GET',
      url: '/test/client',
      remoteAddress: NGINX,
      headers: { host: 'web:443', ...forwarded },
    });
    expect(response.json()).toEqual({ ip: '203.0.113.5', host: 'preview.example.org' });
  });

  it('ignores the forwarded headers of any other address', async () => {
    const response = await built(trusting).inject({
      method: 'GET',
      url: '/test/client',
      remoteAddress: '10.231.17.1',
      headers: { host: 'localhost:3201', ...forwarded },
    });
    expect(response.json()).toEqual({ ip: '10.231.17.1', host: 'localhost:3201' });
  });

  it('ignores the forwarded headers without the setting', async () => {
    const response = await built(plain).inject({
      method: 'GET',
      url: '/test/client',
      remoteAddress: NGINX,
      headers: { host: 'localhost:3201', ...forwarded },
    });
    expect(response.json()).toEqual({ ip: NGINX, host: 'localhost:3201' });
  });
});

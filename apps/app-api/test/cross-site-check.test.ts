// The check of a mutation that carries the session cookie (ADR-0016), case by case (issue #323):
// it must come from the app's own origin, shown by its `Origin`, or by `Sec-Fetch-Site:
// same-origin` when it has no `Origin`. A request with neither is refused, as is every method
// that changes something, one by one; a read and a request with the bearer header are not checked.
// The own origin has the port of the request's Host: another port of the same host is another one.
// Every refused mutation is shown to have changed nothing. Over HealthyData in memory.

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { bootstrapAccess } from '../src/access/bootstrap.ts';
import { SYSTEM_ACTOR, operationsApp, type OperationsApp } from './operations-app.ts';

const PASSWORD = 'a password of twelve or more';
const ADMIN_EMAIL = 'admin@example.org';
const HOST = 'web.example';
/** The app's own origin as a test request reaches it: no TLS, the host of the request. */
const OWN = `http://${HOST}`;
const silentLog = { info: () => undefined, warn: () => undefined, error: () => undefined };

type App = OperationsApp & { access: NonNullable<OperationsApp['access']> };
type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

let built: OperationsApp | undefined;
let dir: string;
/** A user that the mutations of the tests name. */
let otherId: string;

function appOf(): App {
  if (built?.access === undefined) {
    throw new Error('the app was not built');
  }
  return built as App;
}

/** Signs the admin in as the web does and answers the cookie, `name=value`. */
async function cookieOf(): Promise<string> {
  const response = await appOf().app.inject({
    method: 'POST',
    url: '/api/session',
    payload: { email: ADMIN_EMAIL, password: PASSWORD },
  });
  expect(response.statusCode).toBe(200);
  const cookie = String(response.headers['set-cookie']).split(';')[0] ?? '';
  expect(cookie).toMatch(/^webarchi_session_test=v1\./);
  return cookie;
}

function send(
  method: Method,
  url: string,
  headers: Record<string, string>,
  payload?: Record<string, unknown>,
) {
  return appOf().app.inject({
    method,
    url,
    headers: { host: HOST, ...headers },
    ...(payload === undefined ? {} : { payload }),
  });
}

/** Whether the cookie's session still holds: a refused request ended nothing. */
async function holds(cookie: string): Promise<boolean> {
  return (await send('GET', '/api/session', { cookie })).statusCode === 200;
}

/** One mutation per method that changes something, each with what shows that it did. */
function mutations(): readonly {
  readonly method: Method;
  readonly url: string;
  readonly payload?: Record<string, unknown>;
  /** The status of the mutation when it is taken. */
  readonly taken: number;
}[] {
  return [
    { method: 'POST', url: '/api/models', payload: { name: 'Made by a mutation' }, taken: 201 },
    {
      method: 'PUT',
      url: `/api/models/m0/access/${otherId}`,
      payload: { role: 'reader' },
      taken: 404,
    },
    {
      method: 'PATCH',
      url: `/api/users/${otherId}`,
      payload: { displayName: 'Changed' },
      taken: 200,
    },
    { method: 'DELETE', url: `/api/users/${otherId}/identities/0`, taken: 404 },
  ];
}

function expectCrossOrigin(
  response: Awaited<ReturnType<typeof send>>,
  label: string,
  own: string = OWN,
) {
  expect(response.statusCode, label).toBe(403);
  expect(response.json(), label).toMatchObject({
    code: 'CrossOrigin',
    message: `A request with the session cookie must come from ${own}`,
  });
}

/** Everything that is stored, to show that a refused mutation wrote nothing. */
function stored(): string {
  return JSON.stringify(appOf().healthyData.stored());
}

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'webarchi-cross-site-'));
  writeFileSync(join(dir, 'admin-password'), `${PASSWORD}\n`);
  built = await operationsApp([], { access: {} });
  const { access } = appOf();
  await bootstrapAccess({
    store: access.store,
    grants: access.grants,
    systemActor: SYSTEM_ACTOR,
    passwordFile: join(dir, 'admin-password'),
    email: ADMIN_EMAIL,
    reset: false,
    mustChangePassword: false,
    log: silentLog,
  });
  const other = await access.store.createUser(
    { email: 'other@example.org', displayName: 'Other', level: 'user', mustChangePassword: false },
    SYSTEM_ACTOR,
  );
  otherId = other.id;
}, 60_000);

afterAll(async () => {
  await built?.app.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('a mutation with the session cookie (issue #323)', { timeout: 30_000 }, () => {
  it('is refused without an Origin and without Sec-Fetch-Site, whatever its method', async () => {
    const cookie = await cookieOf();
    const before = stored();
    for (const { method, url, payload } of mutations()) {
      expectCrossOrigin(await send(method, url, { cookie }, payload), `${method} ${url}`);
    }
    // The sign-out and the sign-out everywhere too, which need no body.
    expectCrossOrigin(await send('DELETE', '/api/session', { cookie }), 'the sign-out');
    expectCrossOrigin(
      await send('POST', '/api/session/end-all', { cookie }),
      'the sign-out everywhere',
    );
    expect(stored()).toBe(before);
    expect(await holds(cookie)).toBe(true);
  });

  it('is refused from another origin, whatever its method', async () => {
    const cookie = await cookieOf();
    const before = stored();
    const origin = 'https://evil.example';
    for (const { method, url, payload } of mutations()) {
      expectCrossOrigin(await send(method, url, { cookie, origin }, payload), `${method} ${url}`);
    }
    expectCrossOrigin(await send('DELETE', '/api/session', { cookie, origin }), 'the sign-out');
    expect(stored()).toBe(before);
    expect(await holds(cookie)).toBe(true);
  });

  it('is refused when its Origin differs from the own one in the scheme, the port, or the host alone', async () => {
    const cookie = await cookieOf();
    for (const origin of [
      `https://${HOST}`,
      `${OWN}:8080`,
      `http://sub.${HOST}`,
      `${OWN}.evil.example`,
      `${OWN}/`,
      'null',
      '',
    ]) {
      expectCrossOrigin(
        await send('DELETE', '/api/session', { cookie, origin }),
        `Origin: ${origin}`,
      );
    }
    expect(await holds(cookie)).toBe(true);
  });

  it('is refused from the same host on another port or on none, when the app is reached on a port', async () => {
    // The Host of the request has a port here, so the own origin has it too: a cookie rides along
    // to every port of a host, and the default port is another origin as much as any other.
    const cookie = await cookieOf();
    const host = `${HOST}:5273`;
    const own = `http://${host}`;
    const before = stored();
    for (const origin of [OWN, `${OWN}:8080`, `${OWN}:52730`, `${OWN}:80`, `https://${host}`]) {
      expectCrossOrigin(
        await send(
          'PATCH',
          `/api/users/${otherId}`,
          { cookie, host, origin },
          { displayName: 'No' },
        ),
        `Origin: ${origin}`,
        own,
      );
      expectCrossOrigin(
        await send('DELETE', '/api/session', { cookie, host, origin }),
        `Origin: ${origin}`,
        own,
      );
    }
    expect(stored()).toBe(before);
    expect(await holds(cookie)).toBe(true);
    // The control: the same requests from the host with its port are taken.
    const changed = await send(
      'PATCH',
      `/api/users/${otherId}`,
      { cookie, host, origin: own },
      { displayName: 'By the port' },
    );
    expect(changed.statusCode).toBe(200);
    expect((await appOf().access.store.userById(otherId))?.displayName).toBe('By the port');
    expect((await send('DELETE', '/api/session', { cookie, host, origin: own })).statusCode).toBe(
      204,
    );
  });

  it('is refused without an Origin when Sec-Fetch-Site is anything but same-origin', async () => {
    const cookie = await cookieOf();
    for (const site of ['same-site', 'cross-site', 'none', '', 'Same-Origin']) {
      expectCrossOrigin(
        await send('DELETE', '/api/session', { cookie, 'sec-fetch-site': site }),
        `Sec-Fetch-Site: ${site}`,
      );
    }
    expect(await holds(cookie)).toBe(true);
  });

  it('is refused from another origin that also says Sec-Fetch-Site: same-origin', async () => {
    // The Origin decides when there is one: the other header stands in for a missing Origin only.
    const cookie = await cookieOf();
    expectCrossOrigin(
      await send('DELETE', '/api/session', {
        cookie,
        origin: 'https://evil.example',
        'sec-fetch-site': 'same-origin',
      }),
      'another origin with same-origin',
    );
    expect(await holds(cookie)).toBe(true);
  });

  it('is taken from the own origin, by its Origin or by Sec-Fetch-Site: same-origin without one', async () => {
    const cookie = await cookieOf();
    for (const { method, url, payload, taken } of mutations()) {
      const response = await send(method, url, { cookie, origin: OWN }, payload);
      expect(response.statusCode, `${method} ${url}`).toBe(taken);
      expect(response.json<{ code?: string }>().code, `${method} ${url}`).not.toBe('CrossOrigin');
    }
    expect(stored()).toContain('Made by a mutation');
    expect((await appOf().access.store.userById(otherId))?.displayName).toBe('Changed');
    const byFetchSite = await send('DELETE', '/api/session', {
      cookie,
      'sec-fetch-site': 'same-origin',
    });
    expect(byFetchSite.statusCode).toBe(204);
    const byOrigin = await send('DELETE', '/api/session', { cookie, origin: OWN });
    expect(byOrigin.statusCode).toBe(204);
  });
});

describe('what the check leaves alone (issue #323)', { timeout: 30_000 }, () => {
  it('a read with the cookie, from any origin and without the headers', async () => {
    const cookie = await cookieOf();
    for (const headers of [
      {},
      { origin: 'https://evil.example' },
      { 'sec-fetch-site': 'cross-site' },
    ]) {
      const response = await send('GET', '/api/session', { cookie, ...headers });
      expect(response.statusCode, JSON.stringify(headers)).toBe(200);
    }
  });

  it('a mutation with the bearer header, which no browser sends by itself', async () => {
    const login = await appOf().app.inject({
      method: 'POST',
      url: '/api/session',
      payload: { email: ADMIN_EMAIL, password: PASSWORD, bearer: true },
    });
    const authorization = `Bearer ${login.json<{ token: string }>().token}`;
    const response = await send('POST', '/api/session/end-all', {
      authorization,
      origin: 'https://evil.example',
    });
    expect(response.statusCode).toBe(204);
  });
});

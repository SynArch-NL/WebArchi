// The session routes and the authentication of a request (ADR-0016), over HealthyData in memory:
// the login as a cookie and as a bearer, its refusals, the limits, the session's read, the logout,
// the password change, signing out everywhere, the forced password change, the Origin check of a
// cookie-carrying mutation, and the actor of a request in HealthyData's audit line.

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { loadArchimateFile } from '@webarchi/archimate-io';
import { ACC_TERMS, RDF_TERMS } from '@webarchi/core';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { bootstrapAccess } from '../src/access/bootstrap.ts';
import { hashPassword } from '../src/access/password.ts';
import { CODE_REQUEST_LIMITS } from '../src/access/rate-limit.ts';
import { SESSION_HEADER } from '../src/access/authentication.ts';
import { SESSION_IDLE_SECONDS, issueToken } from '../src/access/session-token.ts';
import { codeFor, latestCode } from './mail-codes.ts';
import { BASE_IRI, SYSTEM_ACTOR, operationsApp, type OperationsApp } from './operations-app.ts';

const ARCHISURANCE = new URL(
  '../../../packages/semantic-install/assets/generated/Archisurance.archimate',
  import.meta.url,
);
const archisurance = () => loadArchimateFile(new Uint8Array(readFileSync(ARCHISURANCE))).model;
const ADMIN_PASSWORD = 'first admin password';
const ADMIN_EMAIL = 'admin@example.org';
/** The address of a test's user by its short name; the first admin's for `admin`. */
const addr = (name: string) =>
  name.toLowerCase() === 'admin' ? ADMIN_EMAIL : `${name.toLowerCase()}@example.org`;
let clock = 1_800_000_000;
let built: OperationsApp | undefined;
let dir: string;
const silentLog = { info: () => undefined, warn: () => undefined, error: () => undefined };

/** The value, which the test expects to be there. */
function defined<T>(value: T | undefined | null): T {
  if (value === undefined || value === null) {
    throw new Error('expected a value');
  }
  return value;
}

function appOf(): OperationsApp {
  if (built === undefined) {
    throw new Error('the app was not built');
  }
  return built;
}

async function login(body: Record<string, unknown>, headers: Record<string, string> = {}) {
  return appOf().app.inject({ method: 'POST', url: '/api/session', payload: body, headers });
}

async function bearerToken(name: string, password: string): Promise<string> {
  const response = await login({ email: addr(name), password, bearer: true });
  expect(response.statusCode).toBe(200);
  return response.json<{ token: string }>().token;
}

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'webarchi-session-'));
  writeFileSync(join(dir, 'admin-password'), `${ADMIN_PASSWORD}\n`);
  built = await operationsApp([['m1', archisurance()]], {
    access: { nowSeconds: () => clock },
    now: () => new Date(clock * 1000),
  });
  await bootstrapAccess({
    store: appOf().access.store,
    grants: appOf().access.grants,
    systemActor: SYSTEM_ACTOR,
    passwordFile: join(dir, 'admin-password'),
    email: ADMIN_EMAIL,
    reset: false,
    mustChangePassword: false,
    log: silentLog,
  });
}, 60_000);

afterAll(async () => {
  await built?.app.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('the login', () => {
  it('answers the session and a Secure, HttpOnly, SameSite=Strict cookie on /api', async () => {
    const response = await login({ email: 'Admin@Example.org', password: ADMIN_PASSWORD });
    expect(response.statusCode).toBe(200);
    const body = response.json<{
      user: Record<string, unknown>;
      expiresAt: string;
      token?: string;
    }>();
    expect(body.user).toMatchObject({
      email: ADMIN_EMAIL,
      emailVerified: true,
      hasPassword: true,
      level: 'admin',
      mustChangePassword: false,
    });
    expect(body.user.iri).toMatch(new RegExp(`^${BASE_IRI}user/[0-9a-f-]{36}$`));
    expect(body.token).toBeUndefined();
    expect(body.expiresAt).toBe(new Date((clock + SESSION_IDLE_SECONDS) * 1000).toISOString());
    const cookie = response.headers['set-cookie'];
    expect(String(cookie)).toMatch(
      /^webarchi_session_test=v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+; Path=\/api; HttpOnly; SameSite=Strict; Max-Age=604800; Secure$/,
    );
  }, 30_000);

  it('answers the token in the body and no cookie for a bearer client', async () => {
    const response = await login({ email: addr('admin'), password: ADMIN_PASSWORD, bearer: true });
    expect(response.statusCode).toBe(200);
    expect(response.headers['set-cookie']).toBeUndefined();
    expect(response.json<{ token: string }>().token).toMatch(/^v1\./);
  }, 30_000);

  it('refuses a wrong password and an unknown user alike, and writes nothing', async () => {
    const before = appOf().healthyData.stored().length;
    for (const body of [
      { email: addr('admin'), password: 'not the password' },
      { email: addr('nobody'), password: ADMIN_PASSWORD },
    ]) {
      const response = await login(body);
      expect(response.statusCode).toBe(401);
      expect(response.json()).toMatchObject({ code: 'InvalidCredentials' });
      expect(response.headers['set-cookie']).toBeUndefined();
    }
    expect(appOf().healthyData.stored().length).toBe(before);
  }, 30_000);

  it('refuses a client at an address for the rest of the minute after five failures in it, with Retry-After', async () => {
    for (let attempt = 0; attempt < 5; attempt++) {
      expect(
        (await login({ email: addr('throwaway'), password: 'wrong wrong wrong' })).statusCode,
      ).toBe(401);
    }
    const refused = await login({ email: addr('throwaway'), password: 'wrong wrong wrong' });
    expect(refused.statusCode).toBe(429);
    expect(refused.headers['retry-after']).toBe('60');
    expect(refused.json()).toMatchObject({ code: 'TooManyAttempts' });
    clock += 61;
    expect(
      (await login({ email: addr('throwaway'), password: 'wrong wrong wrong' })).statusCode,
    ).toBe(401);
  }, 60_000);
});

describe('a session', () => {
  it('is read with the cookie and with the bearer header, and refused without either', async () => {
    const cookie = String(
      (await login({ email: addr('admin'), password: ADMIN_PASSWORD })).headers['set-cookie'],
    ).split(';')[0];
    const byCookie = await appOf().app.inject({
      method: 'GET',
      url: '/api/session',
      headers: { cookie: String(cookie) },
    });
    expect(byCookie.statusCode).toBe(200);
    expect(byCookie.json()).toMatchObject({ user: { email: ADMIN_EMAIL } });
    const token = await bearerToken('admin', ADMIN_PASSWORD);
    const byBearer = await appOf().app.inject({
      method: 'GET',
      url: '/api/session',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(byBearer.statusCode).toBe(200);
    const anonymous = await appOf().app.inject({ method: 'GET', url: '/api/session' });
    expect(anonymous.statusCode).toBe(401);
    expect(anonymous.headers['www-authenticate']).toBe('Bearer');
    expect(anonymous.json()).toMatchObject({ code: 'Unauthenticated' });
    const forged = await appOf().app.inject({
      method: 'GET',
      url: '/api/session',
      headers: { authorization: 'Bearer v1.x.y' },
    });
    expect(forged.statusCode).toBe(401);
    expect(forged.headers['set-cookie']).toMatch(/Max-Age=0/);
  }, 30_000);

  it('names the signed-in user as the actor of an edit, in the provenance and in x-on-behalf-of', async () => {
    const { app, healthyData } = appOf();
    const token = await bearerToken('admin', ADMIN_PASSWORD);
    const me = (
      await app.inject({
        method: 'GET',
        url: '/api/session',
        headers: { authorization: `Bearer ${token}` },
      })
    ).json<{ user: { iri: string } }>();
    const model = (
      await app.inject({
        method: 'GET',
        url: '/api/models/m1',
        headers: { authorization: `Bearer ${token}` },
      })
    ).json<{
      version: string;
      iri: string;
    }>();
    const edited = await app.inject({
      method: 'POST',
      url: '/api/models/m1/operations',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        operation: {
          type: 'rename',
          target: { kind: 'model' },
          name: 'Renamed by a user',
          expected: model.version,
        },
      },
    });
    expect(edited.statusCode).toBe(200);
    expect(edited.json()).toMatchObject({ lastChange: { by: me.user.iri } });
    const writes = healthyData.audit().filter((line) => line.route === 'POST /triples/transaction');
    expect(writes.at(-1)?.onBehalfOf).toBe(me.user.iri);
    // Without a session nothing edits (workset 4b); the system actor acts outside requests only.
    const anonymous = await app.inject({
      method: 'POST',
      url: '/api/models/m1/operations',
      payload: {
        operation: {
          type: 'rename',
          target: { kind: 'model' },
          name: 'Renamed by nobody',
          expected: edited.json<{ versions: { version: string }[] }>().versions[0]?.version,
        },
      },
    });
    expect(anonymous.statusCode).toBe(401);
    expect(anonymous.json()).toMatchObject({ code: 'Unauthenticated' });
    expect(
      healthyData
        .audit()
        .filter((line) => line.route === 'POST /triples/transaction')
        .at(-1)?.onBehalfOf,
    ).toBe(me.user.iri);
  }, 30_000);

  it('refuses every route without a session, but the health route, the login, and the OpenAPI document', async () => {
    const { app } = appOf();
    for (const [method, url] of [
      ['GET', '/api/models'],
      ['GET', '/api/metamodel'],
      ['POST', '/api/models'],
      ['GET', '/api/models/m1/tree'],
      ['GET', '/api/templates'],
    ] as const) {
      const response = await app.inject({
        method,
        url,
        ...(method === 'POST' ? { payload: { name: 'x' } } : {}),
      });
      expect(response.statusCode, `${method} ${url}`).toBe(401);
      expect(response.headers['www-authenticate']).toBe('Bearer');
      expect(response.json()).toMatchObject({ code: 'Unauthenticated' });
    }
    expect((await app.inject({ method: 'GET', url: '/api/health' })).statusCode).not.toBe(401);
    expect((await app.inject({ method: 'GET', url: '/api/docs/openapi.json' })).statusCode).toBe(
      200,
    );
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/session',
          payload: { email: 'x@example.org', password: 'y' },
        })
      ).statusCode,
    ).toBe(401);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/session',
          payload: { email: 'x@example.org', password: 'y' },
        })
      ).json(),
    ).toMatchObject({ code: 'InvalidCredentials' });
  }, 30_000);

  it('refuses a cookie-carrying mutation from another origin, and takes one from its own', async () => {
    const { app } = appOf();
    const cookie = String(
      (await login({ email: addr('admin'), password: ADMIN_PASSWORD })).headers['set-cookie'],
    ).split(';')[0];
    const foreign = await app.inject({
      method: 'POST',
      url: '/api/session/end-all',
      headers: { cookie: String(cookie), host: 'web.example', origin: 'https://evil.example' },
    });
    expect(foreign.statusCode).toBe(403);
    expect(foreign.json()).toMatchObject({ code: 'CrossOrigin' });
    const sameSite = await app.inject({
      method: 'DELETE',
      url: '/api/session',
      headers: { cookie: String(cookie), host: 'web.example', 'sec-fetch-site': 'same-origin' },
    });
    expect(sameSite.statusCode).toBe(204);
    expect(sameSite.headers['set-cookie']).toMatch(/^webarchi_session_test=; .*Max-Age=0/);
  }, 30_000);

  it('ends everywhere when the user signs out everywhere', async () => {
    const first = await bearerToken('admin', ADMIN_PASSWORD);
    const second = await bearerToken('admin', ADMIN_PASSWORD);
    const ended = await appOf().app.inject({
      method: 'POST',
      url: '/api/session/end-all',
      headers: { authorization: `Bearer ${first}` },
    });
    expect(ended.statusCode).toBe(204);
    appOf().access.authentication.forget(
      defined(await appOf().access.store.userByEmail(ADMIN_EMAIL)),
    );
    const after = await appOf().app.inject({
      method: 'GET',
      url: '/api/session',
      headers: { authorization: `Bearer ${second}` },
    });
    expect(after.statusCode).toBe(401);
    expect(after.json()).toMatchObject({
      code: 'Unauthenticated',
      message: 'The session has ended',
    });
  }, 30_000);
});

describe('the password change', () => {
  it('needs the current password, keeps the policy, and gives this session a new token', async () => {
    const { app } = appOf();
    const token = await bearerToken('admin', ADMIN_PASSWORD);
    const weak = await app.inject({
      method: 'POST',
      url: '/api/session/password',
      headers: { authorization: `Bearer ${token}` },
      payload: { currentPassword: ADMIN_PASSWORD, newPassword: 'short' },
    });
    expect(weak.statusCode).toBe(400);
    expect(weak.json()).toMatchObject({ code: 'WeakPassword' });
    const wrong = await app.inject({
      method: 'POST',
      url: '/api/session/password',
      headers: { authorization: `Bearer ${token}` },
      payload: { currentPassword: 'not it at all', newPassword: 'a brand new password' },
    });
    expect(wrong.statusCode).toBe(401);
    const changed = await app.inject({
      method: 'POST',
      url: '/api/session/password',
      headers: { authorization: `Bearer ${token}` },
      payload: { currentPassword: ADMIN_PASSWORD, newPassword: 'a brand new password' },
    });
    expect(changed.statusCode).toBe(200);
    const body = changed.json<{ token: string; user: { mustChangePassword: boolean } }>();
    expect(body.token).toMatch(/^v1\./);
    expect(body.user.mustChangePassword).toBe(false);
    // The old token is of the earlier credential version.
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/api/session',
          headers: { authorization: `Bearer ${token}` },
        })
      ).statusCode,
    ).toBe(401);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/api/session',
          headers: { authorization: `Bearer ${body.token}` },
        })
      ).statusCode,
    ).toBe(200);
    // Back, for the other tests.
    const back = await app.inject({
      method: 'POST',
      url: '/api/session/password',
      headers: { authorization: `Bearer ${body.token}` },
      payload: { currentPassword: 'a brand new password', newPassword: ADMIN_PASSWORD },
    });
    expect(back.statusCode).toBe(200);
  }, 60_000);

  it('is the one thing a user with a required change may do, besides reading and ending the session', async () => {
    const { app, access } = appOf();
    const admin = defined(await access.store.userByEmail(ADMIN_EMAIL));
    const user = await access.store.createUser(
      {
        email: 'fresh@example.org',
        emailVerified: true,
        displayName: 'Fresh',
        level: 'user',
        passwordHash: defined(await access.store.credentialOf(admin)).passwordHash,
        mustChangePassword: true,
      },
      admin.iri,
    );
    const token = await bearerToken('fresh', ADMIN_PASSWORD);
    const read = await app.inject({
      method: 'GET',
      url: '/api/session',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(read.statusCode).toBe(200);
    expect(read.json()).toMatchObject({
      user: { email: 'fresh@example.org', mustChangePassword: true },
    });
    const refused = await app.inject({
      method: 'GET',
      url: '/api/models',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(refused.statusCode).toBe(403);
    expect(refused.json()).toMatchObject({ code: 'PasswordChangeRequired' });
    const changed = await app.inject({
      method: 'POST',
      url: '/api/session/password',
      headers: { authorization: `Bearer ${token}` },
      payload: { currentPassword: ADMIN_PASSWORD, newPassword: 'fresh and strong password' },
    });
    expect(changed.statusCode).toBe(200);
    const allowed = await app.inject({
      method: 'GET',
      url: '/api/models',
      headers: { authorization: `Bearer ${changed.json<{ token: string }>().token}` },
    });
    expect(allowed.statusCode).toBe(200);
    expect(await access.store.userById(user.id)).toMatchObject({ credentialVersion: 1 });
  }, 60_000);
});

describe('the reissue of a token', () => {
  it('comes with a mutation after a day of use, as a cookie or in x-webarchi-session, never with a read', async () => {
    const { app } = appOf();
    const token = await bearerToken('admin', ADMIN_PASSWORD);
    clock += 24 * 3600 + 1;
    const read = await app.inject({
      method: 'GET',
      url: '/api/models',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(read.statusCode).toBe(200);
    expect(read.headers[SESSION_HEADER]).toBeUndefined();
    const own = await app.inject({
      method: 'GET',
      url: '/api/session',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(own.headers[SESSION_HEADER]).toMatch(/^v1\./);
    const model = (
      await app.inject({
        method: 'GET',
        url: '/api/models/m1',
        headers: { authorization: `Bearer ${token}` },
      })
    ).json<{
      version: string;
    }>();
    const edited = await app.inject({
      method: 'POST',
      url: '/api/models/m1/operations',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        operation: {
          type: 'rename',
          target: { kind: 'model' },
          name: 'Renamed again',
          expected: model.version,
        },
      },
    });
    expect(edited.statusCode).toBe(200);
    expect(edited.headers[SESSION_HEADER]).toMatch(/^v1\./);
    expect(edited.headers[SESSION_HEADER]).not.toBe(token);
  }, 30_000);
});

describe('the stored triples of a login', () => {
  it('never include a password: the hash only', () => {
    const stored = appOf().healthyData.stored();
    expect(stored.some((item) => JSON.stringify(item.triple).includes(ADMIN_PASSWORD))).toBe(false);
    expect(stored.some((item) => item.triple.predicate === ACC_TERMS.passwordHash)).toBe(true);
    expect(stored.some((item) => item.triple.predicate === RDF_TERMS.lastChangedBy)).toBe(true);
  });
});

describe('the session routes and the reissue (the review of pull request B)', () => {
  /** A user of these tests alone, with the admin's password, so that the admin's stays. */
  async function reissuedUser(name: string): Promise<void> {
    const { access } = appOf();
    const admin = defined(await access.store.userByEmail(ADMIN_EMAIL));
    await access.store.createUser(
      {
        email: addr(name),
        emailVerified: true,
        displayName: name,
        level: 'user',
        passwordHash: defined(await access.store.credentialOf(admin)).passwordHash,
        mustChangePassword: false,
      },
      admin.iri,
    );
  }
  const cookieOf = (response: { headers: Record<string, unknown> }) =>
    String(response.headers['set-cookie']).split(';')[0] ?? '';
  const setCookies = (response: { headers: Record<string, unknown> }): string[] => {
    const header = response.headers['set-cookie'] as string | readonly string[] | undefined;
    return header === undefined ? [] : typeof header === 'string' ? [header] : [...header];
  };
  const sameSite = { host: 'web.example', 'sec-fetch-site': 'same-origin' };

  it('clears the cookie on a sign-out after a day of use, without a second one', async () => {
    await reissuedUser('leaving');
    const cookie = cookieOf(await login({ email: addr('leaving'), password: ADMIN_PASSWORD }));
    clock += 24 * 3600 + 1;
    const out = await appOf().app.inject({
      method: 'DELETE',
      url: '/api/session',
      headers: { cookie, ...sameSite },
    });
    expect(out.statusCode).toBe(204);
    const cookies = setCookies(out);
    expect(cookies).toHaveLength(1);
    expect(cookies[0]).toMatch(/Max-Age=0/);
    expect(cookies[0]).not.toMatch(/=v1\./);
  }, 30_000);

  it('sets one cookie of the new credential version on a password change after a day of use', async () => {
    await reissuedUser('changing');
    const cookie = cookieOf(await login({ email: addr('changing'), password: ADMIN_PASSWORD }));
    clock += 24 * 3600 + 1;
    const changed = await appOf().app.inject({
      method: 'POST',
      url: '/api/session/password',
      headers: { cookie, ...sameSite },
      payload: { currentPassword: ADMIN_PASSWORD, newPassword: 'a changed strong password' },
    });
    expect(changed.statusCode).toBe(200);
    const cookies = setCookies(changed);
    expect(cookies).toHaveLength(1);
    const next = cookies[0]?.split(';')[0] ?? '';
    expect(next).toMatch(/=v1\./);
    const read = await appOf().app.inject({
      method: 'GET',
      url: '/api/session',
      headers: { cookie: next },
    });
    expect(read.statusCode).toBe(200);
    expect(read.json()).toMatchObject({ user: { email: addr('changing') } });
  }, 30_000);

  it('gives a bearer client the new token in the body only, never a stale one in the header', async () => {
    await reissuedUser('bearing');
    const token = await bearerToken('bearing', ADMIN_PASSWORD);
    clock += 24 * 3600 + 1;
    const changed = await appOf().app.inject({
      method: 'POST',
      url: '/api/session/password',
      headers: { authorization: `Bearer ${token}` },
      payload: { currentPassword: ADMIN_PASSWORD, newPassword: 'another strong password' },
    });
    expect(changed.statusCode).toBe(200);
    expect(changed.headers[SESSION_HEADER]).toBeUndefined();
    const ended = await appOf().app.inject({
      method: 'POST',
      url: '/api/session/end-all',
      headers: { authorization: `Bearer ${changed.json<{ token: string }>().token}` },
    });
    expect(ended.statusCode).toBe(204);
    expect(ended.headers[SESSION_HEADER]).toBeUndefined();
    // The route clears the cookie for every carrier; nothing sets one after it.
    expect(setCookies(ended).map((cookie) => cookie.includes('Max-Age=0'))).toEqual([true]);
  }, 30_000);
});

describe('the cookie of a session that has ended', () => {
  it('is cleared for a user who is deleted or disabled, and left when the credential version was raised', async () => {
    const { app, access } = appOf();
    const admin = defined(await access.store.userByEmail(ADMIN_EMAIL));
    for (const [name, end, cleared] of [
      ['gone', (id: string) => access.store.deleteUser(id, admin.iri), true],
      ['off', (id: string) => access.store.updateUser(id, { enabled: false }, admin.iri), true],
      // The session may go on in the same browser with another token (ADR-0017).
      ['raised', (id: string) => access.store.endSessions(id, admin.iri), false],
    ] as const) {
      const user = await access.store.createUser(
        {
          email: addr(`ends-${name}`),
          emailVerified: true,
          displayName: name,
          level: 'user',
          mustChangePassword: false,
        },
        admin.iri,
      );
      const { token } = issueToken(
        access.keys,
        { userId: user.id, credentialVersion: user.credentialVersion },
        clock,
      );
      await end(user.id);
      const refused = await app.inject({
        method: 'GET',
        url: '/api/session',
        headers: { cookie: `webarchi_session_test=${token}` },
      });
      expect(refused.statusCode, name).toBe(401);
      expect(refused.json()).toMatchObject({
        code: 'Unauthenticated',
        message: 'The session has ended',
      });
      if (cleared) {
        expect(refused.headers['set-cookie'], name).toMatch(/^webarchi_session_test=; .*Max-Age=0/);
      } else {
        expect(refused.headers['set-cookie'], name).toBeUndefined();
      }
    }
  }, 30_000);
});

describe('a public route with a token it cannot use (the review of pull request B)', () => {
  it('signs in despite a stale token, and answers the health route', async () => {
    const { app } = appOf();
    const stale = await login(
      { email: addr('admin'), password: ADMIN_PASSWORD, bearer: true },
      { authorization: 'Bearer v1.x.y' },
    );
    expect(stale.statusCode).toBe(200);
    const health = await app.inject({
      method: 'GET',
      url: '/api/health',
      headers: { cookie: 'webarchi_session_test=v1.not.valid' },
    });
    expect(health.statusCode).toBe(200);
    // A route that needs the session still refuses it, with the cookie cleared.
    const refused = await app.inject({
      method: 'GET',
      url: '/api/models',
      headers: { cookie: 'webarchi_session_test=v1.not.valid' },
    });
    expect(refused.statusCode).toBe(401);
    expect(refused.headers['set-cookie']).toMatch(/Max-Age=0/);
  }, 30_000);
});

describe('a public route called with a session that must change its password (#327)', () => {
  it('answers as it does without a session: the ways to sign in, the OpenAPI document, and a sign-in as someone else', async () => {
    const { app, access } = appOf();
    const admin = defined(await access.store.userByEmail(ADMIN_EMAIL));
    await access.store.createUser(
      {
        email: 'bound@example.org',
        emailVerified: true,
        displayName: 'Bound',
        level: 'user',
        passwordHash: defined(await access.store.credentialOf(admin)).passwordHash,
        mustChangePassword: true,
      },
      admin.iri,
    );
    const token = await bearerToken('bound', ADMIN_PASSWORD);
    const headers = { authorization: `Bearer ${token}` };
    for (const url of ['/api/session/methods', '/api/docs/openapi.json', '/api/health']) {
      const response = await app.inject({ method: 'GET', url, headers });
      expect([url, response.statusCode]).toEqual([url, 200]);
    }
    // Signing in as someone else replaces the session; the one that is bound refuses nothing here.
    const other = await login(
      { email: addr('admin'), password: ADMIN_PASSWORD, bearer: true },
      headers,
    );
    expect(other.statusCode).toBe(200);
    expect(other.json()).toMatchObject({ user: { email: ADMIN_EMAIL } });
    const code = await app.inject({
      method: 'POST',
      url: '/api/session/code',
      headers,
      payload: { email: 'nobody@example.org' },
    });
    expect(code.statusCode).toBe(202);
    // A route that needs the session still refuses it until the password is changed.
    const refused = await app.inject({ method: 'GET', url: '/api/models', headers });
    expect(refused.statusCode).toBe(403);
    expect(refused.json()).toMatchObject({ code: 'PasswordChangeRequired' });
    const directory = await app.inject({ method: 'GET', url: '/api/users', headers });
    expect(directory.json()).toMatchObject({ statusCode: 403, code: 'PasswordChangeRequired' });
  }, 60_000);
});

describe('the Origin check of a public route that changes something (#327)', () => {
  it('refuses the cookie of a session that must change its password from another origin, and takes it from its own', async () => {
    const { app, access } = appOf();
    const admin = defined(await access.store.userByEmail(ADMIN_EMAIL));
    await access.store.createUser(
      {
        email: 'bound-cookie@example.org',
        emailVerified: true,
        displayName: 'Bound by cookie',
        level: 'user',
        passwordHash: defined(await access.store.credentialOf(admin)).passwordHash,
        mustChangePassword: true,
      },
      admin.iri,
    );
    const signedIn = await login({ email: 'bound-cookie@example.org', password: ADMIN_PASSWORD });
    expect(signedIn.statusCode).toBe(200);
    expect(signedIn.json()).toMatchObject({ user: { mustChangePassword: true } });
    const cookie = String(signedIn.headers['set-cookie']).split(';')[0];
    const post = (url: string, payload: Record<string, unknown>, origin: string) =>
      app.inject({
        method: 'POST',
        url,
        payload,
        headers: { cookie: String(cookie), host: 'web.example', origin },
      });
    // The cookie rides along from a page on another origin: no public route takes the request,
    // although none of them needs the session.
    for (const [url, payload] of [
      ['/api/session', { email: addr('admin'), password: ADMIN_PASSWORD }],
      ['/api/session/code', { email: 'nobody@example.org' }],
      ['/api/session/code/verify', { email: 'nobody@example.org', code: '00000000' }],
    ] as const) {
      const foreign = await post(url, payload, 'https://evil.example');
      expect([url, foreign.statusCode]).toEqual([url, 403]);
      expect(foreign.json()).toMatchObject({ code: 'CrossOrigin' });
      expect(foreign.headers['set-cookie']).toBeUndefined();
    }
    // From the web's own origin the same cookie keeps nobody from signing in as someone else.
    const own = await post(
      '/api/session',
      { email: addr('admin'), password: ADMIN_PASSWORD },
      'http://web.example',
    );
    expect(own.statusCode).toBe(200);
    expect(own.json()).toMatchObject({ user: { email: ADMIN_EMAIL } });
  }, 60_000);
});

describe('the clock of the user routes (#327)', () => {
  it('reads a sign-in attempt by the clock that kept it: one past its hour verifies no address', async () => {
    const { app, access } = appOf();
    const issuer = 'https://login.example/tenant/v2.0';
    const admin = await bearerToken('admin', ADMIN_PASSWORD);
    const create = (email: string, subject: string) =>
      app.inject({
        method: 'POST',
        url: '/api/users',
        headers: { authorization: `Bearer ${admin}` },
        payload: { email, displayName: subject, level: 'user', identity: { issuer, subject } },
      });
    const before = clock;
    try {
      for (const subject of ['sub-late', 'sub-timely']) {
        access.attempts.record(
          { issuer, subject, email: `${subject}@example.org`, emailVerified: true },
          clock,
        );
      }
      const timely = await create('sub-timely@example.org', 'sub-timely');
      expect(timely.statusCode).toBe(201);
      expect(timely.json()).toMatchObject({ user: { emailVerified: true } });
      // The app's clock, which the test sets, passes the hour of the attempt; the wall clock does not.
      clock += 60 * 60 + 1;
      const late = await create('sub-late@example.org', 'sub-late');
      expect(late.statusCode).toBe(201);
      expect(late.json()).toMatchObject({ user: { emailVerified: false } });
    } finally {
      clock = before;
    }
  }, 60_000);
});

describe('parallel login attempts (the review of pull request B)', () => {
  it('count towards the limit while they are under way', async () => {
    const { app } = appOf();
    const attempts = await Promise.all(
      Array.from({ length: 7 }, () =>
        app.inject({
          method: 'POST',
          url: '/api/session',
          payload: { email: addr('parallel'), password: 'not the password' },
        }),
      ),
    );
    const statuses = attempts.map((response) => response.statusCode).sort();
    expect(statuses.filter((status) => status === 401)).toHaveLength(5);
    expect(statuses.filter((status) => status === 429)).toHaveLength(2);
    const refused = attempts.find((response) => response.statusCode === 429);
    expect(Number(refused?.headers['retry-after'])).toBeGreaterThanOrEqual(1);
  }, 60_000);
});

describe('the sign-in by a one-time code and the verification of the address (ADR-0017)', () => {
  /** A user of these tests alone; verified or not, with the admin's password or without one. */
  async function userOf(
    name: string,
    options: {
      verified?: boolean;
      password?: boolean;
      enabled?: boolean;
      mustChange?: boolean;
    } = {},
  ) {
    const { access } = appOf();
    const admin = defined(await access.store.userByEmail(ADMIN_EMAIL));
    const hash = defined(await access.store.credentialOf(admin)).passwordHash;
    const user = await access.store.createUser(
      {
        email: addr(name),
        displayName: name,
        level: 'user',
        ...(options.verified === true ? { emailVerified: true } : {}),
        ...(options.password === false ? {} : { passwordHash: hash }),
        mustChangePassword: options.mustChange === true,
      },
      admin.iri,
    );
    if (options.enabled === false) {
      await access.store.setEnabled(user.id, false, admin.iri);
    }
    return user;
  }
  const requestCode = (email: string) =>
    appOf().app.inject({ method: 'POST', url: '/api/session/code', payload: { email } });
  const verifyCode = (email: string, code: string, bearer = false) =>
    appOf().app.inject({
      method: 'POST',
      url: '/api/session/code/verify',
      payload: { email, code, ...(bearer ? { bearer: true } : {}) },
    });
  const wrong = (code: string) => String((Number(code) + 1) % 100_000_000).padStart(8, '0');
  // Every test starts after the windows of the limits of the one before.
  beforeEach(() => {
    clock += 16 * 60;
  });

  it('answers a code request the same for a known and an unknown address, and mails the known one only', async () => {
    await userOf('coded', { verified: true });
    const known = await requestCode('Coded@Example.org');
    const unknown = await requestCode('nobody-at-all@example.org');
    expect(known.statusCode).toBe(202);
    expect(unknown.statusCode).toBe(202);
    expect(unknown.json()).toEqual(known.json());
    const code = await codeFor(appOf().access.mailer, addr('coded'));
    expect(code).toMatch(/^\d{8}$/);
    // An address that is no user's gets no mail at all, with a code or without (#167).
    expect(appOf().access.mailer.sent.filter((m) => m.to === 'nobody-at-all@example.org')).toEqual(
      [],
    );
    const mail = [...appOf().access.mailer.sent].reverse().find((m) => m.to === addr('coded'));
    expect(mail?.subject).toBe('Uw aangevraagde WebArchi inlogcode.');
    // The letter is to the user by the display name, which is the name the test gave.
    expect(mail?.text).toMatch(/^Beste coded,\n\n/);
    expect(mail?.text).toContain(`Uw code is ${code}.\n`);
    expect(mail?.text).toContain(
      'Deze is 10 minuten geldig. Gebruik hem om in te loggen op https://web.example\n',
    );
    // Its English translation follows it, with the same name, code, and address.
    expect(mail?.text).toContain('\nDear coded,\n\n');
    expect(mail?.text).toContain(`Your code is ${code}.\n`);
    expect(mail?.text).toContain(
      'It is valid for 10 minutes. Use it to sign in at https://web.example\n',
    );
    expect(mail?.text).not.toMatch(/https?:\/\/\S*code/);
  });

  it('signs in with the code once, as a cookie or a bearer, and refuses it again or after ten minutes', async () => {
    await userOf('once', { verified: true });
    await requestCode(addr('once'));
    const code = await codeFor(appOf().access.mailer, addr('once'));
    expect((await verifyCode(addr('once'), wrong(code))).json()).toMatchObject({
      code: 'InvalidCode',
    });
    const signedIn = await verifyCode(addr('ONCE'), ` ${code} `, true);
    expect(signedIn.statusCode).toBe(200);
    expect(signedIn.json()).toMatchObject({
      user: { email: addr('once'), emailVerified: true, hasPassword: true },
    });
    expect(signedIn.json<{ token: string }>().token).toMatch(/^v1\./);
    expect((await verifyCode(addr('once'), code)).statusCode).toBe(401);
    // A new code, ten minutes and a second later.
    await requestCode(addr('once'));
    const later = await codeFor(appOf().access.mailer, addr('once'));
    expect(later).not.toBe(code);
    clock += 10 * 60 + 1;
    expect((await verifyCode(addr('once'), later)).statusCode).toBe(401);
  });

  it('takes no code of a client after its five wrong entries, and a new code voids the one before', async () => {
    await userOf('guessed', { verified: true });
    await requestCode(addr('guessed'));
    const code = await codeFor(appOf().access.mailer, addr('guessed'));
    for (let attempt = 0; attempt < 4; attempt++) {
      expect((await verifyCode(addr('guessed'), wrong(code))).statusCode).toBe(401);
    }
    // The fifth wrong one is the client's last, and the failures refuse the pair for the minute.
    expect((await verifyCode(addr('guessed'), wrong(code))).statusCode).toBe(401);
    expect((await verifyCode(addr('guessed'), code)).statusCode).toBe(429);
    clock += 61;
    expect((await verifyCode(addr('guessed'), code)).statusCode).toBe(401);
    await requestCode(addr('guessed'));
    const first = await codeFor(appOf().access.mailer, addr('guessed'));
    await requestCode(addr('guessed'));
    let second = first;
    for (let wait = 0; wait < 100 && second === first; wait++) {
      await new Promise((resolve) => setTimeout(resolve, 10));
      second = latestCode(appOf().access.mailer, addr('guessed')) ?? first;
    }
    if (second !== first) {
      expect((await verifyCode(addr('guessed'), first)).statusCode).toBe(401);
    }
    expect((await verifyCode(addr('guessed'), second)).statusCode).toBe(200);
  });

  it('asks a password sign-in with an unverified address for a code, which signs in and verifies it', async () => {
    const user = await userOf('unverified');
    const asked = await login({ email: addr('unverified'), password: ADMIN_PASSWORD });
    expect(asked.statusCode).toBe(403);
    expect(asked.json()).toMatchObject({ code: 'EmailNotVerified' });
    expect(asked.headers['set-cookie']).toBeUndefined();
    const code = await codeFor(appOf().access.mailer, addr('unverified'));
    const signedIn = await verifyCode(addr('unverified'), code);
    expect(signedIn.statusCode).toBe(200);
    expect(signedIn.json()).toMatchObject({ user: { emailVerified: true } });
    expect(await appOf().access.store.userById(user.id)).toMatchObject({
      emailVerifiedAt: new Date(clock * 1000).toISOString(),
    });
    // From now on the password alone signs in; a wrong password still answers 401.
    expect((await login({ email: addr('unverified'), password: ADMIN_PASSWORD })).statusCode).toBe(
      200,
    );
    expect(
      (await login({ email: addr('unverified'), password: 'wrong wrong wrong' })).json(),
    ).toMatchObject({ code: 'InvalidCredentials' });
  });

  it('mails nothing to a disabled user, and refuses its code', async () => {
    await userOf('disabled-one', { verified: true, enabled: false });
    expect((await requestCode(addr('disabled-one'))).statusCode).toBe(202);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(latestCode(appOf().access.mailer, addr('disabled-one'))).toBeUndefined();
    expect((await verifyCode(addr('disabled-one'), '12345678')).statusCode).toBe(401);
  });

  it('limits code requests per address and client, with Retry-After', async () => {
    for (let attempt = 0; attempt < CODE_REQUEST_LIMITS.pair.times; attempt++) {
      expect((await requestCode('limited@example.org')).statusCode).toBe(202);
    }
    const refused = await requestCode('Limited@Example.org');
    expect(refused.statusCode).toBe(429);
    expect(Number(refused.headers['retry-after'])).toBeGreaterThan(0);
    expect((await requestCode('another-one@example.org')).statusCode).toBe(202);
  });

  it('lets a session begun with a code set a new password without the current one, also when a change is required', async () => {
    // A user who never got the given password, or forgot it: the code proves the address.
    await userOf('forgetful', { verified: true, mustChange: true });
    await requestCode(addr('forgetful'));
    const signedIn = await verifyCode(
      addr('forgetful'),
      await codeFor(appOf().access.mailer, addr('forgetful')),
      true,
    );
    expect(signedIn.json()).toMatchObject({
      user: {
        hasPassword: true,
        currentPasswordRequired: false,
        mustChangePassword: true,
        signedInWith: 'code',
      },
    });
    const token = signedIn.json<{ token: string }>().token;
    const session = await appOf().app.inject({
      method: 'GET',
      url: '/api/session',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(session.json()).toMatchObject({
      user: { currentPasswordRequired: false, signedInWith: 'code' },
    });
    const blocked = await appOf().app.inject({
      method: 'GET',
      url: '/api/models',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(blocked.json()).toMatchObject({ code: 'PasswordChangeRequired' });
    const changed = await appOf().app.inject({
      method: 'POST',
      url: '/api/session/password',
      headers: { authorization: `Bearer ${token}` },
      payload: { newPassword: 'a password I will remember' },
    });
    expect(changed.statusCode).toBe(200);
    expect(changed.json()).toMatchObject({
      user: { mustChangePassword: false, currentPasswordRequired: true },
    });
    // The session of a password sign-in needs the current password, as before.
    const byPassword = await login({
      email: addr('forgetful'),
      password: 'a password I will remember',
      bearer: true,
    });
    expect(byPassword.json()).toMatchObject({
      user: { currentPasswordRequired: true, signedInWith: 'password' },
    });
    const without = await appOf().app.inject({
      method: 'POST',
      url: '/api/session/password',
      headers: { authorization: `Bearer ${byPassword.json<{ token: string }>().token}` },
      payload: { newPassword: 'yet another password of mine' },
    });
    expect(without.statusCode).toBe(401);
  });

  it('counts a code for the address it was mailed to only: after a change of the address it neither signs in nor verifies', async () => {
    const user = await userOf('mover', { verified: true });
    await requestCode(addr('mover'));
    const code = await codeFor(appOf().access.mailer, addr('mover'));
    const admin = defined(await appOf().access.store.userByEmail(ADMIN_EMAIL));
    await appOf().access.store.updateUser(user.id, { email: addr('moved') }, admin.iri);
    expect((await verifyCode(addr('moved'), code)).json()).toMatchObject({ code: 'InvalidCode' });
    expect((await appOf().access.store.userById(user.id))?.emailVerifiedAt).toBeUndefined();
  });

  it('lets a user without a password sign in by code and set a first password without a current one', async () => {
    await userOf('codeonly', { password: false });
    // A password sign-in has nothing to check: the same refusal as a wrong password.
    expect((await login({ email: addr('codeonly'), password: 'anything at all' })).statusCode).toBe(
      401,
    );
    await requestCode(addr('codeonly'));
    const code = await codeFor(appOf().access.mailer, addr('codeonly'));
    const signedIn = await verifyCode(addr('codeonly'), code, true);
    expect(signedIn.json()).toMatchObject({
      user: { hasPassword: false, mustChangePassword: false },
    });
    const token = signedIn.json<{ token: string }>().token;
    const set = await appOf().app.inject({
      method: 'POST',
      url: '/api/session/password',
      headers: { authorization: `Bearer ${token}` },
      payload: { newPassword: 'a first password of mine' },
    });
    expect(set.statusCode).toBe(200);
    expect(set.json()).toMatchObject({ user: { hasPassword: true } });
    expect(
      (await login({ email: addr('codeonly'), password: 'a first password of mine' })).statusCode,
    ).toBe(200);
    // With a password, the current one is required again.
    const next = await bearerToken('codeonly', 'a first password of mine');
    const without = await appOf().app.inject({
      method: 'POST',
      url: '/api/session/password',
      headers: { authorization: `Bearer ${next}` },
      payload: { newPassword: 'another password of mine' },
    });
    expect(without.statusCode).toBe(401);
  });
});

describe('an installation without mail (ADR-0017)', () => {
  it('answers 503 MailUnavailable for a code, and for a password sign-in that needs the verification', async () => {
    const quiet = await operationsApp([], {
      access: { nowSeconds: () => clock, sendsMail: false },
      now: () => new Date(clock * 1000),
    });
    try {
      const access = defined(quiet.access);
      await access.store.ensureRegistry(SYSTEM_ACTOR);
      const hash = await hashPassword(ADMIN_PASSWORD);
      await access.store.createUser(
        {
          email: 'pending@example.org',
          displayName: 'Pending',
          level: 'user',
          passwordHash: hash,
          mustChangePassword: false,
        },
        SYSTEM_ACTOR,
      );
      const code = await quiet.app.inject({
        method: 'POST',
        url: '/api/session/code',
        payload: { email: 'pending@example.org' },
      });
      expect(code.statusCode).toBe(503);
      expect(code.json()).toMatchObject({ code: 'MailUnavailable' });
      const login = await quiet.app.inject({
        method: 'POST',
        url: '/api/session',
        payload: { email: 'pending@example.org', password: ADMIN_PASSWORD },
      });
      expect(login.statusCode).toBe(503);
      expect(login.json()).toMatchObject({ code: 'MailUnavailable' });
    } finally {
      await quiet.app.close();
    }
  }, 60_000);
});

describe('the ways to sign in (iteration 20b, workset O1)', () => {
  it('tells anyone the local login with mail and no provider, as this app is built', async () => {
    const response = await appOf().app.inject({ method: 'GET', url: '/api/session/methods' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      password: true,
      code: true,
      provider: null,
      breakGlass: false,
    });
  });

  it('leaves the code out without mail', async () => {
    const withoutMail = await operationsApp([], { access: { sendsMail: false } });
    try {
      const response = await withoutMail.app.inject({ method: 'GET', url: '/api/session/methods' });
      expect(response.json()).toEqual({
        password: true,
        code: false,
        provider: null,
        breakGlass: false,
      });
    } finally {
      await withoutMail.app.close();
    }
  });

  it('with the local login off, refuses the password and the code for everyone but the first admin', async () => {
    const providerOnly = await operationsApp([], {
      access: { localLogin: false, provider: { name: 'Mock' }, breakGlassEmail: ADMIN_EMAIL },
    });
    const { app, access } = providerOnly;
    try {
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
      const methods = await app.inject({ method: 'GET', url: '/api/session/methods' });
      expect(methods.json()).toEqual({
        password: false,
        code: false,
        provider: { name: 'Mock' },
        breakGlass: true,
      });
      // The break-glass: the first admin signs in with the password.
      const admin = await app.inject({
        method: 'POST',
        url: '/api/session',
        payload: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD, bearer: true },
      });
      expect(admin.statusCode).toBe(200);
      // The session says the local login takes the first admin, and nobody else, an admin
      // included: the web offers a password only then, and the password change refuses otherwise.
      expect(admin.json()).toMatchObject({ user: { localLogin: true } });
      const token = admin.json<{ token: string }>().token;
      const created = await app.inject({
        method: 'POST',
        url: '/api/users',
        headers: { authorization: `Bearer ${token}` },
        payload: {
          email: 'sso@example.org',
          displayName: 'Sso',
          level: 'user',
          password: 'a long enough password',
          mustChangePassword: false,
        },
      });
      expect(created.statusCode).toBe(201);
      // A second admin with a password that must change, as a provider sign-in finds it: the
      // password takes nobody but the first admin here, so the change binds nothing, and the
      // user is not held before a dialog whose only way out is refused.
      const second = await app.inject({
        method: 'POST',
        url: '/api/users',
        headers: { authorization: `Bearer ${token}` },
        payload: {
          email: 'second-admin@example.org',
          displayName: 'Second',
          level: 'admin',
          password: 'a password that must change',
        },
      });
      expect(second.statusCode).toBe(201);
      const secondId = second.json<{ user: { id: string } }>().user.id;
      const minted = issueToken(
        access.keys,
        { userId: secondId, credentialVersion: 0, byProvider: true },
        Math.floor(Date.now() / 1000),
      ).token;
      const secondSession = await app.inject({
        method: 'GET',
        url: '/api/session',
        headers: { authorization: `Bearer ${minted}` },
      });
      expect(secondSession.statusCode).toBe(200);
      expect(secondSession.json()).toMatchObject({
        user: { level: 'admin', localLogin: false, mustChangePassword: false, hasPassword: true },
      });
      const models = await app.inject({
        method: 'GET',
        url: '/api/models',
        headers: { authorization: `Bearer ${minted}` },
      });
      expect(models.statusCode).toBe(200);
      const change = await app.inject({
        method: 'POST',
        url: '/api/session/password',
        headers: { authorization: `Bearer ${minted}` },
        payload: { newPassword: 'a password nobody can use' },
      });
      expect(change.statusCode).toBe(403);
      expect(change.json()).toMatchObject({ code: 'LocalLoginOff' });
      // Everyone else is refused before any lookup, the same for a stored and an unknown address.
      for (const email of ['sso@example.org', 'nobody@example.org']) {
        const password = await app.inject({
          method: 'POST',
          url: '/api/session',
          payload: { email, password: 'a long enough password', bearer: true },
        });
        expect(password.statusCode).toBe(403);
        expect(password.json()).toMatchObject({ code: 'LocalLoginOff' });
        const code = await app.inject({
          method: 'POST',
          url: '/api/session/code',
          payload: { email },
        });
        expect(code.statusCode).toBe(403);
        const verify = await app.inject({
          method: 'POST',
          url: '/api/session/code/verify',
          payload: { email, code: '12345678', bearer: true },
        });
        expect(verify.statusCode).toBe(403);
      }
    } finally {
      await app.close();
    }
  });

  it("refuses the first admin's address too once no enabled admin holds it", async () => {
    // The break-glass address on a user the bootstrap did not make an admin, or a demoted one.
    const demoted = await operationsApp([], {
      access: { localLogin: false, provider: { name: 'Mock' }, breakGlassEmail: 'sso@example.org' },
    });
    const { app, access } = demoted;
    try {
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
      await access.store.createUser(
        {
          email: 'sso@example.org',
          displayName: 'Sso',
          level: 'user',
          passwordHash: await hashPassword('a long enough password'),
          mustChangePassword: false,
          emailVerified: true,
        },
        SYSTEM_ACTOR,
      );
      const password = await app.inject({
        method: 'POST',
        url: '/api/session',
        payload: { email: 'sso@example.org', password: 'a long enough password', bearer: true },
      });
      expect(password.statusCode).toBe(403);
      expect(password.json()).toMatchObject({ code: 'LocalLoginOff' });
      const before = access.mailer.sent.length;
      const code = await app.inject({
        method: 'POST',
        url: '/api/session/code',
        payload: { email: 'sso@example.org' },
      });
      expect(code.statusCode).toBe(202);
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(access.mailer.sent.length).toBe(before);
      const verify = await app.inject({
        method: 'POST',
        url: '/api/session/code/verify',
        payload: { email: 'sso@example.org', code: '123456', bearer: true },
      });
      expect(verify.statusCode).toBe(403);
    } finally {
      await app.close();
    }
  });
});

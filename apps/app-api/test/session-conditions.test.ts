// What a session needs of its user, each condition reached alone (ADR-0016, ADR-0017; issue
// #323). Disabling or deleting a user also raises its credential version, so a token of before is
// refused for its version whatever else the authentication checks; these tests take the other
// conditions one at a time: a user as the store never writes one (deleted and still enabled) from
// a store of the test's own, and through the app a disabled user with a token of the version it
// has now, and a code mailed before the user was disabled. Over HealthyData in memory.

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyReply, FastifyRequest } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { createAuthentication, type Session } from '../src/access/authentication.ts';
import { bootstrapAccess } from '../src/access/bootstrap.ts';
import { hashPassword } from '../src/access/password.ts';
import { issueToken, randomSessionKeys } from '../src/access/session-token.ts';
import type { Credential, User } from '../src/access/store.ts';
import { codeFor } from './mail-codes.ts';
import { SYSTEM_ACTOR, operationsApp, type OperationsApp } from './operations-app.ts';

const NOW = 1_800_000_000;
const USER_ID = '0f8fad5b-d9cb-469f-a165-708677289501';
const VERSION = 3;

const STORED: User = {
  id: USER_ID,
  iri: `https://synarch.nl/id/user/${USER_ID}`,
  displayName: 'Ann',
  email: 'ann@example.org',
  level: 'user',
  enabled: true,
  credentialVersion: VERSION,
  createdAt: '2026-12-04T12:00:00.000Z',
  createdBy: 'https://synarch.nl/id/actor/system',
};

/** The users that fail one condition each, with everything else as the token says. */
const FAILING: readonly (readonly [string, User | undefined])[] = [
  ['no user is stored', undefined],
  ['the user is disabled', { ...STORED, enabled: false }],
  ['the user is deleted', { ...STORED, deletedAt: '2026-12-04T12:30:00.000Z' }],
  ['the user has an earlier credential version', { ...STORED, credentialVersion: VERSION - 1 }],
  ['the user has a later credential version', { ...STORED, credentialVersion: VERSION + 1 }],
];

/** An authentication over a store that answers the one user, with or without a required change. */
function authenticationOf(user: User | undefined, mustChangePassword = false) {
  const keys = randomSessionKeys();
  const credential: Credential = {
    passwordHash: 'scrypt$131072$8$1$c2FsdA$aGFzaA',
    mustChangePassword,
    passwordChangedAt: STORED.createdAt,
  };
  const authentication = createAuthentication({
    store: {
      userById: (id) => Promise.resolve(id === USER_ID ? user : undefined),
      credentialOf: () => Promise.resolve(credential),
    },
    writes: { onFailedWrite: () => undefined },
    keys,
    cookie: { name: 'test', secure: true },
    now: () => NOW,
  });
  // The token of the version that the stored user of these tests has: only the user differs.
  const { token, claims } = issueToken(
    keys,
    { userId: USER_ID, credentialVersion: VERSION },
    NOW - 60,
  );
  return { authentication, token, claims };
}

/** A read with a bearer token on a route that needs a session, and what was answered. */
async function authenticated(
  authentication: ReturnType<typeof authenticationOf>['authentication'],
  token: string,
) {
  const sent: { status?: number; body?: unknown } = {};
  const reply = {
    code(status: number) {
      sent.status = status;
      return reply;
    },
    header() {
      return reply;
    },
    send(body: unknown) {
      sent.body = body;
      return reply;
    },
  };
  const request = {
    id: 'request-1',
    method: 'GET',
    url: '/api/models',
    headers: { authorization: `Bearer ${token}` },
    routeOptions: { schema: { 'x-access': { signedIn: true } } },
    protocol: 'https',
    host: 'webarchi.example.org',
    session: undefined,
  } as unknown as FastifyRequest;
  await authentication.authenticate(request, reply as unknown as FastifyReply);
  return { session: request.session, sent };
}

describe('the conditions of a session, each alone (issue #323)', () => {
  it('gives the session to a user who is stored, enabled, not deleted, and of the same version', async () => {
    const { authentication, token } = authenticationOf(STORED);
    const { session, sent } = await authenticated(authentication, token);
    expect(sent).toEqual({});
    expect(session?.user).toEqual(STORED);
  });

  for (const [why, user] of FAILING) {
    it(`refuses the request when ${why}`, async () => {
      const { authentication, token } = authenticationOf(user);
      const { session, sent } = await authenticated(authentication, token);
      expect(session).toBeUndefined();
      expect(sent.status).toBe(401);
      expect(sent.body).toMatchObject({
        code: 'Unauthenticated',
        message: 'The session has ended',
      });
    });

    it(`ends a response that outlives its request when ${why}`, async () => {
      const { authentication, claims } = authenticationOf(user);
      const session = { user: STORED, claims } as Session;
      expect(await authentication.holds(session)).toBe(false);
    });
  }

  it('keeps a response that outlives its request for the user as stored, until its token expires or a password change is required', async () => {
    const held = authenticationOf(STORED);
    const session = { user: STORED, claims: held.claims } as Session;
    expect(await held.authentication.holds(session)).toBe(true);
    expect(
      await held.authentication.holds({
        ...session,
        claims: { ...held.claims, expiresAt: NOW },
      }),
    ).toBe(false);
    const bound = authenticationOf(STORED, true);
    expect(
      await bound.authentication.holds({ user: STORED, claims: bound.claims } as Session),
    ).toBe(false);
  });
});

describe('a disabled user through the app (issue #323)', { timeout: 30_000 }, () => {
  const PASSWORD = 'a password of twelve or more';
  const ADMIN_EMAIL = 'admin@example.org';
  const silentLog = { info: () => undefined, warn: () => undefined, error: () => undefined };
  type App = OperationsApp & { access: NonNullable<OperationsApp['access']> };
  let built: OperationsApp | undefined;
  let dir: string;
  let clock = NOW;
  let passwordHash: string;
  let made = 0;

  function appOf(): App {
    if (built?.access === undefined) {
      throw new Error('the app was not built');
    }
    return built as App;
  }

  /** A verified user of one test, with the password of the tests. */
  async function userOf(): Promise<User & { readonly email: string }> {
    const email = `user-${String(++made)}@example.org`;
    const user = await appOf().access.store.createUser(
      {
        email,
        displayName: `User ${String(made)}`,
        level: 'user',
        emailVerified: true,
        passwordHash,
        mustChangePassword: false,
      },
      SYSTEM_ACTOR,
    );
    return { ...user, email };
  }

  /** Disables the user as an admin does, and forgets it as the route does. */
  async function disable(user: User): Promise<User> {
    const { access } = appOf();
    const disabled = await access.store.updateUser(user.id, { enabled: false }, SYSTEM_ACTOR);
    access.authentication.forget(user.id);
    expect(disabled.enabled).toBe(false);
    return disabled;
  }

  const post = (url: string, payload: Record<string, unknown>) =>
    appOf().app.inject({ method: 'POST', url, payload });

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'webarchi-disabled-user-'));
    writeFileSync(join(dir, 'admin-password'), `${PASSWORD}\n`);
    built = await operationsApp([], {
      access: { nowSeconds: () => clock },
      now: () => new Date(clock * 1000),
    });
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
    passwordHash = await hashPassword(PASSWORD);
  }, 60_000);

  afterAll(async () => {
    await built?.app.close();
    rmSync(dir, { recursive: true, force: true });
  });

  // Every test starts after the windows of the limits of the one before.
  beforeEach(() => {
    clock += 16 * 60;
  });

  it('is not signed in by a code that was mailed before the user was disabled', async () => {
    const user = await userOf();
    expect((await post('/api/session/code', { email: user.email })).statusCode).toBe(202);
    const code = await codeFor(appOf().access.mailer, user.email);
    await disable(user);
    const refused = await post('/api/session/code/verify', { email: user.email, code });
    expect(refused.statusCode).toBe(401);
    expect(refused.json()).toMatchObject({ code: 'InvalidCode' });
    expect(refused.headers['set-cookie']).toBeUndefined();
    const bearer = await post('/api/session/code/verify', {
      email: user.email,
      code,
      bearer: true,
    });
    expect(bearer.statusCode).toBe(401);
    expect(bearer.json<{ token?: string }>().token).toBeUndefined();
  });

  it('signs in with that code while enabled: the control of the test above', async () => {
    const user = await userOf();
    await post('/api/session/code', { email: user.email });
    const code = await codeFor(appOf().access.mailer, user.email);
    const signedIn = await post('/api/session/code/verify', { email: user.email, code });
    expect(signedIn.statusCode).toBe(200);
  });

  it('is not signed in by its password, with the answer of a wrong one', async () => {
    const user = await userOf();
    const before = await post('/api/session', { email: user.email, password: PASSWORD });
    expect(before.statusCode).toBe(200);
    await disable(user);
    const refused = await post('/api/session', { email: user.email, password: PASSWORD });
    expect(refused.statusCode).toBe(401);
    expect(refused.json()).toMatchObject({ code: 'InvalidCredentials' });
    expect(refused.headers['set-cookie']).toBeUndefined();
  });

  it('is refused with a token of the credential version it has now', async () => {
    // A token that the version does not refuse: the state of the user alone does.
    const user = await userOf();
    const disabled = await disable(user);
    const { token } = issueToken(
      appOf().access.keys,
      { userId: user.id, credentialVersion: disabled.credentialVersion },
      clock,
    );
    for (const url of ['/api/session', '/api/models', '/api/templates']) {
      const response = await appOf().app.inject({
        method: 'GET',
        url,
        headers: { authorization: `Bearer ${token}` },
      });
      expect(response.statusCode, url).toBe(401);
      expect(response.json(), url).toMatchObject({
        code: 'Unauthenticated',
        message: 'The session has ended',
      });
    }
    // The same token once the user is enabled again: the control, as enabling raises no version.
    await appOf().access.store.updateUser(user.id, { enabled: true }, SYSTEM_ACTOR);
    appOf().access.authentication.forget(user.id);
    const again = await appOf().app.inject({
      method: 'GET',
      url: '/api/session',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(again.statusCode).toBe(200);
  });

  it('is refused with the token of before it was disabled', async () => {
    const user = await userOf();
    const login = await post('/api/session', {
      email: user.email,
      password: PASSWORD,
      bearer: true,
    });
    const token = login.json<{ token: string }>().token;
    await disable(user);
    const response = await appOf().app.inject({
      method: 'GET',
      url: '/api/session',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(response.statusCode).toBe(401);
    // Enabled again, the token of before stays ended: disabling raised the credential version.
    await appOf().access.store.updateUser(user.id, { enabled: true }, SYSTEM_ACTOR);
    appOf().access.authentication.forget(user.id);
    const again = await appOf().app.inject({
      method: 'GET',
      url: '/api/session',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(again.statusCode).toBe(401);
  });
});

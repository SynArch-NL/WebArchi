// The user's own session routes when an admin deletes the user while the request runs, after the
// authentication read the user and before the store's write (#385): the store refuses the write to
// the tombstone, and the route answers as for a session that has ended (ADR-0016), or at the
// sign-in by code as for an address without a user (ADR-0017). So do the routes of the users that ask
// an admin for the current password (own-account-confirmed.test.ts). The deletion commits from another
// access store over the same HealthyData in memory, just before the route's write is tried.

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { Level } from '@webarchi/core';
import { memoryCertificate } from '@webarchi/healthydata-client/testing';
import { hashPassword } from '../src/access/password.ts';
import { SESSIONS_END_LIMIT } from '../src/access/rate-limit.ts';
import { createAccessStore, type AccessStore } from '../src/access/store.ts';
import { createHealthyDataClient } from '../src/healthydata/client.ts';
import { createModelStore } from '../src/models/model-store.ts';
import { codeFor } from './mail-codes.ts';
import {
  APP_API_CLIENT,
  BASE_IRI,
  SYSTEM_ACTOR,
  operationsApp,
  type OperationsApp,
} from './operations-app.ts';

const PASSWORD = 'the right password of the test';
let clock = 1_800_000_000;
let built: OperationsApp | undefined;
let hash: string;
/** The log's lines, for what a route says of the end. */
let lines = '';
/** Another instance's access store, whose deletion of a user commits while a route runs. */
let competitor: AccessStore;
/** The deletion to commit before the next dry run of a write, once. */
const race: { deletion: (() => Promise<unknown>) | undefined } = { deletion: undefined };

function appOf(): OperationsApp {
  if (built === undefined) {
    throw new Error('the app was not built');
  }
  return built;
}

const addr = (name: string) => `${name}@example.org`;

/** A user of one test alone, with the test's password. */
async function userOf(name: string, verified = true, level: Level = 'user') {
  return appOf().access.store.createUser(
    {
      email: addr(name),
      displayName: name,
      level,
      ...(verified ? { emailVerified: true } : {}),
      passwordHash: hash,
      mustChangePassword: false,
    },
    SYSTEM_ACTOR,
  );
}

/** The cookie of a session of the user, signed in with the password. */
async function cookieOf(name: string): Promise<string> {
  const response = await appOf().app.inject({
    method: 'POST',
    url: '/api/session',
    payload: { email: addr(name), password: PASSWORD },
  });
  expect(response.statusCode).toBe(200);
  return String(response.headers['set-cookie']).split(';')[0] ?? '';
}

const post = (url: string, cookie: string, payload?: Record<string, unknown>) =>
  send('POST', url, cookie, payload);

const send = (
  method: 'POST' | 'PATCH',
  url: string,
  cookie: string,
  payload?: Record<string, unknown>,
) =>
  appOf().app.inject({
    method,
    url,
    headers: { cookie, host: 'web.example', 'sec-fetch-site': 'same-origin' },
    ...(payload === undefined ? {} : { payload }),
  });

/** Arms the deletion of the user, to commit right before the route's write is tried. */
function deleteBeforeTheWrite(userId: string): void {
  race.deletion = () => competitor.deleteUser(userId, SYSTEM_ACTOR);
}

/** The answer of an ended session: 401 Unauthenticated, the challenge, and the cookie cleared. */
function expectEnded(response: Awaited<ReturnType<typeof post>>): void {
  expect(response.statusCode).toBe(401);
  expect(response.json()).toMatchObject({
    code: 'Unauthenticated',
    message: 'The session has ended',
  });
  expect(response.headers['www-authenticate']).toBe('Bearer');
  expect(String(response.headers['set-cookie'])).toMatch(/^webarchi_session_test=; .*Max-Age=0/);
  // The log names what ended it: the deletion, and no wrong password.
  expect(lines).toContain('the user was deleted during their request');
  expect(lines).not.toContain('wrong current passwords ended every session');
}

beforeAll(async () => {
  built = await operationsApp([], {
    access: { nowSeconds: () => clock },
    now: () => new Date(clock * 1000),
    log: {
      level: 'info',
      stream: {
        write: (line: string) => {
          lines += line;
        },
      },
    },
    beforeDryRun: async () => {
      const deletion = race.deletion;
      race.deletion = undefined;
      await deletion?.();
    },
  });
  const client = createHealthyDataClient({
    baseUrl: new URL('http://healthydata.test'),
    timeoutMs: 1000,
    fetch: built.healthyData.fetch,
    clientCertificate: memoryCertificate(APP_API_CLIENT.id),
    onBehalfOf: SYSTEM_ACTOR,
  });
  competitor = createAccessStore({
    client,
    store: createModelStore(client, {
      writeTimeoutMs: 1000,
      maxBodyBytes: 64 * 1024 * 1024,
      tripleBudget: 200_000,
    }),
    baseIri: BASE_IRI,
    now: () => new Date(clock * 1000),
  });
  await appOf().access.store.ensureRegistry(SYSTEM_ACTOR);
  hash = await hashPassword(PASSWORD);
  // The last enabled admin is never deleted: this one stays.
  await userOf('keeper', true, 'admin');
}, 60_000);

afterAll(async () => {
  await built?.app.close();
});

// Every test starts after the windows of the limits of the one before, with no deletion armed.
beforeEach(() => {
  clock += 16 * 60;
  race.deletion = undefined;
  lines = '';
});

describe('a user deleted while their own request runs (#385)', () => {
  it('ends the session at "sign out everywhere"', async () => {
    const user = await userOf('everywhere');
    const cookie = await cookieOf('everywhere');
    deleteBeforeTheWrite(user.id);
    const response = await post('/api/session/end-all', cookie);
    expect(race.deletion).toBeUndefined();
    expectEnded(response);
    expect((await appOf().access.store.userById(user.id))?.deletedAt).toMatch(/^\d{4}-/);
  }, 60_000);

  it('ends the session at a password change, and writes no credential to the tombstone', async () => {
    const user = await userOf('changing');
    const cookie = await cookieOf('changing');
    deleteBeforeTheWrite(user.id);
    const response = await post('/api/session/password', cookie, {
      currentPassword: PASSWORD,
      newPassword: 'a new password of mine',
    });
    expect(race.deletion).toBeUndefined();
    expectEnded(response);
    const stored = await appOf().access.store.userById(user.id);
    expect(stored?.deletedAt).toMatch(/^\d{4}-/);
    expect(await appOf().access.store.credentialOf(stored ?? user)).toBeUndefined();
  }, 60_000);

  /** The changes that the current password confirms, by the route of each. */
  const CONFIRMED = [
    {
      what: 'the own password',
      name: 'guessing',
      change: (_userId: string, cookie: string, currentPassword: string) =>
        post('/api/session/password', cookie, { currentPassword, newPassword: 'a new password' }),
    },
    {
      what: 'the own address',
      name: 'moving',
      change: (userId: string, cookie: string, currentPassword: string) =>
        send('PATCH', `/api/users/${userId}`, cookie, { currentPassword, email: addr('moved') }),
    },
    {
      what: 'an own identity',
      name: 'linking',
      change: (userId: string, cookie: string, currentPassword: string) =>
        post(`/api/users/${userId}/identities`, cookie, {
          currentPassword,
          issuer: 'https://login.example/tenant/v2.0',
          subject: 'sub-linking',
        }),
    },
  ] as const;

  it.each(CONFIRMED)(
    'ends the session at the fifth wrong current password for $what',
    async ({ name, change }) => {
      const user = await userOf(name, true, 'admin');
      const cookie = await cookieOf(name);
      for (let attempt = 0; attempt < SESSIONS_END_LIMIT.times - 1; attempt++) {
        const response = await change(user.id, cookie, 'not the password at all');
        expect(response.json()).toMatchObject({ code: 'InvalidCredentials' });
      }
      deleteBeforeTheWrite(user.id);
      const response = await change(user.id, cookie, 'not the password at all');
      expect(race.deletion).toBeUndefined();
      expectEnded(response);
    },
    60_000,
  );

  it.each(CONFIRMED)(
    'ends the session at the right one for $what, and writes nothing to the tombstone',
    async ({ name, change }) => {
      const user = await userOf(`${name}-right`, true, 'admin');
      const cookie = await cookieOf(`${name}-right`);
      deleteBeforeTheWrite(user.id);
      const response = await change(user.id, cookie, PASSWORD);
      expect(race.deletion).toBeUndefined();
      expectEnded(response);
      const { store } = appOf().access;
      const stored = await store.userById(user.id);
      expect(stored?.deletedAt).toMatch(/^\d{4}-/);
      expect(stored?.email).toBeUndefined();
      expect(await store.identitiesOf(user.id)).toEqual([]);
    },
    60_000,
  );

  it('answers the sign-in by code as for an address without a user, and hands out no session', async () => {
    const user = await userOf('coded', false);
    const requested = await appOf().app.inject({
      method: 'POST',
      url: '/api/session/code',
      payload: { email: addr('coded') },
    });
    expect(requested.statusCode).toBe(202);
    const code = await codeFor(appOf().access.mailer, addr('coded'));
    // The address is not verified yet, so the sign-in writes its verification: the deletion
    // commits before that write.
    deleteBeforeTheWrite(user.id);
    const response = await appOf().app.inject({
      method: 'POST',
      url: '/api/session/code/verify',
      payload: { email: addr('coded'), code },
    });
    expect(race.deletion).toBeUndefined();
    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({ code: 'InvalidCode' });
    expect(response.headers['set-cookie']).toBeUndefined();
    expect((await appOf().access.store.userById(user.id))?.deletedAt).toMatch(/^\d{4}-/);
  }, 60_000);
});

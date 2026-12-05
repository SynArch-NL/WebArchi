// The authentication's cache of users (performance plan F2, #246): requests for the same user that
// arrive together share one lookup; a user is kept for USER_CACHE_SECONDS from when it was asked
// for; a lookup under way when the instance's own write forgets the user keeps nothing, so the
// user of before the write does not come back; and after a write of users and grants that failed,
// which HealthyData may still commit, no user is kept until its time limit has passed (#256). And
// the confirmation of a request once its body has come (#298): a user forgotten while the lookup at
// its headers was under way is read again, as is one whose entry in the cache expired while the
// body arrived; within the time limit of a write that failed, the user of a request with a body is
// read only once the body has come, and so is that of one that shares a lookup asked for within it.

import type { FastifyReply, FastifyRequest } from 'fastify';
import { describe, expect, it, vi } from 'vitest';

import { createAccessData, type AccessData } from '../src/access/access-data.ts';
import {
  createAuthentication,
  USER_CACHE_SECONDS,
  type Session,
} from '../src/access/authentication.ts';
import { issueToken, randomSessionKeys } from '../src/access/session-token.ts';
import type { Credential, User } from '../src/access/store.ts';
import { createHealthyDataClient } from '../src/healthydata/client.ts';
import { createModelStore } from '../src/models/model-store.ts';
import { memoryCertificate, memoryHealthyData } from '@webarchi/healthydata-client/testing';
import { APP_API_CLIENT, BASE_IRI } from './operations-app.ts';

const SYSTEM = `${BASE_IRI}actor/system`;

const USER_ID = '0f8fad5b-d9cb-469f-a165-708677289501';
/** Writes of users and grants that never fail, for the tests of the cache alone. */
const NO_FAILED_WRITES = { onFailedWrite: () => undefined };
const OTHER_ID = '7c9e6679-7425-40de-944b-e07fc1f90ae7';

const user = (credentialVersion: number, id = USER_ID): User => ({
  id,
  iri: `https://synarch.nl/id/user/${id}`,
  displayName: id === USER_ID ? 'Ann' : 'Tom',
  email: id === USER_ID ? 'ann@example.org' : 'tom@example.org',
  level: 'user',
  enabled: true,
  credentialVersion,
  createdAt: '2026-11-27T12:00:00.000Z',
  createdBy: 'https://synarch.nl/id/actor/system',
});

/** A store whose answers the test gives, one by one, and which counts its lookups. */
function controlledStore() {
  const asked: {
    readonly id: string;
    answer(found: User | undefined): void;
    fail(error: Error): void;
  }[] = [];
  const store = {
    userById: (id: string) =>
      new Promise<User | undefined>((resolve, reject) => {
        asked.push({ id, answer: resolve, fail: reject });
      }),
    credentialOf: () => Promise.resolve<Credential | undefined>(undefined),
  };
  return { asked, store };
}

function sessionOf(credentialVersion: number, now: number, id = USER_ID): Session {
  return {
    user: user(credentialVersion, id),
    mustChangePassword: false,
    hasPassword: false,
    carrier: 'bearer',
    claims: {
      userId: id,
      credentialVersion,
      authTime: now,
      issuedAt: now,
      expiresAt: now + 3_600,
    },
  } as Session;
}

describe("the authentication's cache of users (performance plan F2)", () => {
  it('looks a user up once for requests that arrive together', async () => {
    const { asked, store } = controlledStore();
    const authentication = createAuthentication({
      store,
      writes: NO_FAILED_WRITES,
      keys: randomSessionKeys(),
      cookie: { name: 'test', secure: true },
      now: () => 1_000,
    });
    const together = Promise.all([1, 2, 3].map(() => authentication.holds(sessionOf(0, 1_000))));
    expect(asked).toHaveLength(1);
    asked[0]?.answer(user(0));
    expect(await together).toEqual([true, true, true]);
    // Kept: no lookup within the cache's time.
    expect(await authentication.holds(sessionOf(0, 1_000))).toBe(true);
    expect(asked).toHaveLength(1);
  });

  it(`keeps a user for ${String(USER_CACHE_SECONDS)} s from when it was asked for`, async () => {
    const { asked, store } = controlledStore();
    let clock = 1_000;
    const authentication = createAuthentication({
      store,
      writes: NO_FAILED_WRITES,
      keys: randomSessionKeys(),
      cookie: { name: 'test', secure: true },
      now: () => clock,
    });
    const first = authentication.holds(sessionOf(0, 1_000));
    clock = 1_010;
    asked[0]?.answer(user(0));
    await first;
    clock = 1_000 + USER_CACHE_SECONDS - 1;
    await authentication.holds(sessionOf(0, 1_000));
    expect(asked).toHaveLength(1);
    clock = 1_000 + USER_CACHE_SECONDS;
    void authentication.holds(sessionOf(0, 1_000));
    expect(asked).toHaveLength(2);
  });

  it('keeps nothing of a lookup under way when the user is forgotten', async () => {
    const { asked, store } = controlledStore();
    const authentication = createAuthentication({
      store,
      writes: NO_FAILED_WRITES,
      keys: randomSessionKeys(),
      cookie: { name: 'test', secure: true },
      now: () => 1_000,
    });
    // A lookup begins, the user's sessions are ended meanwhile, and the lookup answers the user of
    // before, version 0, after the lookup that began after the change has answered version 1.
    const before = authentication.holds(sessionOf(0, 1_000));
    authentication.forget(USER_ID);
    const after = authentication.holds(sessionOf(0, 1_000));
    expect(asked).toHaveLength(2);
    asked[1]?.answer(user(1));
    expect(await after).toBe(false);
    asked[0]?.answer(user(0));
    expect(await before).toBe(true);
    // The user of before was not kept: the session of version 0 holds no longer.
    expect(await authentication.holds(sessionOf(0, 1_000))).toBe(false);
    expect(asked).toHaveLength(2);
  });

  it('keeps the lookup of a user when another user is forgotten', async () => {
    const { asked, store } = controlledStore();
    const authentication = createAuthentication({
      store,
      writes: NO_FAILED_WRITES,
      keys: randomSessionKeys(),
      cookie: { name: 'test', secure: true },
      now: () => 1_000,
    });
    const lookup = authentication.holds(sessionOf(0, 1_000));
    authentication.forget(OTHER_ID);
    asked[0]?.answer(user(0));
    expect(await lookup).toBe(true);
    // Kept: the next request asks nothing.
    expect(await authentication.holds(sessionOf(0, 1_000))).toBe(true);
    expect(asked.map((each) => each.id)).toEqual([USER_ID]);
  });

  it('keeps nothing of a lookup that failed, and the next request asks again', async () => {
    const { asked, store } = controlledStore();
    const authentication = createAuthentication({
      store,
      writes: NO_FAILED_WRITES,
      keys: randomSessionKeys(),
      cookie: { name: 'test', secure: true },
      now: () => 1_000,
    });
    // The requests that joined the lookup share its failure.
    const together = [1, 2].map(async () => {
      try {
        return await authentication.holds(sessionOf(0, 1_000));
      } catch (error: unknown) {
        return error;
      }
    });
    expect(asked).toHaveLength(1);
    asked[0]?.fail(new Error('HealthyData is unavailable'));
    expect((await Promise.all(together)).map((each) => (each as Error).message)).toEqual([
      'HealthyData is unavailable',
      'HealthyData is unavailable',
    ]);
    const again = authentication.holds(sessionOf(0, 1_000));
    expect(asked).toHaveLength(2);
    asked[1]?.answer(user(0));
    expect(await again).toBe(true);
  });
});

describe('after a write of users and grants that failed (#256)', () => {
  it('keeps no user asked for within the write time limit, and keeps them after it', async () => {
    const { asked, store } = controlledStore();
    let failed: (holdMs: number) => void = () => undefined;
    let clock = 1_000;
    const authentication = createAuthentication({
      store,
      writes: {
        onFailedWrite: (listener) => {
          failed = listener;
        },
      },
      keys: randomSessionKeys(),
      cookie: { name: 'test', secure: true },
      now: () => clock,
    });
    const kept = authentication.holds(sessionOf(0, 1_000));
    asked[0]?.answer(user(0));
    expect(await kept).toBe(true);
    // A write fails whose outcome is not known; a lookup under way then keeps nothing either.
    const underWay = authentication.holds(sessionOf(0, 1_000));
    expect(asked).toHaveLength(1);
    clock = 1_000 + USER_CACHE_SECONDS;
    const missed = authentication.holds(sessionOf(0, clock));
    expect(asked).toHaveLength(2);
    failed(120_000);
    asked[1]?.answer(user(0));
    expect(await missed).toBe(true);
    expect(await underWay).toBe(true);
    // Within the time limit, every request asks.
    clock += 119;
    const within = authentication.holds(sessionOf(0, clock));
    expect(asked).toHaveLength(3);
    asked[2]?.answer(user(0));
    expect(await within).toBe(true);
    const again = authentication.holds(sessionOf(0, clock));
    expect(asked).toHaveLength(4);
    asked[3]?.answer(user(0));
    await again;
    // The clock's seconds are rounded down, so the failure may have come almost a second after
    // the second it read: 120 s after it, nothing is kept yet.
    clock += 1;
    const last = authentication.holds(sessionOf(0, clock));
    expect(asked).toHaveLength(5);
    asked[4]?.answer(user(0));
    await last;
    // After it, a user is kept again.
    clock += 1;
    const after = authentication.holds(sessionOf(0, clock));
    expect(asked).toHaveLength(6);
    asked[5]?.answer(user(0));
    await after;
    expect(await authentication.holds(sessionOf(0, clock))).toBe(true);
    expect(asked).toHaveLength(6);
  });

  it('ends the sessions at once once a write that timed out is committed after all', async () => {
    // HealthyData answers the commit of a write armed here only after the client gave up on it,
    // and stores it then, as a fetch goes on in HealthyData once its signal ended it here.
    const commit = { armed: false, stored: Promise.resolve() };
    const healthyData = memoryHealthyData([], { clients: [APP_API_CLIENT] });
    const fetch: typeof globalThis.fetch = async (input, init) => {
      const request = input instanceof Request ? input : new Request(input, init);
      const quiet = new Request(request, { signal: null });
      let late = false;
      if (commit.armed && request.method === 'POST' && request.url.endsWith('/transaction')) {
        late = ((await quiet.clone().json()) as { dryRun?: boolean }).dryRun !== true;
      }
      const answer = late
        ? new Promise((resolve) => setTimeout(resolve, 400)).then(() =>
            healthyData.fetch(quiet, init),
          )
        : healthyData.fetch(quiet, init);
      if (late) {
        commit.armed = false;
        commit.stored = answer.then(() => undefined);
      }
      return new Promise<Response>((resolve, reject) => {
        const { signal } = request;
        if (signal.aborted) {
          reject(signal.reason as Error);
          return;
        }
        signal.addEventListener(
          'abort',
          () => {
            reject(signal.reason as Error);
          },
          { once: true },
        );
        answer.then(resolve, reject);
      });
    };
    const client = createHealthyDataClient({
      baseUrl: new URL('http://healthydata.test'),
      timeoutMs: 150,
      fetch,
      clientCertificate: memoryCertificate(APP_API_CLIENT.id),
      onBehalfOf: SYSTEM,
    });
    const data = createAccessData({
      client,
      store: createModelStore(client, {
        writeTimeoutMs: 150,
        maxBodyBytes: 64 * 1024 * 1024,
        tripleBudget: 200_000,
      }),
      baseIri: BASE_IRI,
      newId: () => USER_ID,
    });
    const authentication = createAuthentication({
      store: data.access,
      writes: data,
      keys: randomSessionKeys(),
      cookie: { name: 'test', secure: true },
      now: () => 1_000,
    });
    await data.access.ensureRegistry(SYSTEM);
    const created = await data.access.createUser(
      { email: 'ann@example.org', displayName: 'Ann', level: 'user', mustChangePassword: false },
      SYSTEM,
    );
    const session = sessionOf(created.credentialVersion, 1_000);
    expect(await authentication.holds(session)).toBe(true);
    // "Sign out everywhere" times out, and HealthyData commits it afterwards.
    commit.armed = true;
    await expect(data.access.endSessions(created.id, SYSTEM)).rejects.toThrow();
    expect(await authentication.holds(session)).toBe(true);
    await commit.stored;
    expect(await authentication.holds(session)).toBe(false);
  });

  const UNKNOWN_ID = '9b2d6f1e-3c4a-4e5b-8f6a-1d2c3b4a5f60';
  const ANN = {
    email: 'ann@example.org',
    displayName: 'Ann',
    level: 'user',
    mustChangePassword: false,
  } as const;
  const failedWrites: readonly (readonly [string, (data: AccessData) => Promise<unknown>])[] = [
    ['createUser', (data) => data.access.createUser(ANN, SYSTEM)],
    ['markEmailVerified', (data) => data.access.markEmailVerified(UNKNOWN_ID, SYSTEM)],
    [
      'setPassword',
      (data) => data.access.setPassword(UNKNOWN_ID, 'scrypt$1$8$1$c2FsdA$aA', false, SYSTEM),
    ],
    ['endSessions', (data) => data.access.endSessions(UNKNOWN_ID, SYSTEM)],
    ['setEnabled', (data) => data.access.setEnabled(UNKNOWN_ID, false, SYSTEM)],
    ['updateUser', (data) => data.access.updateUser(UNKNOWN_ID, { displayName: 'Tom' }, SYSTEM)],
    ['deleteUser', (data) => data.access.deleteUser(UNKNOWN_ID, SYSTEM)],
    ['unlinkIdentity', (data) => data.access.unlinkIdentity(UNKNOWN_ID, 0, SYSTEM)],
    [
      'linkIdentity',
      (data) =>
        data.access.linkIdentity(
          UNKNOWN_ID,
          { issuer: 'https://login.example.org', subject: 'tom' },
          SYSTEM,
        ),
    ],
  ];

  it.each(failedWrites)('reads the user again after %s failed', async (_name, write) => {
    // Each fails at once, with an outcome that is known; all of them write through the queue of
    // the access data, whose failures keep no user.
    const healthyData = memoryHealthyData([], { clients: [APP_API_CLIENT] });
    const client = createHealthyDataClient({
      baseUrl: new URL('http://healthydata.test'),
      timeoutMs: 1_000,
      fetch: healthyData.fetch,
      clientCertificate: memoryCertificate(APP_API_CLIENT.id),
      onBehalfOf: SYSTEM,
    });
    const data = createAccessData({
      client,
      store: createModelStore(client, {
        writeTimeoutMs: 1_000,
        maxBodyBytes: 64 * 1024 * 1024,
        tripleBudget: 200_000,
      }),
      baseIri: BASE_IRI,
      newId: () => USER_ID,
    });
    const authentication = createAuthentication({
      store: data.access,
      writes: data,
      keys: randomSessionKeys(),
      cookie: { name: 'test', secure: true },
      now: () => 1_000,
    });
    await data.access.ensureRegistry(SYSTEM);
    const created = await data.access.createUser(ANN, SYSTEM);
    const session = sessionOf(created.credentialVersion, 1_000);
    expect(await authentication.holds(session)).toBe(true);
    const reads = vi.spyOn(data.access, 'userById');
    expect(await authentication.holds(session)).toBe(true);
    expect(reads).not.toHaveBeenCalled();
    await expect(write(data)).rejects.toThrow();
    expect(await authentication.holds(session)).toBe(true);
    expect(reads).toHaveBeenCalledTimes(1);
  });
});

describe('the confirmation of a request once its body has come (#298)', () => {
  /** A request with a bearer token to a route that needs a session, with a body or without. */
  function requestOf(token: string, body: boolean): FastifyRequest {
    return {
      method: 'POST',
      url: '/api/models/m1/operations',
      headers: {
        authorization: `Bearer ${token}`,
        ...(body ? { 'content-type': 'application/json', 'content-length': '2' } : {}),
      },
      routeOptions: { schema: { 'x-access': { signedIn: true } } },
      protocol: 'https',
      host: 'webarchi.example.org',
      session: undefined,
    } as unknown as FastifyRequest;
  }

  /** A reply that notes what was sent. */
  function recordingReply(): { reply: FastifyReply; sent: { status?: number; body?: unknown } } {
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
    return { reply: reply as unknown as FastifyReply, sent };
  }

  it('reads the user again when it was forgotten while the lookup at the headers was under way', async () => {
    const { asked, store } = controlledStore();
    const keys = randomSessionKeys();
    const authentication = createAuthentication({
      store,
      writes: NO_FAILED_WRITES,
      keys,
      cookie: { name: 'test', secure: true },
      now: () => 1_000,
    });
    const request = requestOf(
      issueToken(keys, { userId: USER_ID, credentialVersion: 0 }, 1_000).token,
      true,
    );
    const { reply, sent } = recordingReply();
    // The lookup at the headers begins; this instance disables the user meanwhile, and its write
    // forgets the user; the lookup then answers the user as it read it before the write.
    const atHeaders = authentication.authenticate(request, reply);
    expect(asked).toHaveLength(1);
    authentication.forget(USER_ID);
    asked[0]?.answer(user(0));
    await atHeaders;
    expect(request.session?.user.id).toBe(USER_ID);
    // Once the body has come, the user is read again, and the request is refused.
    const confirmed = authentication.confirm(request, reply);
    expect(asked).toHaveLength(2);
    asked[1]?.answer({ ...user(1), enabled: false });
    await confirmed;
    expect(request.session).toBeUndefined();
    expect(sent).toMatchObject({ status: 401, body: { message: 'The session has ended' } });
  });

  it('reads the user of a request with a body once its body has come, within the time limit of a write that failed', async () => {
    const { asked, store } = controlledStore();
    const keys = randomSessionKeys();
    let failed: (holdMs: number) => void = () => undefined;
    let clock = 1_000;
    const authentication = createAuthentication({
      store,
      writes: {
        onFailedWrite: (listener) => {
          failed = listener;
        },
      },
      keys,
      cookie: { name: 'test', secure: true },
      now: () => clock,
    });
    const { token } = issueToken(keys, { userId: USER_ID, credentialVersion: 0 }, 1_000);
    failed(120_000);
    clock += 1;
    // A request with a body has only its token checked at the headers: no user is read, and no
    // session is set.
    const withBody = requestOf(token, true);
    const { reply, sent } = recordingReply();
    await authentication.authenticate(withBody, reply);
    expect(asked).toHaveLength(0);
    expect(withBody.session).toBeUndefined();
    expect(sent).toEqual({});
    // Its user is read once the body has come, once.
    const confirmed = authentication.confirm(withBody, reply);
    expect(asked).toHaveLength(1);
    asked[0]?.answer(user(0));
    await confirmed;
    expect(withBody.session?.user.id).toBe(USER_ID);
    expect(sent).toEqual({});
    // A request without a body reads its user at the headers, and once.
    const withoutBody = requestOf(token, false);
    const atHeaders = authentication.authenticate(withoutBody, reply);
    expect(asked).toHaveLength(2);
    asked[1]?.answer(user(0));
    await atHeaders;
    await authentication.confirm(withoutBody, reply);
    expect(asked).toHaveLength(2);
    expect(withoutBody.session?.user.id).toBe(USER_ID);
    // A token that is not valid is still refused at the headers.
    const forged = requestOf(`${token}x`, true);
    await authentication.authenticate(forged, reply);
    expect(sent).toMatchObject({
      status: 401,
      body: { message: 'The session token is not valid' },
    });
    expect(asked).toHaveLength(2);
  });

  it('reads the user of a request with a body once its body has come when it shares a lookup asked for within the time limit of a write that failed', async () => {
    const { asked, store } = controlledStore();
    const keys = randomSessionKeys();
    let failed: (holdMs: number) => void = () => undefined;
    let clock = 1_000;
    const authentication = createAuthentication({
      store,
      writes: {
        onFailedWrite: (listener) => {
          failed = listener;
        },
      },
      keys,
      cookie: { name: 'test', secure: true },
      now: () => clock,
    });
    const { token } = issueToken(keys, { userId: USER_ID, credentialVersion: 0 }, 1_000);
    // The time limit ends at 1_006.
    failed(5_000);
    // In its last second, a request without a body begins a lookup of the user.
    clock = 1_005;
    const { reply, sent } = recordingReply();
    const withoutBody = requestOf(token, false);
    const first = authentication.authenticate(withoutBody, reply);
    expect(asked).toHaveLength(1);
    // The limit has passed when the headers of a request with a body come; it shares that lookup,
    // which read the user before a write that failed was committed after all.
    clock = 1_006;
    const withBody = requestOf(token, true);
    const second = authentication.authenticate(withBody, reply);
    expect(asked).toHaveLength(1);
    asked[0]?.answer(user(0));
    await Promise.all([first, second]);
    expect(withoutBody.session?.user.id).toBe(USER_ID);
    // The request with a body does not keep the user that lookup read while its body arrives.
    expect(withBody.session).toBeUndefined();
    expect(sent).toEqual({});
    // Once the body has come, its user is read again, and the request is refused.
    clock = 1_026;
    const confirmed = authentication.confirm(withBody, reply);
    expect(asked).toHaveLength(2);
    asked[1]?.answer({ ...user(0), enabled: false });
    await confirmed;
    expect(withBody.session).toBeUndefined();
    expect(sent).toMatchObject({ status: 401, body: { message: 'The session has ended' } });
  });

  it('reads the user again once its entry in the cache has expired, whenever the headers came', async () => {
    const { asked, store } = controlledStore();
    const keys = randomSessionKeys();
    let clock = 1_000;
    const authentication = createAuthentication({
      store,
      writes: NO_FAILED_WRITES,
      keys,
      cookie: { name: 'test', secure: true },
      now: () => clock,
    });
    const { token } = issueToken(keys, { userId: USER_ID, credentialVersion: 0 }, 1_000);
    // The user is put in the cache at 1_000, kept until 1_030.
    const kept = authentication.holds(sessionOf(0, 1_000));
    asked[0]?.answer(user(0));
    expect(await kept).toBe(true);
    // The headers of a request with a body come at 1_020 and take the user from the cache.
    clock = 1_020;
    const request = requestOf(token, true);
    const { reply, sent } = recordingReply();
    await authentication.authenticate(request, reply);
    expect(asked).toHaveLength(1);
    expect(request.session?.user.id).toBe(USER_ID);
    // Its body comes at 1_035, after the entry expired though within 30 s of the headers: the user
    // is read again.
    clock = 1_035;
    const confirmed = authentication.confirm(request, reply);
    expect(asked).toHaveLength(2);
    asked[1]?.answer({ ...user(0), enabled: false });
    await confirmed;
    expect(request.session).toBeUndefined();
    expect(sent).toMatchObject({ status: 401, body: { message: 'The session has ended' } });
  });
});

// The authentication's cache of users (performance plan F2, #246): requests for the same user that
// arrive together share one lookup; a user is kept for USER_CACHE_SECONDS from when it was asked
// for; and a lookup under way when the instance's own write forgets the user keeps nothing, so the
// user of before the write does not come back.

import { describe, expect, it } from 'vitest';

import {
  createAuthentication,
  USER_CACHE_SECONDS,
  type Session,
} from '../src/access/authentication.ts';
import { randomSessionKeys } from '../src/access/session-token.ts';
import type { Credential, User } from '../src/access/store.ts';

const USER_ID = '0f8fad5b-d9cb-469f-a165-708677289501';

const user = (credentialVersion: number): User => ({
  id: USER_ID,
  iri: `https://synarch.nl/id/user/${USER_ID}`,
  displayName: 'Ann',
  email: 'ann@example.org',
  level: 'user',
  enabled: true,
  credentialVersion,
  createdAt: '2026-11-27T12:00:00.000Z',
  createdBy: 'https://synarch.nl/id/actor/system',
});

/** A store whose answers the test gives, one by one, and which counts its lookups. */
function controlledStore() {
  const asked: { answer(found: User | undefined): void }[] = [];
  const store = {
    userById: () =>
      new Promise<User | undefined>((resolve) => {
        asked.push({ answer: resolve });
      }),
    credentialOf: () => Promise.resolve<Credential | undefined>(undefined),
  };
  return { asked, store };
}

function sessionOf(credentialVersion: number, now: number): Session {
  return {
    user: user(credentialVersion),
    mustChangePassword: false,
    hasPassword: false,
    carrier: 'bearer',
    claims: {
      userId: USER_ID,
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
});

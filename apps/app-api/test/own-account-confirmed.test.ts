// The current password confirms a change of a way to sign in to one's own account (ADR-0017): an
// admin's own address (PATCH /api/users/{id}) and an identity linked to it (POST
// /api/users/{id}/identities), over HealthyData in memory. The password is asked however the session
// began, and an account without one is told so; another user's account, the own display name, and the
// unlink of an own identity need none. A wrong password counts at these routes as at the change of
// the own password, in the same counts: per pair of address and client, and per user, where the
// fifth ends every session. session-limits.test.ts has the counts themselves.
//
// What goes with it: a first password is set in a session begun with a code only; a new address ends
// the sessions of its user, but the own one that made the change, which keeps its login time and its
// cookie; and nothing is written for a session or a code that ended while its request ran.

import type { Level } from '@webarchi/core';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from 'vitest';

import { AccessError } from '../src/access/access-error.ts';
import { SESSION_HEADER } from '../src/access/authentication.ts';
import { hashPassword } from '../src/access/password.ts';
import { FAILURE_LIMITS, SESSIONS_END_LIMIT } from '../src/access/rate-limit.ts';
import { SESSION_ABSOLUTE_SECONDS, issueToken, reissueToken } from '../src/access/session-token.ts';
import type { AccessStore, User } from '../src/access/store.ts';
import { codeFor, latestCode } from './mail-codes.ts';
import { SYSTEM_ACTOR, operationsApp, type OperationsApp } from './operations-app.ts';

const PASSWORD = 'the right password of the test';
const WRONG = 'not the password at all';
const ISSUER = 'https://login.example/tenant/v2.0';
const FAILURES = SESSIONS_END_LIMIT.times;
const PAIR_PAUSE = FAILURE_LIMITS.pairPerMinute.seconds;
const CLIENT = '192.0.2.1';
let clock = 1_800_000_000;
let built: OperationsApp | undefined;
let hash: string;
/** The log's lines, for what a change writes there. */
let lines = '';

function appOf(): OperationsApp {
  if (built === undefined) {
    throw new Error('the app was not built');
  }
  return built;
}

const addr = (name: string) => `${name}@example.org`;
const storeOf = () => appOf().access.store;

/** An admin of one test alone, with a verified address and the test's password unless asked otherwise. */
async function adminOf(name: string, password = true, level: Level = 'admin'): Promise<User> {
  return storeOf().createUser(
    {
      email: addr(name),
      displayName: name,
      level,
      emailVerified: true,
      ...(password ? { passwordHash: hash } : {}),
      mustChangePassword: false,
    },
    SYSTEM_ACTOR,
  );
}

type Began = 'password' | 'code' | 'provider';

/** A token of the user as the sign-in of each kind issues it. */
function tokenOf(user: User, began: Began = 'password'): string {
  return issueToken(
    appOf().access.keys,
    {
      userId: user.id,
      credentialVersion: user.credentialVersion,
      byCode: began === 'code',
      byProvider: began === 'provider',
    },
    clock,
  ).token;
}

/** What carries a session: a token as a bearer client sends it, or the pair of the web's cookie. */
type Carried = string | { readonly cookie: string };

/** The headers of a request of a session; with the cookie as the web sends it, from its own origin. */
const headersOf = (session: Carried): Record<string, string> =>
  typeof session === 'string'
    ? { authorization: `Bearer ${session}` }
    : { cookie: session.cookie, host: 'web.example', 'sec-fetch-site': 'same-origin' };

const call = (
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  url: string,
  session: Carried,
  payload?: Record<string, unknown>,
  client = CLIENT,
) =>
  appOf().app.inject({
    method,
    url,
    remoteAddress: client,
    headers: headersOf(session),
    ...(payload === undefined ? {} : { payload }),
  });

type Answer = Awaited<ReturnType<typeof call>>;

/** The cookies that an answer sets. */
function cookiesOf(answer: Answer): string[] {
  const header = answer.headers['set-cookie'];
  return header === undefined ? [] : typeof header === 'string' ? [header] : [...header];
}

/** The session that goes on after a change: the new token of the answer, or the session as it was. */
function next(answer: Answer, session: Carried): Carried {
  if (typeof session === 'string') {
    return String(answer.headers[SESSION_HEADER] ?? session);
  }
  const [cookie] = cookiesOf(answer);
  return cookie === undefined ? session : { cookie: cookie.split(';')[0] ?? '' };
}

const login = (email: string, password: string, bearer = true) =>
  appOf().app.inject({
    method: 'POST',
    url: '/api/session',
    remoteAddress: CLIENT,
    payload: { email, password, ...(bearer ? { bearer } : {}) },
  });

const requestCode = (email: string) =>
  appOf().app.inject({ method: 'POST', url: '/api/session/code', payload: { email } });
const enterCode = (email: string, code: string | undefined) =>
  appOf().app.inject({
    method: 'POST',
    url: '/api/session/code/verify',
    payload: { email, code, bearer: true },
  });

const sessionOf = (session: Carried) => call('GET', '/api/session', session);

/** What a request gives as the current password: none, or this one. */
const given = (password: string | undefined) =>
  password === undefined ? {} : { currentPassword: password };

const moveTo = (user: User, token: Carried, email: string, password?: string, client?: string) =>
  call('PATCH', `/api/users/${user.id}`, token, { email, ...given(password) }, client);

const link = (user: User, token: Carried, subject: string, password?: string, client?: string) =>
  call(
    'POST',
    `/api/users/${user.id}/identities`,
    token,
    { issuer: ISSUER, subject, ...given(password) },
    client,
  );

const NEXT_PASSWORD = 'the next password of mine';
const setPassword = (token: Carried, password?: string, client?: string) =>
  call(
    'POST',
    '/api/session/password',
    token,
    { newPassword: NEXT_PASSWORD, ...given(password) },
    client,
  );

/**
 * The two changes that give another way in, each to something new per call, with the store's write
 * that makes it.
 */
let made = 0;
const CHANGES = {
  'a new address': {
    done: 200,
    write: 'updateUser',
    make: (user: User, token: Carried, password?: string, client?: string) =>
      moveTo(user, token, addr(`moved-${String(++made)}`), password, client),
  },
  'a linked identity': {
    done: 201,
    write: 'linkIdentity',
    make: (user: User, token: Carried, password?: string, client?: string) =>
      link(user, token, `sub-${String(++made)}`, password, client),
  },
} as const;
const changes = Object.entries(CHANGES);

/** The user as an address and identities to sign in with, for "nothing changed". */
async function waysIn(user: User) {
  const stored = await storeOf().userById(user.id);
  return {
    email: stored?.email,
    verified: stored?.emailVerifiedAt !== undefined,
    subjects: (await storeOf().identitiesOf(user.id)).map((each) => each.subject),
  };
}

/**
 * Holds the next call of a write of the store until `open`, and answers when a request has come to
 * it: what happens to the user meanwhile was not there when the request was authenticated.
 */
function holdWrite(
  name: 'createUser' | 'updateUser' | 'linkIdentity' | 'setPassword' | 'markEmailVerified',
) {
  const store: AccessStore = storeOf();
  const write = store[name].bind(store) as (...args: unknown[]) => Promise<unknown>;
  let entered = (): void => undefined;
  const reached = new Promise<void>((resolve) => {
    entered = resolve;
  });
  let open = (): void => undefined;
  const held = new Promise<void>((resolve) => {
    open = resolve;
  });
  const spy = vi.spyOn(store, name) as MockInstance<(...args: unknown[]) => Promise<unknown>>;
  spy.mockImplementationOnce(async (...args) => {
    entered();
    await held;
    return write(...args);
  });
  return {
    reached,
    open,
    restore: () => {
      open();
      spy.mockRestore();
    },
  };
}

/**
 * The answer of a session that a raised credential version ended: 401 Unauthenticated, the challenge,
 * no token, and the browser's cookie left, which may be the one of the session that goes on.
 */
function expectEnded(answer: Answer): void {
  expect(answer.statusCode).toBe(401);
  expect(answer.json()).toMatchObject({
    code: 'Unauthenticated',
    message: 'The session has ended',
  });
  expect(answer.headers['www-authenticate']).toBe('Bearer');
  expect(answer.headers[SESSION_HEADER]).toBeUndefined();
  expect(cookiesOf(answer)).toEqual([]);
}

beforeAll(async () => {
  built = await operationsApp([], {
    access: { nowSeconds: () => clock, provider: { name: 'Mock', issuer: ISSUER } },
    now: () => new Date(clock * 1000),
    log: {
      level: 'info',
      stream: {
        write: (line: string) => {
          lines += line;
        },
      },
    },
  });
  await storeOf().ensureRegistry(SYSTEM_ACTOR);
  hash = await hashPassword(PASSWORD);
}, 60_000);

afterAll(async () => {
  await built?.app.close();
});

// Every test starts after the windows of the limits of the one before.
beforeEach(() => {
  clock += 16 * 60;
  lines = '';
});

describe("a change of a way to sign in to an admin's own account", () => {
  for (const [name, { make, done, write }] of changes) {
    for (const began of ['password', 'code', 'provider'] as const) {
      it(`${name} is confirmed with the current password in a session begun with ${began}`, async () => {
        const user = await adminOf(`confirms-${name.replaceAll(' ', '-')}-${began}`);
        const token = tokenOf(user, began);
        const before = await waysIn(user);
        for (const password of [undefined, WRONG]) {
          const refused = await make(user, token, password);
          expect(refused.statusCode, String(password)).toBe(401);
          expect(refused.json()).toMatchObject({
            code: 'InvalidCredentials',
            message: 'The current password is wrong',
          });
        }
        expect(await waysIn(user)).toEqual(before);
        expect((await sessionOf(token)).statusCode).toBe(200);

        expect((await make(user, token, PASSWORD)).statusCode).toBe(done);
        expect(await waysIn(user)).not.toEqual(before);
        // The password is in no line of the log, as a value or as a changed field.
        expect(lines).toMatch(/user changed|identity was linked/u);
        expect(lines).not.toMatch(/currentPassword|the right password|not the password/u);
      }, 60_000);
    }

    it(`${name} is confirmed with the current password in a session that the cookie carries, as the web's`, async () => {
      const user = await adminOf(`cookie-${name.replaceAll(' ', '-')}`);
      const signedIn = await login(user.email ?? '', PASSWORD, false);
      const cookie = next(signedIn, { cookie: '' });
      expect(cookie).toMatchObject({ cookie: expect.stringMatching(/=v1\./u) as string });
      const before = await waysIn(user);
      for (const password of [undefined, WRONG]) {
        const refused = await make(user, cookie, password);
        expect(refused.json(), String(password)).toMatchObject({
          statusCode: 401,
          code: 'InvalidCredentials',
        });
        expect(cookiesOf(refused)).toEqual([]);
      }
      expect(await waysIn(user)).toEqual(before);
      const changed = await make(user, cookie, PASSWORD);
      expect(changed.statusCode).toBe(done);
      expect(await waysIn(user)).not.toEqual(before);
      expect((await sessionOf(next(changed, cookie))).statusCode).toBe(200);
    }, 60_000);

    it(`${name} is refused to an account without a password, with a reason of its own, whatever is given`, async () => {
      const user = await adminOf(`bare-${name.replaceAll(' ', '-')}`, false);
      const before = await waysIn(user);
      for (const began of ['code', 'provider'] as const) {
        for (const password of [undefined, PASSWORD]) {
          const refused = await make(user, tokenOf(user, began), password);
          expect(refused.statusCode).toBe(403);
          expect(refused.json()).toMatchObject({ code: 'PasswordNotSet' });
        }
      }
      expect(await waysIn(user)).toEqual(before);
      // A session begun with a code sets a first password, which then confirms the change.
      const set = await setPassword(tokenOf(user, 'code'));
      expect(set.statusCode).toBe(200);
      const { token } = set.json<{ token: string }>();
      expect((await make(user, token, NEXT_PASSWORD)).statusCode).toBe(done);
    }, 60_000);

    it(`${name} is made to another user's account without a password, and one given is ignored and counts nowhere`, async () => {
      const user = await adminOf(`other-${name.replaceAll(' ', '-')}`);
      const admin = await adminOf(`by-${name.replaceAll(' ', '-')}`);
      const token = tokenOf(admin);
      expect((await make(user, token)).statusCode).toBe(done);
      for (let attempt = 0; attempt <= FAILURES; attempt++) {
        expect((await make(user, token, WRONG)).statusCode).toBe(done);
      }
      // Neither the pair of the admin nor the admin's own count has a failure.
      expect((await sessionOf(token)).statusCode).toBe(200);
      expect((await login(addr(`by-${name.replaceAll(' ', '-')}`), PASSWORD)).statusCode).toBe(200);
    }, 60_000);

    it(`${name} that fails with the right password leaves no attempt under way and no failure`, async () => {
      const user = await adminOf(`fails-${name.replaceAll(' ', '-')}`);
      const token = tokenOf(user);
      for (let attempt = 0; attempt < FAILURES - 1; attempt++) {
        expect((await make(user, token, WRONG)).json()).toMatchObject({
          code: 'InvalidCredentials',
        });
      }
      const failure = new AccessError('StorageUnavailable', 'Trilibre is not reachable');
      const writes = [
        vi.spyOn(storeOf(), 'updateUser').mockRejectedValue(failure),
        vi.spyOn(storeOf(), 'linkIdentity').mockRejectedValue(failure),
      ];
      try {
        for (let attempt = 0; attempt <= FAILURES; attempt++) {
          const failed = await make(user, token, PASSWORD);
          expect(failed.statusCode).toBe(503);
          expect(failed.json()).toMatchObject({ code: 'StorageUnavailable' });
        }
      } finally {
        for (const write of writes) {
          write.mockRestore();
        }
      }
      // A typo after it is one wrong password, not a fifth.
      expect((await make(user, token, WRONG)).json()).toMatchObject({ code: 'InvalidCredentials' });
      const changed = await make(user, token, PASSWORD);
      expect(changed.statusCode).toBe(done);
      expect((await sessionOf(next(changed, token))).statusCode).toBe(200);
    }, 60_000);

    it(`${name} keeps the right password under way until it is written, and a typo after it is the first`, async () => {
      const user = await adminOf(`writing-${name.replaceAll(' ', '-')}`);
      const token = tokenOf(user);
      for (let attempt = 0; attempt < FAILURES - 1; attempt++) {
        expect((await setPassword(token, WRONG)).json()).toMatchObject({
          code: 'InvalidCredentials',
        });
      }
      const writing = holdWrite(write);
      let goesOn: Carried;
      try {
        const changing = make(user, token, PASSWORD);
        await writing.reached;
        const meanwhile = await setPassword(token, WRONG, '198.51.100.1');
        expect(meanwhile.json()).toMatchObject({ code: 'TooManyAttempts' });
        writing.open();
        const changed = await changing;
        expect(changed.statusCode).toBe(done);
        goesOn = next(changed, token);
      } finally {
        writing.restore();
      }
      expect((await setPassword(goesOn, WRONG)).json()).toMatchObject({
        code: 'InvalidCredentials',
      });
      expect((await sessionOf(goesOn)).statusCode).toBe(200);
    }, 60_000);

    it(`${name} is not written for a session that a change of the password ended meanwhile`, async () => {
      const user = await adminOf(`late-${name.replaceAll(' ', '-')}`);
      const before = await waysIn(user);
      const writing = holdWrite(write);
      try {
        const changing = make(user, tokenOf(user), PASSWORD);
        await writing.reached;
        const password = await setPassword(tokenOf(user), PASSWORD, '198.51.100.1');
        expect(password.statusCode).toBe(200);
        writing.open();
        expectEnded(await changing);
        expect((await sessionOf(password.json<{ token: string }>().token)).statusCode).toBe(200);
      } finally {
        writing.restore();
      }
      expect(await waysIn(user)).toEqual(before);
      expect(lines).toContain('the session ended during its request');
    }, 60_000);

    it(`${name} is refused with 429 before the password is verified while the client's failures at the sign-in refuse the pair`, async () => {
      const email = addr(`waits-${name.replaceAll(' ', '-')}`);
      const user = await adminOf(`waits-${name.replaceAll(' ', '-')}`);
      const token = tokenOf(user);
      const before = await waysIn(user);
      for (let attempt = 0; attempt < FAILURE_LIMITS.pairPerMinute.times; attempt++) {
        expect((await login(email, WRONG)).statusCode).toBe(401);
      }
      const refused = await make(user, token, PASSWORD);
      expect(refused.statusCode).toBe(429);
      expect(refused.headers['retry-after']).toBe(String(PAIR_PAUSE));
      expect(refused.json()).toMatchObject({ code: 'TooManyAttempts' });
      expect(await waysIn(user)).toEqual(before);
      clock += PAIR_PAUSE + 1;
      expect((await make(user, token, PASSWORD)).statusCode).toBe(done);
    }, 60_000);

    it(`${name} without the password is no guess: however often it is asked, nothing is counted`, async () => {
      const email = addr(`asks-${name.replaceAll(' ', '-')}`);
      const user = await adminOf(`asks-${name.replaceAll(' ', '-')}`);
      const token = tokenOf(user);
      for (let attempt = 0; attempt <= FAILURES; attempt++) {
        expect((await make(user, token)).json()).toMatchObject({ code: 'InvalidCredentials' });
      }
      // The first guess is one wrong password, not the last of six.
      expect((await make(user, token, WRONG)).json()).toMatchObject({ code: 'InvalidCredentials' });
      expect((await sessionOf(token)).statusCode).toBe(200);
      expect((await login(email, PASSWORD)).statusCode).toBe(200);
    }, 60_000);

    it(`${name}: a wrong password counts as a failed sign-in at the address from the client`, async () => {
      const email = addr(`counts-${name.replaceAll(' ', '-')}`);
      const user = await adminOf(`counts-${name.replaceAll(' ', '-')}`);
      const token = tokenOf(user);
      for (let attempt = 0; attempt < FAILURE_LIMITS.pairPerMinute.times - 1; attempt++) {
        expect((await login(email, WRONG)).statusCode).toBe(401);
      }
      expect((await make(user, token, WRONG)).statusCode).toBe(401);
      expect((await login(email, PASSWORD)).statusCode).toBe(429);
    }, 60_000);
  }

  const ROUTES = [
    [
      'the password',
      (_user: User, token: string, password: string, client?: string) =>
        setPassword(token, password, client),
    ],
    ...changes.map(([name, { make }]) => [name, make] as const),
  ] as const;

  for (const [last, [name, fifth]] of ROUTES.entries()) {
    it(`counts the wrong passwords of the three routes together: the fifth, at ${name}, ends every session`, async () => {
      const user = await adminOf(`shared-${String(last)}`);
      const token = tokenOf(user);
      const elsewhere = tokenOf(user, 'code');
      for (let attempt = 0; attempt < FAILURES - 1; attempt++) {
        const route = ROUTES[(last + 1 + attempt) % ROUTES.length]?.[1];
        const wrong = await route?.(user, token, WRONG, `198.51.100.${String(attempt)}`);
        expect(wrong?.json()).toMatchObject({ code: 'InvalidCredentials' });
      }
      expect((await sessionOf(elsewhere)).statusCode).toBe(200);
      const ended = await fifth(user, token, WRONG);
      expect(ended.statusCode).toBe(401);
      expect(ended.json()).toMatchObject({ code: 'Unauthenticated' });
      expect(ended.headers['www-authenticate']).toBe('Bearer');
      expect(String(ended.headers['set-cookie'])).toMatch(/Max-Age=0/u);
      for (const each of [token, elsewhere]) {
        expect((await sessionOf(each)).statusCode).toBe(401);
      }
      expect(await storeOf().userById(user.id)).toMatchObject({
        credentialVersion: user.credentialVersion + 1,
      });
    }, 60_000);
  }

  it('verifies no more than five guesses that are under way at once at the three routes', async () => {
    const user = await adminOf('parallel');
    const token = tokenOf(user);
    const answers = await Promise.all(
      [...ROUTES, ...ROUTES].map(([, route], number) =>
        route(user, token, WRONG, `198.51.100.${String(number)}`),
      ),
    );
    const codes = answers.map((answer) => answer.json<{ code: string }>().code);
    expect(codes.filter((code) => code === 'InvalidCredentials')).toHaveLength(FAILURES - 1);
    expect(codes.filter((code) => code === 'Unauthenticated')).toHaveLength(1);
    expect(codes.filter((code) => code === 'TooManyAttempts')).toHaveLength(1);
  }, 60_000);

  it('changes the display name without the password, and with a new address nothing without it', async () => {
    const user = await adminOf('named');
    const token = tokenOf(user);
    const credentialOf = vi.spyOn(storeOf(), 'credentialOf');
    try {
      // The address as it is, in any case, moves nothing, and neither does the level that one has.
      for (const payload of [
        { displayName: 'Named' },
        { displayName: 'Named again', email: addr('named').toUpperCase(), level: 'admin' },
        { displayName: 'Named with a password', currentPassword: WRONG },
      ]) {
        const changed = await call('PATCH', `/api/users/${user.id}`, token, payload);
        expect(changed.statusCode, JSON.stringify(payload)).toBe(200);
        expect(changed.json()).toMatchObject({
          displayName: payload.displayName,
          email: addr('named'),
          emailVerified: true,
        });
        expect(changed.body).not.toContain('currentPassword');
      }
    } finally {
      credentialOf.mockRestore();
    }
    for (const password of [undefined, WRONG]) {
      const refused = await call('PATCH', `/api/users/${user.id}`, token, {
        displayName: 'Not this one',
        email: addr('named-elsewhere'),
        ...given(password),
      });
      expect(refused.statusCode).toBe(401);
    }
    expect(await storeOf().userById(user.id)).toMatchObject({
      displayName: 'Named with a password',
      email: addr('named'),
    });
  }, 60_000);

  it('leaves an address that is the own one already out of the write, so that it brings none back', async () => {
    const user = await adminOf('raced');
    const token = tokenOf(user);
    // The authentication has the user from here on, so that the route's own read is the only one.
    expect((await sessionOf(token)).statusCode).toBe(200);
    const store = storeOf();
    const userById = store.userById.bind(store);
    const reads = vi.spyOn(store, 'userById').mockImplementation(async (id) => {
      const read = await userById(id);
      // Another admin changes the address right after the route has read it.
      await store.updateUser(id, { email: addr('raced-by-another') }, SYSTEM_ACTOR);
      return read;
    });
    try {
      const renamed = await call('PATCH', `/api/users/${user.id}`, token, {
        displayName: 'Raced',
        email: addr('raced'),
      });
      expect(renamed.statusCode).toBe(200);
      expect(renamed.json()).toMatchObject({
        displayName: 'Raced',
        email: addr('raced-by-another'),
      });
      expect(reads).toHaveBeenCalledTimes(1);
    } finally {
      reads.mockRestore();
    }
  }, 60_000);

  for (const ending of ['a new own address', 'another change of the credentials'] as const) {
    it(`keeps the failures of the sessions that ${ending} ended: their guesses under way are not verified beyond the five`, async () => {
      const user = await adminOf(ending.replaceAll(' ', '-'));
      const guessing = tokenOf(user, 'code');
      for (let attempt = 0; attempt < FAILURES - 1; attempt++) {
        expect((await setPassword(tokenOf(user), WRONG)).json()).toMatchObject({
          code: 'InvalidCredentials',
        });
      }
      const store = storeOf();
      const credentialOf = store.credentialOf.bind(store);
      const writing = holdWrite('updateUser');
      let reads: MockInstance | undefined;
      try {
        const changing = moveTo(user, tokenOf(user), addr(`${user.displayName}-moved`), PASSWORD);
        await writing.reached;
        if (ending !== 'a new own address') {
          // Written past the app-api, so that its sessions are not forgotten yet: the own address
          // is refused.
          await store.endSessions(user.id, SYSTEM_ACTOR);
        }
        // Guesses that were authenticated before the end, and read the credential after it.
        let reading = 0;
        reads = vi.spyOn(store, 'credentialOf').mockImplementation(async (of) => {
          reading += 1;
          await changing;
          return credentialOf(of);
        });
        const guesses = Array.from({ length: FAILURES }, (_, number) =>
          link(user, guessing, 'sub-guessed', WRONG, `198.51.100.${String(number)}`),
        );
        await expect.poll(() => reading, { timeout: 20_000 }).toBe(FAILURES);
        writing.open();
        expect((await changing).statusCode).toBe(ending === 'a new own address' ? 200 : 401);
        const codes = (await Promise.all(guesses)).map(
          (answer) => answer.json<{ code: string }>().code,
        );
        // The four failures stay: one guess more is verified, the fifth.
        expect(codes.filter((code) => code === 'TooManyAttempts')).toHaveLength(FAILURES - 1);
        expect(codes.filter((code) => code === 'Unauthenticated')).toHaveLength(1);
      } finally {
        writing.restore();
        reads?.mockRestore();
      }
    }, 60_000);
  }

  it('asks for the password for a new address among the own values as they are', async () => {
    const user = await adminOf('whole');
    const token = tokenOf(user);
    const whole = { displayName: 'whole', level: 'admin', enabled: true };
    const move = (password?: string) =>
      call('PATCH', `/api/users/${user.id}`, token, {
        ...whole,
        email: addr('whole-moved'),
        ...given(password),
      });
    for (const password of [undefined, WRONG]) {
      expect((await move(password)).json()).toMatchObject({ code: 'InvalidCredentials' });
    }
    expect((await waysIn(user)).email).toBe(addr('whole'));
    const moved = await move(PASSWORD);
    expect(moved.json()).toMatchObject({ ...whole, email: addr('whole-moved') });
  }, 60_000);

  it('takes a new address that signs in once a code verifies it, and voids what was mailed to the old one', async () => {
    const user = await adminOf('moves');
    expect((await requestCode(addr('moves'))).statusCode).toBe(202);
    const mailed = await codeFor(appOf().access.mailer, addr('moves'));

    const moved = await moveTo(user, tokenOf(user), 'Moves@Example.net', PASSWORD);
    expect(moved.statusCode).toBe(200);
    expect(moved.json()).toMatchObject({ email: 'moves@example.net', emailVerified: false });
    // The code counts for the address it was mailed to, which no user has any more.
    for (const email of [addr('moves'), 'moves@example.net']) {
      const refused = await enterCode(email, mailed);
      expect(refused.statusCode, email).toBe(401);
      expect(refused.json()).toMatchObject({ code: 'InvalidCode' });
    }
    expect((await login(addr('moves'), PASSWORD)).statusCode).toBe(401);
    const unverified = await login('moves@example.net', PASSWORD);
    expect(unverified.statusCode).toBe(403);
    expect(unverified.json()).toMatchObject({ code: 'EmailNotVerified' });
    const verified = await enterCode(
      'moves@example.net',
      latestCode(appOf().access.mailer, 'moves@example.net'),
    );
    expect(verified.statusCode).toBe(200);
  }, 60_000);

  it('tells what stands in the way of the change by itself before it looks at the password, and what is taken after it', async () => {
    const holder = await adminOf('holder');
    await storeOf().linkIdentity(holder.id, { issuer: ISSUER, subject: 'sub-held' }, SYSTEM_ACTOR);
    const user = await adminOf('late');
    const token = tokenOf(user);
    const url = `/api/users/${user.id}`;
    for (const [method, path, payload, code] of [
      ['PATCH', url, { email: addr('x'), displayName: '\u200B' }, 'ValidationFailed'],
      ['PATCH', url, { email: addr('x'), level: 'user' }, 'OwnAccount'],
      [
        'POST',
        `${url}/identities`,
        { issuer: 'https://other.example', subject: 's' },
        'UnknownIssuer',
      ],
      ['POST', `${url}/identities`, { issuer: ISSUER, subject: ' ' }, 'ValidationFailed'],
    ] as const) {
      const refused = await call(method, path, token, { ...payload, currentPassword: WRONG });
      expect(refused.statusCode, JSON.stringify(payload)).toBe(400);
      expect(refused.json()).toMatchObject({ code });
    }
    // Whether an address or an identity is held is told to whoever has confirmed the change only.
    expect((await moveTo(user, token, addr('holder'), WRONG)).statusCode).toBe(401);
    expect((await moveTo(user, token, addr('holder'), PASSWORD)).json()).toMatchObject({
      code: 'EmailTaken',
    });
    expect((await link(user, token, 'sub-held', WRONG)).statusCode).toBe(401);
    expect((await link(user, token, 'sub-held', PASSWORD)).json()).toMatchObject({
      code: 'IdentityTaken',
    });
  }, 60_000);

  it('unlinks an own identity without the password, which ends the sessions', async () => {
    const user = await adminOf('unlinks');
    const token = tokenOf(user);
    const elsewhere = tokenOf(user, 'code');
    const linked = await link(user, token, 'sub-unlinks', PASSWORD);
    expect(linked.statusCode).toBe(201);
    // The link takes nothing away: every session stays, with the token that it has.
    expect(linked.headers[SESSION_HEADER]).toBeUndefined();
    for (const session of [token, elsewhere]) {
      expect((await sessionOf(session)).statusCode).toBe(200);
    }
    const unlinked = await call('DELETE', `/api/users/${user.id}/identities/0`, token);
    expect(unlinked.statusCode).toBe(204);
    expect((await waysIn(user)).subjects).toEqual([]);
    expect((await sessionOf(token)).statusCode).toBe(401);
  }, 60_000);

  for (const [name, method, path] of [
    ['the unlink of an own identity', 'DELETE', 'identities/0'],
    ['the end of the own sessions', 'POST', 'sessions/end'],
  ] as const) {
    it(`${name} clears the cookie, and the same for another user leaves it`, async () => {
      const admin = await adminOf(`clears-${method.toLowerCase()}`);
      const other = await adminOf(`cleared-${method.toLowerCase()}`);
      for (const user of [admin, other]) {
        await storeOf().linkIdentity(
          user.id,
          { issuer: ISSUER, subject: `sub-${user.displayName}` },
          SYSTEM_ACTOR,
        );
      }
      const cookie = next(await login(admin.email ?? '', PASSWORD, false), { cookie: '' });
      const others = await call(method, `/api/users/${other.id}/${path}`, cookie);
      expect(others.statusCode).toBe(204);
      expect(cookiesOf(others)).toEqual([]);
      expect((await sessionOf(cookie)).statusCode).toBe(200);
      // After a day of use too: no token of the ended session comes after the cleared cookie.
      clock += 24 * 3600 + 1;
      const own = await call(method, `/api/users/${admin.id}/${path}`, cookie);
      expect(own.statusCode).toBe(204);
      expect(cookiesOf(own)).toEqual([
        expect.stringMatching(/^webarchi_session_test=; .*Max-Age=0/u),
      ]);
      expectEnded(await sessionOf(cookie));
    }, 60_000);
  }
});

describe('the sessions of a user whose address changes', () => {
  /** The sessions of a user, one begun in each way. */
  const sessionsOf = (user: User) =>
    (['password', 'code', 'provider'] as const).map((began) => tokenOf(user, began));

  for (const [began, signedInWith] of [
    ['password', 'password'],
    ['code', 'password'],
    ['provider', 'provider'],
  ] as const) {
    it(`end with a new own address, but the one begun with ${began} that made it, which goes on with a new token`, async () => {
      const user = await adminOf(`goes-on-${began}`);
      const others = sessionsOf(user);
      const token = tokenOf(user, began);
      const moved = await moveTo(user, token, addr(`gone-on-${began}`), PASSWORD);
      expect(moved.statusCode).toBe(200);
      expect(cookiesOf(moved)).toEqual([]);
      for (const ended of [token, ...others]) {
        expectEnded(await sessionOf(ended));
      }
      // None of them sets a password either, the one begun with a code included.
      expectEnded(await setPassword(others[1] ?? ''));
      const goesOn = next(moved, token);
      expect(goesOn).not.toBe(token);
      const session = await sessionOf(goesOn);
      expect(session.statusCode).toBe(200);
      // The code proved the address of before: the session stands for the password from here on.
      expect(session.json()).toMatchObject({
        user: {
          email: addr(`gone-on-${began}`),
          emailVerified: false,
          signedInWith,
          currentPasswordRequired: true,
        },
      });
      expect((await setPassword(goesOn)).json()).toMatchObject({ code: 'InvalidCredentials' });
      expect(await storeOf().userById(user.id)).toMatchObject({
        credentialVersion: user.credentialVersion + 1,
      });
    }, 60_000);
  }

  it('go on by the cookie as well, with one cookie of the new credential version after a day of use', async () => {
    const user = await adminOf('cookied');
    const cookie = next(await login(addr('cookied'), PASSWORD, false), { cookie: '' });
    const bearer = tokenOf(user);
    clock += 24 * 3600 + 1;
    const moved = await moveTo(user, cookie, addr('cookied-moved'), PASSWORD);
    expect(moved.statusCode).toBe(200);
    expect(moved.headers[SESSION_HEADER]).toBeUndefined();
    expect(cookiesOf(moved)).toHaveLength(1);
    const goesOn = next(moved, cookie);
    expect((await sessionOf(goesOn)).json()).toMatchObject({
      user: { email: addr('cookied-moved') },
    });
    expectEnded(await sessionOf(cookie));
    expectEnded(await sessionOf(bearer));
    // A bearer client gets the new token in the header alone, and not the due one of the version
    // before.
    const again = await adminOf('beared');
    const due = tokenOf(again);
    clock += 24 * 3600 + 1;
    const beared = await moveTo(again, due, addr('beared-moved'), PASSWORD);
    expect(beared.statusCode).toBe(200);
    expect((await sessionOf(next(beared, due))).statusCode).toBe(200);
  }, 60_000);

  it('keep the login time where they go on, so that they end thirty days after the sign-in', async () => {
    const user = await adminOf('long');
    const signedIn = clock - 25 * 24 * 3600;
    const token = reissueToken(
      appOf().access.keys,
      { userId: user.id, credentialVersion: user.credentialVersion, authTime: signedIn },
      clock,
    ).token;
    const ends = new Date((signedIn + SESSION_ABSOLUTE_SECONDS) * 1000).toISOString();
    expect((await sessionOf(token)).json()).toMatchObject({ expiresAt: ends });
    const moved = await moveTo(user, token, addr('long-moved'), PASSWORD);
    const goesOn = next(moved, token);
    expect(goesOn).not.toBe(token);
    expect((await sessionOf(goesOn)).json()).toMatchObject({ expiresAt: ends });
    // A new password is no new sign-in either.
    const changed = await setPassword(goesOn, PASSWORD);
    expect(changed.json()).toMatchObject({ expiresAt: ends });
    const { token: last } = changed.json<{ token: string }>();
    expect((await sessionOf(last)).json()).toMatchObject({ expiresAt: ends });
  }, 60_000);

  it('leave the cookie of the one that goes on to the requests of another tab that were under way', async () => {
    const user = await adminOf('tabs');
    const before = next(await login(addr('tabs'), PASSWORD, false), { cookie: '' });
    // After a day of use a request that writes gets the token again.
    clock += 24 * 3600 + 1;
    const create = (name: string) =>
      call('POST', '/api/users', before, { email: addr(name), displayName: name, level: 'user' });
    const alone = await create('tabs-first');
    expect(alone.statusCode).toBe(201);
    expect(cookiesOf(alone)).toHaveLength(1);

    const writing = holdWrite('createUser');
    const losing = holdWrite('setPassword');
    let goesOn: Carried;
    try {
      const creating = create('tabs-second');
      const setting = setPassword(before, PASSWORD);
      await Promise.all([writing.reached, losing.reached]);
      const moved = await moveTo(user, before, addr('tabs-moved'), PASSWORD);
      expect(moved.statusCode).toBe(200);
      goesOn = next(moved, before);
      expect(goesOn).not.toEqual(before);
      // One that is refused meanwhile, by the version of before, changes nothing of what follows.
      losing.open();
      expectEnded(await setting);
      // The change that was under way is made, and brings no token of the version before.
      writing.open();
      const created = await creating;
      expect(created.statusCode).toBe(201);
      expect(cookiesOf(created)).toEqual([]);
    } finally {
      losing.restore();
      writing.restore();
    }
    // One that was sent before the new cookie came is refused, and clears none.
    expectEnded(await call('GET', '/api/users', before));
    expect((await sessionOf(goesOn)).json()).toMatchObject({ user: { email: addr('tabs-moved') } });
  }, 60_000);

  it('bring the reissued token with every change of a user by an admin, but the ones that end their own', async () => {
    const admin = await adminOf('daily');
    const due = tokenOf(admin);
    const other = await adminOf('daily-other', true, 'user');
    const url = `/api/users/${other.id}`;
    const own = `/api/users/${admin.id}`;
    clock += 24 * 3600 + 1;
    for (const [method, path, payload] of [
      ['PATCH', url, { displayName: 'Daily' }],
      ['PATCH', url, { email: addr('daily-moved') }],
      ['PATCH', url, { level: 'model-admin' }],
      ['POST', `${url}/password`, {}],
      ['POST', `${url}/sessions/end`, undefined],
      ['POST', `${url}/identities`, { issuer: ISSUER, subject: 'sub-daily' }],
      ['DELETE', `${url}/identities/0`, undefined],
      ['PATCH', own, { displayName: 'Mine' }],
      ['DELETE', url, undefined],
    ] as const) {
      const what = `${method} ${path} ${JSON.stringify(payload)}`;
      const changed = await call(method, path, due, payload);
      expect(changed.statusCode, what).toBeLessThan(300);
      const reissued = next(changed, due);
      expect(reissued, what).not.toBe(due);
      expect((await sessionOf(reissued)).statusCode, what).toBe(200);
    }
    const ended = await call('POST', `${own}/sessions/end`, due);
    expect(ended.statusCode).toBe(204);
    expect(ended.headers[SESSION_HEADER]).toBeUndefined();
  }, 60_000);

  it("all end with an address that another admin gives, and the admin's own go on as they are", async () => {
    const user = await adminOf('given-one', true, 'user');
    const sessions = sessionsOf(user);
    const admin = await adminOf('gives-one');
    const token = tokenOf(admin);
    const moved = await moveTo(user, token, addr('given-another'));
    expect(moved.statusCode).toBe(200);
    expect(moved.headers[SESSION_HEADER]).toBeUndefined();
    expect(cookiesOf(moved)).toEqual([]);
    for (const session of sessions) {
      expectEnded(await setPassword(session, PASSWORD));
      expectEnded(await sessionOf(session));
    }
    expect((await sessionOf(token)).statusCode).toBe(200);
  }, 60_000);

  it('stay with a name, a level, or the address as it is, of the own account and of another', async () => {
    const user = await adminOf('stays', true, 'user');
    const admin = await adminOf('leaves');
    for (const [each, payload] of [
      [user, { displayName: 'Stays', email: addr('STAYS'), level: 'model-admin' }],
      [admin, { displayName: 'Leaves', email: addr('LEAVES'), level: 'admin' }],
    ] as const) {
      const changed = await call('PATCH', `/api/users/${each.id}`, tokenOf(admin), payload);
      expect(changed.statusCode).toBe(200);
      expect(changed.headers[SESSION_HEADER]).toBeUndefined();
      for (const session of sessionsOf(each)) {
        expect((await sessionOf(session)).statusCode).toBe(200);
      }
    }
  }, 60_000);

  for (const by of ['the user', 'another admin'] as const) {
    it(`write no password that one begun with a code asked for before ${by} changed the address`, async () => {
      const name = `asked-before-${by === 'the user' ? 'own' : 'other'}`;
      const user = await adminOf(name);
      const writing = holdWrite('setPassword');
      try {
        const setting = setPassword(tokenOf(user, 'code'));
        await writing.reached;
        const mover = by === 'the user' ? user : await adminOf(`${name}-admin`);
        const moved = await moveTo(user, tokenOf(mover), addr(`${name}-moved`), PASSWORD);
        expect(moved.statusCode).toBe(200);
        writing.open();
        const answer = await setting;
        expectEnded(answer);
        expect(answer.json()).not.toHaveProperty('token');
      } finally {
        writing.restore();
      }
      // The password is the one of before, and the version was raised by the address alone.
      expect(await storeOf().userById(user.id)).toMatchObject({
        credentialVersion: user.credentialVersion + 1,
      });
      expect((await login(addr(`${name}-moved`), PASSWORD)).json()).toMatchObject({
        code: 'EmailNotVerified',
      });
      expect((await login(addr(`${name}-moved`), NEXT_PASSWORD)).json()).toMatchObject({
        code: 'InvalidCredentials',
      });
    }, 60_000);
  }

  it('do not begin with a code that was entered for the address before, which verifies no other', async () => {
    const user = await storeOf().createUser(
      {
        email: addr('entering'),
        displayName: 'entering',
        level: 'user',
        mustChangePassword: false,
      },
      SYSTEM_ACTOR,
    );
    await requestCode(addr('entering'));
    const code = await codeFor(appOf().access.mailer, addr('entering'));
    const writing = holdWrite('markEmailVerified');
    try {
      const entering = enterCode(addr('entering'), code);
      await writing.reached;
      const admin = await adminOf('entering-admin');
      expect((await moveTo(user, tokenOf(admin), addr('entered'))).statusCode).toBe(200);
      writing.open();
      const refused = await entering;
      expect(refused.statusCode).toBe(401);
      expect(refused.json()).toMatchObject({ code: 'InvalidCode' });
    } finally {
      writing.restore();
    }
    expect(await waysIn(user)).toMatchObject({ email: addr('entered'), verified: false });
  }, 60_000);
});

describe('the first password of an account without one (ADR-0017)', () => {
  for (const level of ['admin', 'user'] as const) {
    it(`is set for a user of the level ${level} in a session begun with a code, and in none begun through the provider`, async () => {
      const user = await adminOf(`first-${level}`, false, level);
      const provider = tokenOf(user, 'provider');
      // The session says so: the change needs a current password, and the account has none.
      expect((await sessionOf(provider)).json()).toMatchObject({
        user: { hasPassword: false, currentPasswordRequired: true, signedInWith: 'provider' },
      });
      for (const password of [undefined, WRONG]) {
        const refused = await setPassword(provider, password);
        expect(refused.statusCode).toBe(403);
        expect(refused.json()).toMatchObject({ code: 'PasswordNotSet' });
      }
      expect(await storeOf().credentialOf(user)).toBeUndefined();
      expect((await sessionOf(provider)).statusCode).toBe(200);

      const code = tokenOf(user, 'code');
      expect((await sessionOf(code)).json()).toMatchObject({
        user: { hasPassword: false, currentPasswordRequired: false, signedInWith: 'code' },
      });
      const set = await setPassword(code);
      expect(set.statusCode).toBe(200);
      expect(set.json()).toMatchObject({
        user: { hasPassword: true, currentPasswordRequired: true },
      });
      expect((await login(user.email ?? '', NEXT_PASSWORD)).statusCode).toBe(200);
      // The session through the provider ended with the others, and the next one changes the
      // password with the current one.
      expectEnded(await setPassword(provider, NEXT_PASSWORD));
      const now = (await storeOf().userById(user.id)) ?? user;
      expect((await setPassword(tokenOf(now, 'provider'), NEXT_PASSWORD)).statusCode).toBe(200);
    }, 60_000);
  }
});

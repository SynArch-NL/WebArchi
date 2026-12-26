// The limits of the two session paths that verify a credential or mail a code besides the sign-in
// routes (#297), over HealthyData in memory: a wrong current password at the password change
// counts as a failed sign-in at the user's address from the client, is refused with 429 while that
// pair is (#296), and five of them, from whatever clients, end every session of the user; the code
// that a password sign-in mails to verify an address has limits per address of its own; the changes
// of a password under way count per user; and an attempt ends with its request, a success forgetting
// the failures of its pair, and one refused for another reason counting nowhere (#296).
// What a stranger's attempts leave alone is in strangers-attempts.test.ts.

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { AccessError } from '../src/access/access-error.ts';
import { hashPassword } from '../src/access/password.ts';
import { issueToken } from '../src/access/session-token.ts';
import {
  CODE_REQUEST_LIMITS,
  CURRENT_PASSWORD_LIMIT,
  FAILURE_LIMITS,
  VERIFICATION_MAIL_LIMITS,
} from '../src/access/rate-limit.ts';
import { codeFor, latestCode } from './mail-codes.ts';
import { SYSTEM_ACTOR, operationsApp, type OperationsApp } from './operations-app.ts';

const PASSWORD = 'the right password of the test';
const WRONG = 'not the password at all';
/** The failures of a pair of address and client in a minute, after which it waits for the rest of it. */
const PAIR_FAILURES = FAILURE_LIMITS.pairPerMinute.times;
const PAIR_PAUSE = FAILURE_LIMITS.pairPerMinute.seconds;
/** The wrong current passwords of a user that end its sessions, and their window. */
const FAILURES = CURRENT_PASSWORD_LIMIT.times;
const WINDOW = CURRENT_PASSWORD_LIMIT.seconds;
/** A client of its own per number, so that no count per client holds a parallel attempt up. */
const clientOf = (number: number) => `198.51.100.${String(number)}`;
let clock = 1_800_000_000;
let built: OperationsApp | undefined;
let hash: string;

function appOf(): OperationsApp {
  if (built === undefined) {
    throw new Error('the app was not built');
  }
  return built;
}

const addr = (name: string) => `${name}@example.org`;

/** A user of one test alone, with the test's password; verified unless asked otherwise. */
async function userOf(name: string, verified = true) {
  return appOf().access.store.createUser(
    {
      email: addr(name),
      displayName: name,
      level: 'user',
      ...(verified ? { emailVerified: true } : {}),
      passwordHash: hash,
      mustChangePassword: false,
    },
    SYSTEM_ACTOR,
  );
}

const login = (email: string, password: string, bearer = false) =>
  appOf().app.inject({
    method: 'POST',
    url: '/api/session',
    remoteAddress: '192.0.2.1',
    payload: { email, password, ...(bearer ? { bearer: true } : {}) },
  });

async function bearerToken(name: string): Promise<string> {
  const response = await login(addr(name), PASSWORD, true);
  expect(response.statusCode).toBe(200);
  return response.json<{ token: string }>().token;
}

const change = (
  token: string,
  currentPassword: string,
  newPassword = 'a new password of mine',
  client = '192.0.2.1',
) =>
  appOf().app.inject({
    method: 'POST',
    url: '/api/session/password',
    remoteAddress: client,
    headers: { authorization: `Bearer ${token}` },
    payload: { currentPassword, newPassword },
  });

const sessionOf = (token: string) =>
  appOf().app.inject({
    method: 'GET',
    url: '/api/session',
    headers: { authorization: `Bearer ${token}` },
  });

const requestCode = (email: string) =>
  appOf().app.inject({ method: 'POST', url: '/api/session/code', payload: { email } });

const mailsTo = (email: string) => appOf().access.mailer.sent.filter((mail) => mail.to === email);

/** Waits until the address has had the number of mails (a code request mails after its answer). */
async function mailsCome(email: string, count: number): Promise<void> {
  const started = Date.now();
  while (mailsTo(email).length < count) {
    if (Date.now() - started > 5000) {
      throw new Error(`${String(mailsTo(email).length)} of ${String(count)} mails came`);
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

beforeAll(async () => {
  built = await operationsApp([], {
    access: { nowSeconds: () => clock },
    now: () => new Date(clock * 1000),
  });
  await appOf().access.store.ensureRegistry(SYSTEM_ACTOR);
  hash = await hashPassword(PASSWORD);
}, 60_000);

afterAll(async () => {
  await built?.app.close();
});

// Every test starts after the windows of the limits of the one before.
beforeEach(() => {
  clock += 16 * 60;
});

describe('a wrong current password at the password change (#297)', () => {
  it('counts as a failed sign-in at the address from the client, and is refused with 429 before it is verified while the pair is', async () => {
    await userOf('changer');
    const token = await bearerToken('changer');
    for (let attempt = 0; attempt < PAIR_FAILURES - 1; attempt++) {
      expect((await login(addr('changer'), WRONG)).statusCode).toBe(401);
    }
    const wrong = await change(token, WRONG);
    expect(wrong.statusCode).toBe(401);
    expect(wrong.json()).toMatchObject({ code: 'InvalidCredentials' });
    // The fifth failure of the pair was the change's: the sign-in is refused now, the right
    // password too.
    const refusedLogin = await login(addr('changer'), PASSWORD);
    expect(refusedLogin.statusCode).toBe(429);
    // So is the change, before the current password is verified: the right one is refused too.
    const refused = await change(token, PASSWORD);
    expect(refused.statusCode).toBe(429);
    expect(refused.headers['retry-after']).toBe(String(PAIR_PAUSE));
    expect(refused.json()).toMatchObject({ code: 'TooManyAttempts' });
    // One wrong current password ends no session.
    expect((await sessionOf(token)).statusCode).toBe(200);
    clock += PAIR_PAUSE + 1;
    const changed = await change(token, PASSWORD);
    expect(changed.statusCode).toBe(200);
  }, 60_000);

  it("refuses the change while the client's failures at the sign-in refuse it, and ends no session for them", async () => {
    await userOf('locked');
    const token = await bearerToken('locked');
    for (let attempt = 0; attempt < PAIR_FAILURES; attempt++) {
      expect((await login(addr('locked'), WRONG)).statusCode).toBe(401);
    }
    const refused = await change(token, PASSWORD);
    expect(refused.statusCode).toBe(429);
    expect(refused.headers['retry-after']).toBe(String(PAIR_PAUSE));
    expect((await sessionOf(token)).statusCode).toBe(200);
  }, 60_000);

  it('ends every session of the user at the fifth in fifteen minutes', async () => {
    const user = await userOf('guessed');
    const guessing = await bearerToken('guessed');
    const other = await bearerToken('guessed');
    for (let attempt = 0; attempt < FAILURES - 1; attempt++) {
      const wrong = await change(guessing, WRONG);
      expect(wrong.statusCode).toBe(401);
      expect(wrong.json()).toMatchObject({ code: 'InvalidCredentials' });
    }
    expect((await sessionOf(other)).statusCode).toBe(200);
    const ended = await change(guessing, WRONG);
    expect(ended.statusCode).toBe(401);
    expect(ended.json()).toMatchObject({ code: 'Unauthenticated' });
    expect(ended.headers['www-authenticate']).toBe('Bearer');
    // The credential version is raised: no token of the user holds, the guessing one included.
    expect(await appOf().access.store.userById(user.id)).toMatchObject({
      credentialVersion: user.credentialVersion + 1,
    });
    for (const token of [guessing, other]) {
      const after = await sessionOf(token);
      expect(after.statusCode).toBe(401);
      expect(after.json()).toMatchObject({ code: 'Unauthenticated' });
    }
    // The user signs in again with the password once the pair is no longer refused.
    expect((await login(addr('guessed'), PASSWORD)).statusCode).toBe(429);
    clock += PAIR_PAUSE + 1;
    const again = await bearerToken('guessed');
    // The count began anew: a typo in the new session is one wrong password, not a sixth (the
    // review of pull request #341).
    const typo = await change(again, WRONG);
    expect(typo.json()).toMatchObject({ code: 'InvalidCredentials' });
    expect((await sessionOf(again)).statusCode).toBe(200);
  }, 60_000);

  it('count in a window of fifteen minutes (the review of pull request #341)', async () => {
    await userOf('window-in');
    await userOf('window-out');
    const inside = await bearerToken('window-in');
    const outside = await bearerToken('window-out');
    const start = clock;
    for (let attempt = 0; attempt < FAILURES - 1; attempt++) {
      expect((await change(inside, WRONG)).json()).toMatchObject({ code: 'InvalidCredentials' });
      expect((await change(outside, WRONG)).json()).toMatchObject({ code: 'InvalidCredentials' });
    }
    clock = start + WINDOW - 1;
    expect((await change(inside, WRONG)).json()).toMatchObject({ code: 'Unauthenticated' });
    // The four failures of the other user are fifteen minutes old: they no longer count.
    clock = start + WINDOW;
    expect((await change(outside, WRONG)).json()).toMatchObject({ code: 'InvalidCredentials' });
    expect((await sessionOf(outside)).statusCode).toBe(200);
  }, 60_000);

  it('clears the cookie of a session that ends so', async () => {
    await userOf('cookied');
    const signedIn = await login(addr('cookied'), PASSWORD);
    const cookie = String(signedIn.headers['set-cookie']).split(';')[0] ?? '';
    for (let attempt = 0; attempt < FAILURES; attempt++) {
      const wrong = await appOf().app.inject({
        method: 'POST',
        url: '/api/session/password',
        headers: { cookie, host: 'web.example', 'sec-fetch-site': 'same-origin' },
        payload: { currentPassword: WRONG, newPassword: 'a new password of mine' },
      });
      expect(wrong.statusCode).toBe(401);
      if (attempt === FAILURES - 1) {
        expect(wrong.json()).toMatchObject({ code: 'Unauthenticated' });
        expect(String(wrong.headers['set-cookie'])).toMatch(/Max-Age=0/);
      }
    }
  }, 60_000);

  it('are counted per user apart from the sign-in: a failure there in between does not save the session', async () => {
    await userOf('interleaved');
    const token = await bearerToken('interleaved');
    for (let attempt = 0; attempt < FAILURES - 1; attempt++) {
      expect((await change(token, WRONG)).json()).toMatchObject({ code: 'InvalidCredentials' });
    }
    // The fifth failure of the pair is at the sign-in: it refuses the pair for the minute.
    expect((await login(addr('interleaved'), WRONG)).statusCode).toBe(401);
    expect((await change(token, WRONG)).statusCode).toBe(429);
    expect((await sessionOf(token)).statusCode).toBe(200);
    clock += PAIR_PAUSE + 1;
    // The fifth wrong current password within the fifteen minutes ends the sessions all the same.
    expect((await change(token, WRONG)).json()).toMatchObject({ code: 'Unauthenticated' });
    expect((await sessionOf(token)).statusCode).toBe(401);
  }, 60_000);

  it('counts the ones under way, so that parallel guesses never exceed the limit', async () => {
    await userOf('parallel');
    const token = await bearerToken('parallel');
    const attempts = await Promise.all(
      Array.from({ length: FAILURES + 2 }, () => change(token, WRONG)),
    );
    const codes = attempts.map((response) => response.json<{ code: string }>().code).sort();
    expect(codes.filter((code) => code === 'TooManyAttempts')).toHaveLength(2);
    expect(codes.filter((code) => code === 'InvalidCredentials')).toHaveLength(FAILURES - 1);
    expect(codes.filter((code) => code === 'Unauthenticated')).toHaveLength(1);
  }, 60_000);

  it("counts the user's changes under way from every client together (the review of pull request #341, #296)", async () => {
    await userOf('spread');
    const token = await bearerToken('spread');
    for (let attempt = 0; attempt < FAILURES - 1; attempt++) {
      expect((await change(token, WRONG)).json()).toMatchObject({ code: 'InvalidCredentials' });
    }
    // Each from a client of its own, whose count is empty; the user's count holds four.
    const attempts = await Promise.all(
      Array.from({ length: FAILURES }, (_, number) =>
        change(token, WRONG, undefined, clientOf(number)),
      ),
    );
    const codes = attempts.map((response) => response.json<{ code: string }>().code);
    // One more is verified, the fifth, which ends the sessions; the others wait.
    expect(codes.filter((code) => code === 'Unauthenticated')).toHaveLength(1);
    expect(codes.filter((code) => code === 'TooManyAttempts')).toHaveLength(FAILURES - 1);
    expect(codes.filter((code) => code === 'InvalidCredentials')).toHaveLength(0);
  }, 60_000);

  it('refuses unverified the changes of the ended sessions that were under way while the fifth ended them (the second review of pull request #341)', async () => {
    const user = await userOf('late');
    const token = await bearerToken('late');
    const start = clock;
    for (let attempt = 0; attempt < FAILURES - 1; attempt++) {
      expect((await change(token, WRONG)).json()).toMatchObject({ code: 'InvalidCredentials' });
    }
    clock += PAIR_PAUSE + 1;
    const store = appOf().access.store;
    const endSessions = store.endSessions.bind(store);
    const credentialOf = store.credentialOf.bind(store);
    let entered = (): void => undefined;
    const writing = new Promise<void>((resolve) => {
      entered = resolve;
    });
    let open = (): void => undefined;
    const held = new Promise<void>((resolve) => {
      open = resolve;
    });
    // The fifth's write of the credential version waits until the later changes, authenticated
    // with the version it raises, are reading the credential; they read it once the fifth is done.
    const ending = vi.spyOn(store, 'endSessions').mockImplementation(async (userId, actor) => {
      entered();
      await held;
      return endSessions(userId, actor);
    });
    const later = [WRONG, WRONG, WRONG, PASSWORD];
    let reading = 0;
    let allReading = (): void => undefined;
    const read = new Promise<void>((resolve) => {
      allReading = resolve;
    });
    let fifthDone: Promise<unknown> | undefined;
    const reads = vi.spyOn(store, 'credentialOf').mockImplementation(async (of) => {
      if (fifthDone !== undefined) {
        reading += 1;
        if (reading === later.length) {
          allReading();
        }
        await fifthDone;
      }
      return credentialOf(of);
    });
    try {
      const fifth = change(token, WRONG);
      await writing;
      fifthDone = fifth;
      // Each from a client of its own, whose count lets it through.
      const late = later.map((password, number) =>
        change(token, password, undefined, clientOf(number)),
      );
      await read;
      open();
      const ended = await fifth;
      expect(ended.json()).toMatchObject({ code: 'Unauthenticated' });
      for (const refused of await Promise.all(late)) {
        expect(refused.statusCode).toBe(429);
        expect(refused.json()).toMatchObject({ code: 'TooManyAttempts' });
        // Until the oldest failure of the ended sessions' count leaves the window.
        expect(refused.headers['retry-after']).toBe(String(start + WINDOW - clock));
      }
    } finally {
      ending.mockRestore();
      reads.mockRestore();
    }
    // The right guess under way changed nothing: the version was raised once, by the fifth.
    expect(await appOf().access.store.userById(user.id)).toMatchObject({
      credentialVersion: user.credentialVersion + 1,
    });
    expect((await sessionOf(token)).statusCode).toBe(401);
    // The password is the one before.
    const again = await bearerToken('late');
    // The next session's count is empty: a typo is one wrong password.
    expect((await change(again, WRONG)).json()).toMatchObject({ code: 'InvalidCredentials' });
    expect((await sessionOf(again)).statusCode).toBe(200);
  }, 60_000);

  it('leaves the failures counted when the sessions cannot be ended: no further guess is verified while they are in the window, and the next fifth tries again (the second and third reviews of pull request #341)', async () => {
    const user = await userOf('unwritten');
    const token = await bearerToken('unwritten');
    const start = clock;
    for (let attempt = 0; attempt < FAILURES - 1; attempt++) {
      expect((await change(token, WRONG)).json()).toMatchObject({ code: 'InvalidCredentials' });
    }
    const store = appOf().access.store;
    const ending = vi
      .spyOn(store, 'endSessions')
      .mockRejectedValue(new AccessError('StorageUnavailable', 'Trilibre is not reachable'));
    try {
      const failed = await change(token, WRONG);
      expect(failed.statusCode).toBe(503);
      expect(failed.json()).toMatchObject({ code: 'StorageUnavailable' });
    } finally {
      ending.mockRestore();
    }
    expect(await store.userById(user.id)).toMatchObject({
      credentialVersion: user.credentialVersion,
    });
    expect((await sessionOf(token)).statusCode).toBe(200);
    // Once the pair is no longer refused, the user's count, full of its failures alone,
    // refuses every change before it is verified, the right password too, until the oldest
    // failure leaves the window; each refusal ends its attempt of the pair.
    clock += PAIR_PAUSE + 1;
    for (let attempt = 0; attempt < FAILURES; attempt++) {
      const refused = await change(token, PASSWORD);
      expect(refused.statusCode).toBe(429);
      expect(refused.json()).toMatchObject({ code: 'TooManyAttempts' });
      expect(refused.headers['retry-after']).toBe(String(start + WINDOW - clock));
    }
    // No attempt is left counted as under way for the pair: the sign-in goes through.
    expect((await login(addr('unwritten'), PASSWORD)).statusCode).toBe(200);
    // Nothing records the failed write: once the failures have left the window, guesses are
    // verified again, and the one that again makes five tries the write again (the third review).
    clock = start + WINDOW;
    for (let attempt = 0; attempt < FAILURES - 1; attempt++) {
      expect((await change(token, WRONG)).json()).toMatchObject({ code: 'InvalidCredentials' });
    }
    expect((await change(token, WRONG)).json()).toMatchObject({ code: 'Unauthenticated' });
    expect(await store.userById(user.id)).toMatchObject({
      credentialVersion: user.credentialVersion + 1,
    });
    expect((await sessionOf(token)).statusCode).toBe(401);
  }, 60_000);

  it('forgets the failures when the right one cannot be written: the version stands, and a typo after it is one wrong password (the third review of pull request #341)', async () => {
    const user = await userOf('unsaved');
    const token = await bearerToken('unsaved');
    for (let attempt = 0; attempt < FAILURES - 1; attempt++) {
      expect((await change(token, WRONG)).json()).toMatchObject({ code: 'InvalidCredentials' });
    }
    const store = appOf().access.store;
    const writes = vi
      .spyOn(store, 'setPassword')
      .mockRejectedValueOnce(new AccessError('StorageUnavailable', 'Trilibre is not reachable'));
    try {
      const failed = await change(token, PASSWORD);
      expect(failed.statusCode).toBe(503);
      expect(failed.json()).toMatchObject({ code: 'StorageUnavailable' });
    } finally {
      writes.mockRestore();
    }
    expect(await store.userById(user.id)).toMatchObject({
      credentialVersion: user.credentialVersion,
    });
    // The session keeps its count, which the right password emptied and left no attempt under
    // way in: a typo is one wrong password, not a fifth that ends the sessions nor a 429.
    expect((await change(token, WRONG)).json()).toMatchObject({ code: 'InvalidCredentials' });
    expect((await sessionOf(token)).statusCode).toBe(200);
    expect((await change(token, PASSWORD)).statusCode).toBe(200);
  }, 60_000);

  it('keeps the failures of the version that a right one ends: the changes of those sessions under way are not verified beyond the five (the third review of pull request #341)', async () => {
    const user = await userOf('raced');
    const guessing = await bearerToken('raced');
    const own = await bearerToken('raced');
    for (let attempt = 0; attempt < FAILURES - 1; attempt++) {
      expect((await change(guessing, WRONG)).json()).toMatchObject({
        code: 'InvalidCredentials',
      });
    }
    const store = appOf().access.store;
    const setPassword = store.setPassword.bind(store);
    const credentialOf = store.credentialOf.bind(store);
    let entered = (): void => undefined;
    const writing = new Promise<void>((resolve) => {
      entered = resolve;
    });
    let open = (): void => undefined;
    const held = new Promise<void>((resolve) => {
      open = resolve;
    });
    // The user's change with the right password waits in its write of the password.
    const writes = vi
      .spyOn(store, 'setPassword')
      .mockImplementation(async (userId, passwordHash, mustChangePassword, actor) => {
        entered();
        await held;
        return setPassword(userId, passwordHash, mustChangePassword, actor);
      });
    let reads: { mockRestore: () => void } | undefined;
    try {
      const changing = change(own, PASSWORD, 'the next password of mine');
      await writing;
      // Meanwhile the right password's attempt counts as under way: the guesses of the other
      // session are refused before they are verified, whatever client each comes from.
      const guesses = () =>
        Array.from({ length: FAILURES }, (_, number) =>
          change(guessing, WRONG, undefined, clientOf(number)),
        );
      const meanwhile = await Promise.all(guesses());
      for (const refused of meanwhile) {
        expect(refused.json()).toMatchObject({ code: 'TooManyAttempts' });
      }
      // Later guesses authenticate with the version the change ends, and read the credential
      // once the change is done.
      let reading = 0;
      let allReading = (): void => undefined;
      const read = new Promise<void>((resolve) => {
        allReading = resolve;
      });
      reads = vi.spyOn(store, 'credentialOf').mockImplementation(async (of) => {
        reading += 1;
        if (reading === FAILURES) {
          allReading();
        }
        await changing;
        return credentialOf(of);
      });
      const late = guesses();
      await read;
      open();
      const changed = await changing;
      expect(changed.statusCode).toBe(200);
      const codes = (await Promise.all(late)).map(
        (response) => response.json<{ code: string }>().code,
      );
      // The four failures of the ended version stay: one more is verified, the fifth, which ends
      // every session; the others wait.
      expect(codes.filter((code) => code === 'Unauthenticated')).toHaveLength(1);
      expect(codes.filter((code) => code === 'TooManyAttempts')).toHaveLength(FAILURES - 1);
      expect(codes.filter((code) => code === 'InvalidCredentials')).toHaveLength(0);
      // The fifth ends the session that the change gave too.
      const given = changed.json<{ token: string }>().token;
      expect((await sessionOf(given)).statusCode).toBe(401);
    } finally {
      writes.mockRestore();
      reads?.mockRestore();
    }
    // Raised by the change and by the fifth; the user signs in again with the new password.
    expect(await store.userById(user.id)).toMatchObject({
      credentialVersion: user.credentialVersion + 2,
    });
    expect((await sessionOf(guessing)).statusCode).toBe(401);
    expect((await login(addr('raced'), 'the next password of mine')).statusCode).toBe(200);
  }, 60_000);

  it('ends the attempt when the stored hash cannot be checked, at the change and at the sign-in (the review of pull request #341)', async () => {
    // A stored hash that scrypt refuses (N = 3 is no power of two): only corrupt data holds one.
    const user = await appOf().access.store.createUser(
      {
        email: addr('corrupt'),
        displayName: 'corrupt',
        level: 'user',
        emailVerified: true,
        passwordHash: 'scrypt$3$8$1$c2FsdA$a2V5',
        mustChangePassword: false,
      },
      SYSTEM_ACTOR,
    );
    const { token } = issueToken(
      appOf().access.keys,
      { userId: user.id, credentialVersion: user.credentialVersion, byCode: false },
      clock,
    );
    // Each fails alike; none is left counted as under way, which would refuse the sixth with 429.
    for (let attempt = 0; attempt <= FAILURES; attempt++) {
      expect((await change(token, WRONG)).statusCode).toBe(500);
    }
    for (let attempt = 0; attempt <= FAILURES; attempt++) {
      expect((await login(addr('corrupt'), WRONG)).statusCode).toBe(500);
    }
  }, 60_000);

  it("is no failure when it is the right one: a success clears the pair's count, and the new session's count is a new one", async () => {
    await userOf('typo');
    const token = await bearerToken('typo');
    for (let attempt = 0; attempt < FAILURES - 1; attempt++) {
      expect((await change(token, WRONG)).statusCode).toBe(401);
    }
    const changed = await change(token, PASSWORD, 'the next password of mine');
    expect(changed.statusCode).toBe(200);
    const next = changed.json<{ token: string }>().token;
    // Four more wrong ones neither refuse the pair nor end the new session.
    for (let attempt = 0; attempt < FAILURES - 1; attempt++) {
      expect((await change(next, WRONG)).json()).toMatchObject({ code: 'InvalidCredentials' });
    }
    expect((await sessionOf(next)).statusCode).toBe(200);
  }, 60_000);
});

describe('the changes of a password that need no current one (#296)', () => {
  const NEXT = 'a new password of mine';
  /** A session of the user that began with a one-time code. */
  const byCode = (user: { readonly id: string; readonly credentialVersion: number }) =>
    issueToken(
      appOf().access.keys,
      { userId: user.id, credentialVersion: user.credentialVersion, byCode: true },
      clock,
    ).token;
  const set = (token: string) =>
    appOf().app.inject({
      method: 'POST',
      url: '/api/session/password',
      headers: { authorization: `Bearer ${token}` },
      payload: { newPassword: NEXT },
    });

  it.each([
    { user: 'a user with a password', name: 'under-way-with', passwordHash: () => hash },
    { user: 'a user without one', name: 'under-way-without', passwordHash: () => undefined },
  ])(
    'are five of $user at once, and one more fits when they have ended, as written or as failed',
    async ({ name, passwordHash }) => {
      const stored = passwordHash();
      const user = await appOf().access.store.createUser(
        {
          email: addr(name),
          displayName: name,
          level: 'user',
          emailVerified: true,
          mustChangePassword: false,
          ...(stored === undefined ? {} : { passwordHash: stored }),
        },
        SYSTEM_ACTOR,
      );
      const other = await userOf(`${name}-other`);
      const store = appOf().access.store;
      const setPassword = store.setPassword.bind(store);
      let open = (): void => undefined;
      let held = Promise.resolve();
      let writing = 0;
      let fails = false;
      const hold = () => {
        writing = 0;
        held = new Promise<void>((resolve) => {
          open = resolve;
        });
      };
      // The writes of the user wait until the test opens them, and then fail when it says so.
      const writes = vi
        .spyOn(store, 'setPassword')
        .mockImplementation(async (userId, passwordHashOfNext, mustChangePassword, actor) => {
          if (userId === user.id) {
            writing += 1;
            await held;
            if (fails) {
              throw new AccessError('StorageUnavailable', 'Trilibre is not reachable');
            }
          }
          return setPassword(userId, passwordHashOfNext, mustChangePassword, actor);
        });
      /** Sends twenty changes at once; the statuses of those that began, once they have ended. */
      const twenty = async (token: string) => {
        hold();
        const answers = Array.from({ length: 20 }, () => set(token));
        let answered = 0;
        for (const answer of answers) {
          void answer.then(() => {
            answered += 1;
          });
        }
        await expect.poll(() => [writing, answered], { timeout: 20_000 }).toEqual([5, 15]);
        // Another user's change goes through meanwhile.
        expect((await set(byCode((await store.userById(other.id)) ?? other))).statusCode).toBe(200);
        open();
        const ended = await Promise.all(answers);
        const refused = ended.filter((response) => response.statusCode === 429);
        expect(refused).toHaveLength(15);
        for (const response of refused) {
          expect(response.json()).toMatchObject({ code: 'TooManyAttempts' });
          expect(response.headers['retry-after']).toBe('1');
        }
        return ended.map((response) => response.statusCode).filter((status) => status !== 429);
      };
      try {
        const token = byCode(user);
        fails = true;
        expect(await twenty(token)).toEqual([503, 503, 503, 503, 503]);
        fails = false;
        expect(await twenty(token)).toEqual([200, 200, 200, 200, 200]);
        const now = (await store.userById(user.id)) ?? user;
        expect((await set(byCode(now))).statusCode).toBe(200);
      } finally {
        writes.mockRestore();
      }
    },
    60_000,
  );
});

describe('an attempt to sign in (#296)', () => {
  const enterCode = (email: string, code: string) =>
    appOf().app.inject({
      method: 'POST',
      url: '/api/session/code/verify',
      remoteAddress: '192.0.2.1',
      payload: { email, code },
    });

  it.each([
    { call: 'userByEmail', name: 'known', status: 200 },
    { call: 'credentialOf', name: 'known', status: 200 },
    { call: 'hasUsers', name: 'nobody', status: 401 },
  ] as const)(
    'with a password ends with the request, however that ends ($call)',
    async ({ call, name, status }) => {
      const store = appOf().access.store;
      const user = `ends-${call}-${name}`;
      if (name === 'known') {
        await userOf(user);
      }
      const down = vi
        .spyOn(store, call)
        .mockRejectedValue(new AccessError('StorageUnavailable', 'Trilibre is not reachable'));
      try {
        for (let attempt = 0; attempt <= PAIR_FAILURES; attempt++) {
          const interrupted = await login(addr(user), PASSWORD);
          expect(interrupted.statusCode).toBe(503);
          expect(interrupted.json()).toMatchObject({ code: 'StorageUnavailable' });
        }
      } finally {
        down.mockRestore();
      }
      expect((await login(addr(user), PASSWORD)).statusCode).toBe(status);
    },
    60_000,
  );

  it('with a code ends with the request, however that ends', async () => {
    await userOf('ends-code');
    expect((await requestCode(addr('ends-code'))).statusCode).toBe(202);
    const code = await codeFor(appOf().access.mailer, addr('ends-code'));
    const down = vi
      .spyOn(appOf().access.store, 'userByEmail')
      .mockRejectedValue(new AccessError('StorageUnavailable', 'Trilibre is not reachable'));
    try {
      for (let attempt = 0; attempt <= PAIR_FAILURES; attempt++) {
        expect((await enterCode(addr('ends-code'), code)).statusCode).toBe(503);
      }
    } finally {
      down.mockRestore();
    }
    expect((await enterCode(addr('ends-code'), code)).statusCode).toBe(200);
  }, 60_000);

  it.each(['password', 'code'] as const)(
    'by %s that succeeds forgets the failures of its pair, the typos before it',
    async (by) => {
      const email = addr(`forgiven-by-${by}`);
      await userOf(`forgiven-by-${by}`);
      const typos = async () => {
        for (let attempt = 0; attempt < PAIR_FAILURES - 1; attempt++) {
          expect((await login(email, WRONG)).statusCode).toBe(401);
        }
      };
      await typos();
      if (by === 'password') {
        expect((await login(email, PASSWORD)).statusCode).toBe(200);
      } else {
        expect((await requestCode(email)).statusCode).toBe(202);
        const code = await codeFor(appOf().access.mailer, email);
        expect((await enterCode(email, code)).statusCode).toBe(200);
      }
      // Within the same minute: with the ones before them, the second would be the sixth.
      await typos();
      expect((await login(email, PASSWORD)).statusCode).toBe(200);
    },
    60_000,
  );

  it.each([
    { by: 'password', status: 403, code: 'LocalLoginOff', access: { localLogin: false } },
    { by: 'code', status: 403, code: 'LocalLoginOff', access: { localLogin: false } },
    { by: 'password', status: 503, code: 'NoUsers', access: {} },
  ] as const)(
    'by $by that is refused with $status $code counts nowhere, however often it is made',
    async ({ by, status, code, access }) => {
      // No user is stored, so that no enabled admin holds the first admin's address either.
      const breakGlassEmail = addr('first-admin');
      const { app } = await operationsApp([], {
        access: { nowSeconds: () => clock, provider: { name: 'Mock' }, breakGlassEmail, ...access },
      });
      try {
        for (let attempt = 0; attempt < PAIR_FAILURES + 2; attempt++) {
          const refused = await app.inject({
            method: 'POST',
            url: by === 'password' ? '/api/session' : '/api/session/code/verify',
            payload: {
              email: breakGlassEmail,
              ...(by === 'password' ? { password: PASSWORD } : { code: '00000000' }),
            },
          });
          expect(refused.statusCode).toBe(status);
          expect(refused.json()).toMatchObject({ code });
        }
      } finally {
        await app.close();
      }
    },
    60_000,
  );
});

describe('the code that a password sign-in mails to verify an address (#297)', () => {
  const MAILS = VERIFICATION_MAIL_LIMITS.address.times;
  const MAILS_PER_DAY = VERIFICATION_MAIL_LIMITS.addressPerDay.times;

  it('has limits per address; beyond them it mails nothing and still leads to the code mailed before', async () => {
    await userOf('unverified', false);
    for (let attempt = 0; attempt < MAILS; attempt++) {
      const asked = await login(addr('unverified'), PASSWORD);
      expect(asked.statusCode).toBe(403);
      expect(asked.json()).toMatchObject({ code: 'EmailNotVerified' });
    }
    expect(mailsTo(addr('unverified'))).toHaveLength(MAILS);
    const code = await codeFor(appOf().access.mailer, addr('unverified'));
    // The answer that leads the web to the code step, as before; no mail (the review of pull
    // request #341: a 429 left the web no way to enter the code).
    const beyond = await login(addr('unverified'), PASSWORD);
    expect(beyond.statusCode).toBe(403);
    const answer = beyond.json<{ code: string; message: string }>();
    expect(answer.code).toBe('EmailNotVerified');
    expect(answer.message).toMatch(/no new code is mailed/);
    expect(mailsTo(addr('unverified'))).toHaveLength(MAILS);
    // No new code voided the last one: it signs in and verifies the address.
    const verified = await appOf().app.inject({
      method: 'POST',
      url: '/api/session/code/verify',
      payload: { email: addr('unverified'), code },
    });
    expect(verified.statusCode).toBe(200);
    expect(verified.json()).toMatchObject({ user: { emailVerified: true } });
  }, 60_000);

  it('has a limit per day too: beyond ten mails a day it mails none (the second review of pull request #341)', async () => {
    await userOf('daily', false);
    for (let attempt = 0; attempt < MAILS_PER_DAY; attempt++) {
      if (attempt > 0 && attempt % MAILS === 0) {
        clock += WINDOW + 1;
      }
      expect((await login(addr('daily'), PASSWORD)).json()).toMatchObject({
        code: 'EmailNotVerified',
      });
    }
    expect(mailsTo(addr('daily'))).toHaveLength(MAILS_PER_DAY);
    // A new window within the day, whose own limit would let three through.
    clock += WINDOW + 1;
    const beyond = await login(addr('daily'), PASSWORD);
    expect(beyond.statusCode).toBe(403);
    const answer = beyond.json<{ code: string; message: string }>();
    expect(answer.code).toBe('EmailNotVerified');
    expect(answer.message).toMatch(/no new code is mailed/);
    expect(mailsTo(addr('daily'))).toHaveLength(MAILS_PER_DAY);
  }, 60_000);

  it('is not refused by code requests for the address, which have counts of their own (the review of pull request #341)', async () => {
    await userOf('asked', false);
    // Ten requests in about three quarters of an hour spend the pair's requests for the day.
    const { pair, pairPerDay } = CODE_REQUEST_LIMITS;
    for (let request = 0; request < pairPerDay.times; request++) {
      if (request > 0 && request % pair.times === 0) {
        clock += WINDOW + 1;
      }
      expect((await requestCode(addr('asked'))).statusCode).toBe(202);
    }
    await mailsCome(addr('asked'), pairPerDay.times);
    clock += 3 * 60 * 60;
    expect((await requestCode(addr('asked'))).statusCode).toBe(429);
    // The user's sign-in with the password still mails a code, which verifies the address.
    const asked = await login(addr('asked'), PASSWORD);
    expect(asked.statusCode).toBe(403);
    expect(asked.json()).toMatchObject({ code: 'EmailNotVerified' });
    expect(mailsTo(addr('asked'))).toHaveLength(pairPerDay.times + 1);
    const verified = await appOf().app.inject({
      method: 'POST',
      url: '/api/session/code/verify',
      payload: { email: addr('asked'), code: latestCode(appOf().access.mailer, addr('asked')) },
    });
    expect(verified.statusCode).toBe(200);
  }, 60_000);

  it("leaves the code requests of the address alone: the user's own request after three of these mails goes (the review of pull request #341)", async () => {
    await userOf('resend', false);
    for (let attempt = 0; attempt < MAILS; attempt++) {
      expect((await login(addr('resend'), PASSWORD)).statusCode).toBe(403);
    }
    expect((await requestCode(addr('resend'))).statusCode).toBe(202);
    await mailsCome(addr('resend'), MAILS + 1);
  }, 60_000);

  it("is not refused by the client's limit of code requests, which the proven password needs not", async () => {
    await userOf('office', false);
    for (let request = 0; request < CODE_REQUEST_LIMITS.client.times; request++) {
      expect((await requestCode(addr(`nobody-${String(request)}`))).statusCode).toBe(202);
    }
    expect((await requestCode(addr('nobody-more'))).statusCode).toBe(429);
    const asked = await login(addr('office'), PASSWORD);
    expect(asked.statusCode).toBe(403);
    expect(asked.json()).toMatchObject({ code: 'EmailNotVerified' });
    expect(latestCode(appOf().access.mailer, addr('office'))).toMatch(/^\d{8}$/);
  }, 60_000);
});

// The limits of the two session paths that verify a credential or mail a code besides the sign-in
// routes (#297), over HealthyData in memory: a wrong current password at the password change
// counts as a failed sign-in of the user's address, is refused with 429 while the address is, and
// five of them end every session of the user; the code that a password sign-in mails to verify an
// address takes the per-address limits of a code request.

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { AccessError } from '../src/access/access-error.ts';
import { hashPassword } from '../src/access/password.ts';
import { issueToken } from '../src/access/session-token.ts';
import {
  CODE_REQUESTS_PER_ADDRESS,
  CODE_REQUESTS_PER_ADDRESS_PER_DAY,
  CODE_REQUESTS_PER_CLIENT,
  CODE_REQUEST_WINDOW_SECONDS,
  LOGIN_FAILURES_PER_EMAIL,
  LOGIN_RETRY_AFTER_SECONDS,
  LOGIN_WINDOW_SECONDS,
} from '../src/access/rate-limit.ts';
import { codeFor, latestCode } from './mail-codes.ts';
import { SYSTEM_ACTOR, operationsApp, type OperationsApp } from './operations-app.ts';

const PASSWORD = 'the right password of the test';
const WRONG = 'not the password at all';
let clock = 1_800_000_000;
let built: OperationsApp | undefined;
let hash: string;

function appOf(): OperationsApp & { access: NonNullable<OperationsApp['access']> } {
  if (built?.access === undefined) {
    throw new Error('the app was not built');
  }
  return built as OperationsApp & { access: NonNullable<OperationsApp['access']> };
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
    payload: { email, password, ...(bearer ? { bearer: true } : {}) },
  });

async function bearerToken(name: string): Promise<string> {
  const response = await login(addr(name), PASSWORD, true);
  expect(response.statusCode).toBe(200);
  return response.json<{ token: string }>().token;
}

const change = (token: string, currentPassword: string, newPassword = 'a new password of mine') =>
  appOf().app.inject({
    method: 'POST',
    url: '/api/session/password',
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
  it('counts as a failed sign-in of the address, and is refused with 429 before it is verified while the address is', async () => {
    await userOf('changer');
    const token = await bearerToken('changer');
    for (let attempt = 0; attempt < LOGIN_FAILURES_PER_EMAIL - 1; attempt++) {
      expect((await login(addr('changer'), WRONG)).statusCode).toBe(401);
    }
    const wrong = await change(token, WRONG);
    expect(wrong.statusCode).toBe(401);
    expect(wrong.json()).toMatchObject({ code: 'InvalidCredentials' });
    // The fifth failure of the address was the change's: the sign-in is refused now, the right
    // password too.
    const refusedLogin = await login(addr('changer'), PASSWORD);
    expect(refusedLogin.statusCode).toBe(429);
    // So is the change, before the current password is verified: the right one is refused too.
    const refused = await change(token, PASSWORD);
    expect(refused.statusCode).toBe(429);
    expect(refused.headers['retry-after']).toBe(String(LOGIN_RETRY_AFTER_SECONDS));
    expect(refused.json()).toMatchObject({ code: 'TooManyAttempts' });
    // One wrong current password ends no session.
    expect((await sessionOf(token)).statusCode).toBe(200);
    clock += LOGIN_RETRY_AFTER_SECONDS + 1;
    const changed = await change(token, PASSWORD);
    expect(changed.statusCode).toBe(200);
  }, 60_000);

  it('refuses the change while failures at the sign-in refuse the address, and ends no session for them', async () => {
    await userOf('locked');
    const token = await bearerToken('locked');
    for (let attempt = 0; attempt < LOGIN_FAILURES_PER_EMAIL; attempt++) {
      expect((await login(addr('locked'), WRONG)).statusCode).toBe(401);
    }
    const refused = await change(token, PASSWORD);
    expect(refused.statusCode).toBe(429);
    expect(refused.headers['retry-after']).toBe(String(LOGIN_RETRY_AFTER_SECONDS));
    expect((await sessionOf(token)).statusCode).toBe(200);
  }, 60_000);

  it('ends every session of the user at the fifth in fifteen minutes', async () => {
    const user = await userOf('guessed');
    const guessing = await bearerToken('guessed');
    const other = await bearerToken('guessed');
    for (let attempt = 0; attempt < LOGIN_FAILURES_PER_EMAIL - 1; attempt++) {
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
    // The user signs in again with the password once the address is no longer refused.
    expect((await login(addr('guessed'), PASSWORD)).statusCode).toBe(429);
    clock += LOGIN_RETRY_AFTER_SECONDS + 1;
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
    for (let attempt = 0; attempt < LOGIN_FAILURES_PER_EMAIL - 1; attempt++) {
      expect((await change(inside, WRONG)).json()).toMatchObject({ code: 'InvalidCredentials' });
      expect((await change(outside, WRONG)).json()).toMatchObject({ code: 'InvalidCredentials' });
    }
    clock = start + LOGIN_WINDOW_SECONDS - 1;
    expect((await change(inside, WRONG)).json()).toMatchObject({ code: 'Unauthenticated' });
    // The four failures of the other user are fifteen minutes old: they no longer count.
    clock = start + LOGIN_WINDOW_SECONDS;
    expect((await change(outside, WRONG)).json()).toMatchObject({ code: 'InvalidCredentials' });
    expect((await sessionOf(outside)).statusCode).toBe(200);
  }, 60_000);

  it('clears the cookie of a session that ends so', async () => {
    await userOf('cookied');
    const signedIn = await login(addr('cookied'), PASSWORD);
    const cookie = String(signedIn.headers['set-cookie']).split(';')[0] ?? '';
    for (let attempt = 0; attempt < LOGIN_FAILURES_PER_EMAIL; attempt++) {
      const wrong = await appOf().app.inject({
        method: 'POST',
        url: '/api/session/password',
        headers: { cookie, host: 'web.example', 'sec-fetch-site': 'same-origin' },
        payload: { currentPassword: WRONG, newPassword: 'a new password of mine' },
      });
      expect(wrong.statusCode).toBe(401);
      if (attempt === LOGIN_FAILURES_PER_EMAIL - 1) {
        expect(wrong.json()).toMatchObject({ code: 'Unauthenticated' });
        expect(String(wrong.headers['set-cookie'])).toMatch(/Max-Age=0/);
      }
    }
  }, 60_000);

  it('are counted per user apart from the sign-in: a failure there in between does not save the session', async () => {
    await userOf('interleaved');
    const token = await bearerToken('interleaved');
    for (let attempt = 0; attempt < LOGIN_FAILURES_PER_EMAIL - 1; attempt++) {
      expect((await change(token, WRONG)).json()).toMatchObject({ code: 'InvalidCredentials' });
    }
    // The fifth failure of the address is at the sign-in: it refuses the address for the minute.
    expect((await login(addr('interleaved'), WRONG)).statusCode).toBe(401);
    expect((await change(token, WRONG)).statusCode).toBe(429);
    expect((await sessionOf(token)).statusCode).toBe(200);
    clock += LOGIN_RETRY_AFTER_SECONDS + 1;
    // The fifth wrong current password within the fifteen minutes ends the sessions all the same.
    expect((await change(token, WRONG)).json()).toMatchObject({ code: 'Unauthenticated' });
    expect((await sessionOf(token)).statusCode).toBe(401);
  }, 60_000);

  it('counts the ones under way, so that parallel guesses never exceed the limit', async () => {
    await userOf('parallel');
    const token = await bearerToken('parallel');
    const attempts = await Promise.all(
      Array.from({ length: LOGIN_FAILURES_PER_EMAIL + 2 }, () => change(token, WRONG)),
    );
    const codes = attempts.map((response) => response.json<{ code: string }>().code).sort();
    expect(codes.filter((code) => code === 'TooManyAttempts')).toHaveLength(2);
    expect(codes.filter((code) => code === 'InvalidCredentials')).toHaveLength(
      LOGIN_FAILURES_PER_EMAIL - 1,
    );
    expect(codes.filter((code) => code === 'Unauthenticated')).toHaveLength(1);
  }, 60_000);

  it("counts the user's changes under way, also after a failure at the sign-in emptied the address's count (the review of pull request #341)", async () => {
    await userOf('emptied');
    const token = await bearerToken('emptied');
    for (let attempt = 0; attempt < LOGIN_FAILURES_PER_EMAIL - 1; attempt++) {
      expect((await change(token, WRONG)).json()).toMatchObject({ code: 'InvalidCredentials' });
    }
    // The fifth failure of the address, at the sign-in, refuses it for the minute and empties its
    // count; the user's count still holds four.
    expect((await login(addr('emptied'), WRONG)).statusCode).toBe(401);
    clock += LOGIN_RETRY_AFTER_SECONDS + 1;
    const attempts = await Promise.all(
      Array.from({ length: LOGIN_FAILURES_PER_EMAIL }, () => change(token, WRONG)),
    );
    const codes = attempts.map((response) => response.json<{ code: string }>().code);
    // One more is verified, the fifth, which ends the sessions; the others wait.
    expect(codes.filter((code) => code === 'Unauthenticated')).toHaveLength(1);
    expect(codes.filter((code) => code === 'TooManyAttempts')).toHaveLength(
      LOGIN_FAILURES_PER_EMAIL - 1,
    );
    expect(codes.filter((code) => code === 'InvalidCredentials')).toHaveLength(0);
  }, 60_000);

  it('refuses unverified the changes of the ended sessions that were under way while the fifth ended them (the second review of pull request #341)', async () => {
    const user = await userOf('late');
    const token = await bearerToken('late');
    const start = clock;
    for (let attempt = 0; attempt < LOGIN_FAILURES_PER_EMAIL - 1; attempt++) {
      expect((await change(token, WRONG)).json()).toMatchObject({ code: 'InvalidCredentials' });
    }
    // A failure at the sign-in empties the address's count, which would let four more through.
    expect((await login(addr('late'), WRONG)).statusCode).toBe(401);
    clock += LOGIN_RETRY_AFTER_SECONDS + 1;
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
      const late = later.map((password) => change(token, password));
      await read;
      open();
      const ended = await fifth;
      expect(ended.json()).toMatchObject({ code: 'Unauthenticated' });
      for (const refused of await Promise.all(late)) {
        expect(refused.statusCode).toBe(429);
        expect(refused.json()).toMatchObject({ code: 'TooManyAttempts' });
        // Until the oldest failure of the ended sessions' count leaves the window.
        expect(refused.headers['retry-after']).toBe(String(start + LOGIN_WINDOW_SECONDS - clock));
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
    // The password is the one before, and the refused changes left no attempt counted as under
    // way at the address, which would refuse the sign-in.
    const again = await bearerToken('late');
    // The next session's count is empty: a typo is one wrong password.
    expect((await change(again, WRONG)).json()).toMatchObject({ code: 'InvalidCredentials' });
    expect((await sessionOf(again)).statusCode).toBe(200);
  }, 60_000);

  it('leaves the failures counted when the sessions cannot be ended: no further guess is verified while they are in the window, and the next fifth tries again (the second and third reviews of pull request #341)', async () => {
    const user = await userOf('unwritten');
    const token = await bearerToken('unwritten');
    const start = clock;
    for (let attempt = 0; attempt < LOGIN_FAILURES_PER_EMAIL - 1; attempt++) {
      expect((await change(token, WRONG)).json()).toMatchObject({ code: 'InvalidCredentials' });
    }
    const store = appOf().access.store;
    const ending = vi
      .spyOn(store, 'endSessions')
      .mockRejectedValue(new AccessError('StorageUnavailable', 'HealthyData is not reachable'));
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
    // Once the address is no longer refused, the user's count, full of its failures alone,
    // refuses every change before it is verified, the right password too, until the oldest
    // failure leaves the window; each refusal ends its attempt at the address.
    clock += LOGIN_RETRY_AFTER_SECONDS + 1;
    for (let attempt = 0; attempt < LOGIN_FAILURES_PER_EMAIL; attempt++) {
      const refused = await change(token, PASSWORD);
      expect(refused.statusCode).toBe(429);
      expect(refused.json()).toMatchObject({ code: 'TooManyAttempts' });
      expect(refused.headers['retry-after']).toBe(String(start + LOGIN_WINDOW_SECONDS - clock));
    }
    // No attempt is left counted as under way at the address: the sign-in goes through.
    expect((await login(addr('unwritten'), PASSWORD)).statusCode).toBe(200);
    // Nothing records the failed write: once the failures have left the window, guesses are
    // verified again, and the one that again makes five tries the write again (the third review).
    clock = start + LOGIN_WINDOW_SECONDS;
    for (let attempt = 0; attempt < LOGIN_FAILURES_PER_EMAIL - 1; attempt++) {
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
    for (let attempt = 0; attempt < LOGIN_FAILURES_PER_EMAIL - 1; attempt++) {
      expect((await change(token, WRONG)).json()).toMatchObject({ code: 'InvalidCredentials' });
    }
    const store = appOf().access.store;
    const writes = vi
      .spyOn(store, 'setPassword')
      .mockRejectedValueOnce(new AccessError('StorageUnavailable', 'HealthyData is not reachable'));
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
    for (let attempt = 0; attempt < LOGIN_FAILURES_PER_EMAIL - 1; attempt++) {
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
      // session are refused before they are verified, although the address's count was emptied.
      const meanwhile = await Promise.all(
        Array.from({ length: LOGIN_FAILURES_PER_EMAIL }, () => change(guessing, WRONG)),
      );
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
        if (reading === LOGIN_FAILURES_PER_EMAIL) {
          allReading();
        }
        await changing;
        return credentialOf(of);
      });
      const late = Array.from({ length: LOGIN_FAILURES_PER_EMAIL }, () => change(guessing, WRONG));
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
      expect(codes.filter((code) => code === 'TooManyAttempts')).toHaveLength(
        LOGIN_FAILURES_PER_EMAIL - 1,
      );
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
    for (let attempt = 0; attempt <= LOGIN_FAILURES_PER_EMAIL; attempt++) {
      expect((await change(token, WRONG)).statusCode).toBe(500);
    }
    for (let attempt = 0; attempt <= LOGIN_FAILURES_PER_EMAIL; attempt++) {
      expect((await login(addr('corrupt'), WRONG)).statusCode).toBe(500);
    }
  }, 60_000);

  it("is no failure when it is the right one: a success clears the address's count, and the new session's count is a new one", async () => {
    await userOf('typo');
    const token = await bearerToken('typo');
    for (let attempt = 0; attempt < LOGIN_FAILURES_PER_EMAIL - 1; attempt++) {
      expect((await change(token, WRONG)).statusCode).toBe(401);
    }
    const changed = await change(token, PASSWORD, 'the next password of mine');
    expect(changed.statusCode).toBe(200);
    const next = changed.json<{ token: string }>().token;
    // Four more wrong ones neither refuse the address nor end the new session.
    for (let attempt = 0; attempt < LOGIN_FAILURES_PER_EMAIL - 1; attempt++) {
      expect((await change(next, WRONG)).json()).toMatchObject({ code: 'InvalidCredentials' });
    }
    expect((await sessionOf(next)).statusCode).toBe(200);
  }, 60_000);
});

describe('the code that a password sign-in mails to verify an address (#297)', () => {
  it('takes the per-address limits of a code request; beyond them it mails nothing and still leads to the code mailed before', async () => {
    await userOf('unverified', false);
    for (let attempt = 0; attempt < CODE_REQUESTS_PER_ADDRESS; attempt++) {
      const asked = await login(addr('unverified'), PASSWORD);
      expect(asked.statusCode).toBe(403);
      expect(asked.json()).toMatchObject({ code: 'EmailNotVerified' });
    }
    expect(mailsTo(addr('unverified'))).toHaveLength(CODE_REQUESTS_PER_ADDRESS);
    const code = await codeFor(appOf().access.mailer, addr('unverified'));
    // The answer that leads the web to the code step, as before; no mail (the review of pull
    // request #341: a 429 left the web no way to enter the code).
    const beyond = await login(addr('unverified'), PASSWORD);
    expect(beyond.statusCode).toBe(403);
    const answer = beyond.json<{ code: string; message: string }>();
    expect(answer.code).toBe('EmailNotVerified');
    expect(answer.message).toMatch(/no new code is mailed/);
    expect(mailsTo(addr('unverified'))).toHaveLength(CODE_REQUESTS_PER_ADDRESS);
    // No new code voided the last one: it signs in and verifies the address.
    const verified = await appOf().app.inject({
      method: 'POST',
      url: '/api/session/code/verify',
      payload: { email: addr('unverified'), code },
    });
    expect(verified.statusCode).toBe(200);
    expect(verified.json()).toMatchObject({ user: { emailVerified: true } });
  }, 60_000);

  it("takes the day's limit of a code request too: beyond ten mails a day it mails none (the second review of pull request #341)", async () => {
    await userOf('daily', false);
    for (let attempt = 0; attempt < CODE_REQUESTS_PER_ADDRESS_PER_DAY; attempt++) {
      if (attempt > 0 && attempt % CODE_REQUESTS_PER_ADDRESS === 0) {
        clock += CODE_REQUEST_WINDOW_SECONDS + 1;
      }
      expect((await login(addr('daily'), PASSWORD)).json()).toMatchObject({
        code: 'EmailNotVerified',
      });
    }
    expect(mailsTo(addr('daily'))).toHaveLength(CODE_REQUESTS_PER_ADDRESS_PER_DAY);
    // A new window within the day, whose own limit would let three through.
    clock += CODE_REQUEST_WINDOW_SECONDS + 1;
    const beyond = await login(addr('daily'), PASSWORD);
    expect(beyond.statusCode).toBe(403);
    const answer = beyond.json<{ code: string; message: string }>();
    expect(answer.code).toBe('EmailNotVerified');
    expect(answer.message).toMatch(/no new code is mailed/);
    expect(mailsTo(addr('daily'))).toHaveLength(CODE_REQUESTS_PER_ADDRESS_PER_DAY);
  }, 60_000);

  it("is not refused by a stranger's code requests for the address, which have a count of their own (the review of pull request #341)", async () => {
    await userOf('asked', false);
    // Ten requests in about three quarters of an hour spend the address's requests for the day.
    for (let request = 0; request < CODE_REQUESTS_PER_ADDRESS_PER_DAY; request++) {
      if (request > 0 && request % CODE_REQUESTS_PER_ADDRESS === 0) {
        clock += CODE_REQUEST_WINDOW_SECONDS + 1;
      }
      expect((await requestCode(addr('asked'))).statusCode).toBe(202);
    }
    await mailsCome(addr('asked'), CODE_REQUESTS_PER_ADDRESS_PER_DAY);
    clock += 3 * 60 * 60;
    expect((await requestCode(addr('asked'))).statusCode).toBe(429);
    // The user's sign-in with the password still mails a code, which verifies the address.
    const asked = await login(addr('asked'), PASSWORD);
    expect(asked.statusCode).toBe(403);
    expect(asked.json()).toMatchObject({ code: 'EmailNotVerified' });
    expect(mailsTo(addr('asked'))).toHaveLength(CODE_REQUESTS_PER_ADDRESS_PER_DAY + 1);
    const verified = await appOf().app.inject({
      method: 'POST',
      url: '/api/session/code/verify',
      payload: { email: addr('asked'), code: latestCode(appOf().access.mailer, addr('asked')) },
    });
    expect(verified.statusCode).toBe(200);
  }, 60_000);

  it("leaves the code requests of the address alone: the user's own request after three of these mails goes (the review of pull request #341)", async () => {
    await userOf('resend', false);
    for (let attempt = 0; attempt < CODE_REQUESTS_PER_ADDRESS; attempt++) {
      expect((await login(addr('resend'), PASSWORD)).statusCode).toBe(403);
    }
    expect((await requestCode(addr('resend'))).statusCode).toBe(202);
    await mailsCome(addr('resend'), CODE_REQUESTS_PER_ADDRESS + 1);
  }, 60_000);

  it("is not refused by the client's limit of code requests, which the proven password needs not", async () => {
    await userOf('office', false);
    for (let request = 0; request < CODE_REQUESTS_PER_CLIENT; request++) {
      expect((await requestCode(addr(`nobody-${String(request)}`))).statusCode).toBe(202);
    }
    expect((await requestCode(addr('nobody-more'))).statusCode).toBe(429);
    const asked = await login(addr('office'), PASSWORD);
    expect(asked.statusCode).toBe(403);
    expect(asked.json()).toMatchObject({ code: 'EmailNotVerified' });
    expect(latestCode(appOf().access.mailer, addr('office'))).toMatch(/^\d{6}$/);
  }, 60_000);
});

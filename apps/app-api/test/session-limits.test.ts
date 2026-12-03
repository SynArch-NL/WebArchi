// The limits of the two session paths that verify a credential or mail a code besides the sign-in
// routes (#297), over HealthyData in memory: a wrong current password at the password change
// counts as a failed sign-in of the user's address, is refused with 429 while the address is, and
// five of them end every session of the user; the code that a password sign-in mails to verify an
// address takes the per-address limits of a code request.

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { hashPassword } from '../src/access/password.ts';
import {
  CODE_REQUESTS_PER_ADDRESS,
  CODE_REQUESTS_PER_CLIENT,
  LOGIN_FAILURES_PER_EMAIL,
  LOGIN_RETRY_AFTER_SECONDS,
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
    expect((await login(addr('guessed'), PASSWORD)).statusCode).toBe(200);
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

  it('is no failure when it is the right one: a success clears the count', async () => {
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
  it('takes the per-address limits of a code request, answers 429 beyond them, and leaves the code mailed before valid', async () => {
    await userOf('unverified', false);
    for (let attempt = 0; attempt < CODE_REQUESTS_PER_ADDRESS; attempt++) {
      const asked = await login(addr('unverified'), PASSWORD);
      expect(asked.statusCode).toBe(403);
      expect(asked.json()).toMatchObject({ code: 'EmailNotVerified' });
    }
    expect(mailsTo(addr('unverified'))).toHaveLength(CODE_REQUESTS_PER_ADDRESS);
    const code = await codeFor(appOf().access.mailer, addr('unverified'));
    const refused = await login(addr('unverified'), PASSWORD);
    expect(refused.statusCode).toBe(429);
    expect(refused.json()).toMatchObject({ code: 'TooManyAttempts' });
    expect(Number(refused.headers['retry-after'])).toBeGreaterThan(0);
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

  it('shares the count of the address with the code requests', async () => {
    await userOf('asked', false);
    for (let attempt = 0; attempt < CODE_REQUESTS_PER_ADDRESS; attempt++) {
      expect((await requestCode(addr('asked'))).statusCode).toBe(202);
    }
    await codeFor(appOf().access.mailer, addr('asked'));
    const refused = await login(addr('asked'), PASSWORD);
    expect(refused.statusCode).toBe(429);
    expect(refused.json()).toMatchObject({ code: 'TooManyAttempts' });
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

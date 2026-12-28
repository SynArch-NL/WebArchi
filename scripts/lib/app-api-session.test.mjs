import { afterEach, describe, expect, it } from 'vitest';

import { SMOKE_ADMIN_EMAIL, SMOKE_ADMIN_PASSWORD } from './app-api-secrets.mjs';
import { createSession, signIn } from './app-api-session.mjs';

const APP_API = 'http://localhost:3201';

/**
 * A fetch that records its calls and answers each login with a token of its own.
 * @param {{ noUsersFirst?: number }} [options] how many logins it refuses first, as an app-api does
 *   that is still creating the first admin
 */
function fakeFetch({ noUsersFirst = 0 } = {}) {
  /** @type {{ url: string, headers: Headers, body: any }[]} */
  const calls = [];
  let logins = 0;
  let refusals = noUsersFirst;
  /** @type {typeof fetch} */
  const doFetch = async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    const body = JSON.parse(String(init?.body));
    calls.push({ url, headers: new Headers(init?.headers), body });
    if (refusals > 0) {
      refusals -= 1;
      return Response.json({ code: 'NoUsers' }, { status: 503 });
    }
    logins += 1;
    return Response.json({
      token: `v1.token${logins}`,
      user: { email: body.email },
      expiresAt: 'later',
    });
  };
  return { fetch: doFetch, calls, logins: () => logins };
}

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe('signIn', () => {
  it('signs in with the bearer form as the smoke admin by default, and waits for the first admin', async () => {
    const fake = fakeFetch({ noUsersFirst: 2 });
    const session = await signIn({ appApiUrl: APP_API, fetch: fake.fetch, retryMs: 1 });
    expect(session.token).toBe('v1.token1');
    expect(fake.calls).toHaveLength(3);
    expect(fake.calls.every((call) => call.url === `${APP_API}/api/session`)).toBe(true);
    expect(fake.calls[0]?.headers.get('content-type')).toBe('application/json');
    expect(fake.calls[0]?.body).toEqual({
      email: SMOKE_ADMIN_EMAIL,
      password: SMOKE_ADMIN_PASSWORD,
      bearer: true,
    });
  });

  it('completes a first sign-in with an unverified address by the code that codeOf reads (ADR-0017)', async () => {
    /** @type {{ url: string, body: unknown }[]} */
    const calls = [];
    /** @type {typeof fetch} */
    const doFetch = async (input, init) => {
      const url = String(input);
      calls.push({ url, body: JSON.parse(String(init?.body)) });
      return url.endsWith('/api/session/code/verify')
        ? Response.json({
            token: 'v1.coded',
            user: { email: 'role@example.org' },
            expiresAt: 'later',
          })
        : Response.json({ code: 'EmailNotVerified' }, { status: 403 });
    };
    /** @type {{ email: string, after: string }[]} */
    const asked = [];
    const session = await signIn({
      appApiUrl: APP_API,
      email: 'role@example.org',
      password: 'a role password',
      fetch: doFetch,
      codeOf: async (email, after) => {
        asked.push({ email, after: typeof after });
        return '135790';
      },
    });
    expect(session.token).toBe('v1.coded');
    expect(asked).toEqual([{ email: 'role@example.org', after: 'number' }]);
    expect(calls[1]).toEqual({
      url: `${APP_API}/api/session/code/verify`,
      body: { email: 'role@example.org', code: '135790', bearer: true },
    });
    // Without codeOf, the refusal is an error.
    await expect(
      signIn({ appApiUrl: APP_API, email: 'role@example.org', password: 'x', fetch: doFetch }),
    ).rejects.toThrow(/HTTP 403 EmailNotVerified/);
  });

  it('has no fetch of its own, so that nobody signs in through the global one by accident (#322)', async () => {
    const fake = fakeFetch();
    globalThis.fetch = fake.fetch;
    const options = /** @type {any} */ ({ appApiUrl: APP_API, retryMs: 1 });
    await expect(signIn(options)).rejects.toThrow(TypeError);
    expect(fake.calls).toEqual([]);
  });

  it('gives up on NoUsers after the wait, and refuses any other answer', async () => {
    const fake = fakeFetch({ noUsersFirst: 99 });
    await expect(
      signIn({ appApiUrl: APP_API, fetch: fake.fetch, waitForUsersMs: 0, retryMs: 1 }),
    ).rejects.toThrow(/HTTP 503 NoUsers/);
    const wrong = async () => Response.json({ code: 'InvalidCredentials' }, { status: 401 });
    await expect(signIn({ appApiUrl: APP_API, fetch: wrong })).rejects.toThrow(
      /HTTP 401 InvalidCredentials/,
    );
  });
});

describe('createSession', () => {
  it('signs in at the first call that needs it, once, and again when it is renewed', async () => {
    const fake = fakeFetch();
    const session = createSession({ appApiUrl: APP_API, fetch: fake.fetch });
    expect(fake.logins()).toBe(0);
    const [first, second] = await Promise.all([session.current(), session.current()]);
    expect([first.token, second.token]).toEqual(['v1.token1', 'v1.token1']);
    expect((await session.renew()).token).toBe('v1.token2');
    expect((await session.current()).token).toBe('v1.token2');
    expect(fake.logins()).toBe(2);
    expect(globalThis.fetch).toBe(originalFetch);
  });
});

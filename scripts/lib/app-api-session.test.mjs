import { afterEach, describe, expect, it } from 'vitest';

import { SMOKE_ADMIN_EMAIL, SMOKE_ADMIN_PASSWORD } from './app-api-secrets.mjs';
import {
  ANONYMOUS_HEADER,
  anonymous,
  createSession,
  installSession,
  signIn,
} from './app-api-session.mjs';

const APP_API = 'http://localhost:3201';
const WEB = 'https://localhost:5274';

/** A fetch that records its calls and answers the login with a token per call, then 200. */
function fakeFetch({ noUsersFirst = 0 } = {}) {
  const calls = [];
  let logins = 0;
  let refusals = noUsersFirst;
  const doFetch = async (input, init = {}) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const headers = new Headers(
      init.headers ?? (input instanceof Request ? input.headers : undefined),
    );
    calls.push({
      url,
      method: init.method ?? (input instanceof Request ? input.method : 'GET'),
      headers: Object.fromEntries(headers),
      body: init.body,
    });
    if (url.endsWith('/api/session') && init.method === 'POST' && init.body !== '{}') {
      if (refusals > 0) {
        refusals -= 1;
        return Response.json({ code: 'NoUsers' }, { status: 503 });
      }
      logins += 1;
      const body = JSON.parse(init.body);
      return Response.json({
        token: `v1.token${logins}`,
        user: { email: body.email },
        expiresAt: 'later',
      });
    }
    return Response.json({ ok: true });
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
    expect(fake.calls[0].headers['content-type']).toBe('application/json');
    expect(JSON.parse(fake.calls[0].body)).toEqual({
      email: SMOKE_ADMIN_EMAIL,
      password: SMOKE_ADMIN_PASSWORD,
      bearer: true,
    });
  });

  it('completes a first sign-in with an unverified address by the code that codeOf reads (ADR-0017)', async () => {
    const calls = [];
    const doFetch = async (url, init) => {
      calls.push({ url, body: JSON.parse(init.body) });
      return url.endsWith('/api/session/code/verify')
        ? Response.json({
            token: 'v1.coded',
            user: { email: 'role@example.org' },
            expiresAt: 'later',
          })
        : Response.json({ code: 'EmailNotVerified' }, { status: 403 });
    };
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
    await expect(signIn({ appApiUrl: APP_API, retryMs: 1 })).rejects.toThrow(TypeError);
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

describe('installSession', () => {
  it('signs the calls to the app-api and to the web’s /api at the first call, once', async () => {
    const fake = fakeFetch();
    const handle = installSession({ appApiUrl: APP_API, webUrl: WEB, fetch: fake.fetch });
    await fetch(`${APP_API}/api/models`);
    await fetch(new URL(`${WEB}/api/models/x/image?path=a.png`), {
      headers: { accept: 'image/png' },
    });
    await fetch(new Request(`${APP_API}/api/models`, { method: 'POST', body: '{}' }));
    expect(fake.logins()).toBe(1);
    const signed = fake.calls.filter((call) => call.headers.authorization === 'Bearer v1.token1');
    expect(signed.map((call) => call.url)).toEqual([
      `${APP_API}/api/models`,
      `${WEB}/api/models/x/image?path=a.png`,
      `${APP_API}/api/models`,
    ]);
    expect(signed[1].headers.accept).toBe('image/png');
    expect((await handle.current()).token).toBe('v1.token1');
  });

  it('leaves the login, a call with its own credential, an anonymous call, and another host alone', async () => {
    const fake = fakeFetch();
    installSession({ appApiUrl: APP_API, fetch: fake.fetch });
    await fetch(`${APP_API}/api/session`, { method: 'POST', body: '{}' });
    await fetch(`${APP_API}/api/session`, { headers: { authorization: 'Bearer mine' } });
    await fetch(`${APP_API}/api/session`, { method: 'DELETE', headers: { cookie: 'a=b' } });
    await fetch(`${APP_API}/api/models`, anonymous({ headers: { accept: 'application/json' } }));
    await fetch('https://localhost:3011/health');
    expect(fake.logins()).toBe(0);
    expect(fake.calls[0].body).toBe('{}');
    expect(fake.calls.map((call) => call.headers.authorization)).toEqual([
      undefined,
      'Bearer mine',
      undefined,
      undefined,
      undefined,
    ]);
    expect(fake.calls[3].headers[ANONYMOUS_HEADER]).toBeUndefined();
    expect(fake.calls[3].headers.accept).toBe('application/json');
  });

  it('renews the session on request and restores fetch on uninstall', async () => {
    const fake = fakeFetch();
    const handle = installSession({ appApiUrl: APP_API, fetch: fake.fetch });
    await fetch(`${APP_API}/api/models`);
    await handle.renew();
    await fetch(`${APP_API}/api/models`);
    expect(fake.logins()).toBe(2);
    expect(fake.calls.at(-1).headers.authorization).toBe('Bearer v1.token2');
    handle.uninstall();
    expect(globalThis.fetch).toBe(originalFetch);
  });
});

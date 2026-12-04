// A state of the sign-in through the provider is spent by its first callback (iteration 20b;
// issue #323), shown for that reason alone: the second callback of the test comes with a code of
// its own that the provider would exchange, for the same state, nonce, and PKCE challenge, so
// that nothing but the spent state refuses it. A code that was exchanged already is refused by
// the provider, which shows nothing of the app-api's own check. Against the mock provider in
// process.

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { startMockProvider, type StartedMockProvider } from '@webarchi/oidc-mock';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { bootstrapAccess } from '../src/access/bootstrap.ts';
import { SYSTEM_ACTOR, operationsApp, type OperationsApp } from './operations-app.ts';

const CLIENT_ID = 'webarchi-test';
const CLIENT_SECRET = 'the client secret';
const WEB = 'https://web.test';
const SUBJECT = 'sub-noor';
const STATE_COOKIE = 'webarchi_session_test_oidc';
const SESSION_COOKIE = 'webarchi_session_test';
const silentLog = { info: () => undefined, warn: () => undefined, error: () => undefined };

type App = OperationsApp & { access: NonNullable<OperationsApp['access']> };

let mock: StartedMockProvider;
let dir: string;

/** An app with the provider and a user who holds the identity of {@link SUBJECT}. */
async function appWithLinkedUser(): Promise<{ app: App; userId: string }> {
  const built = await operationsApp([], {
    access: {
      oidc: {
        issuer: mock.url,
        discoveryUrl: `${mock.url}/.well-known/openid-configuration`,
        clientId: CLIENT_ID,
        clientSecret: CLIENT_SECRET,
        provision: 'none',
        publicWebUrl: WEB,
      },
    },
  });
  if (built.access === undefined) {
    throw new Error('no access');
  }
  await bootstrapAccess({
    store: built.access.store,
    grants: built.access.grants,
    systemActor: SYSTEM_ACTOR,
    passwordFile: join(dir, 'admin-password'),
    email: 'admin@example.org',
    reset: false,
    mustChangePassword: false,
    log: silentLog,
  });
  const user = await built.access.store.createUser(
    { email: 'noor@example.org', displayName: 'Noor', level: 'user', mustChangePassword: false },
    SYSTEM_ACTOR,
  );
  await built.access.store.linkIdentity(
    user.id,
    { issuer: mock.url, subject: SUBJECT },
    SYSTEM_ACTOR,
  );
  return { app: built as App, userId: user.id };
}

/** The cookies that a response sets, by name. */
function cookiesOf(headers: Record<string, unknown>): Map<string, string> {
  const raw = headers['set-cookie'] as string | string[] | undefined;
  const list = Array.isArray(raw) ? raw : raw === undefined ? [] : [raw];
  const cookies = new Map<string, string>();
  for (const header of list) {
    const pair = header.split(';')[0] ?? '';
    const separator = pair.indexOf('=');
    if (separator > 0) {
      cookies.set(pair.slice(0, separator), pair.slice(separator + 1));
    }
  }
  return cookies;
}

/** Starts a sign-in: where the browser goes at the provider, and the state cookie's value. */
async function start(app: App): Promise<{ location: URL; stateCookie: string }> {
  const response = await app.app.inject({ method: 'GET', url: '/api/session/oidc/start' });
  expect(response.statusCode).toBe(303);
  const stateCookie = cookiesOf(response.headers).get(STATE_COOKIE);
  if (stateCookie === undefined) {
    throw new Error('the start set no state cookie');
  }
  return { location: new URL(response.headers.location ?? ''), stateCookie };
}

/** The browser at the provider with the authorization request: the query of the way back. */
async function authorize(location: URL): Promise<string> {
  const asked = new URL(location);
  asked.searchParams.set('sub', SUBJECT);
  const response = await fetch(asked, { redirect: 'manual' });
  expect(response.status).toBe(302);
  return new URL(response.headers.get('location') ?? '').search;
}

function callback(app: App, search: string, stateCookie: string) {
  return app.app.inject({
    method: 'GET',
    url: `/api/session/oidc/callback${search}`,
    headers: { cookie: `${STATE_COOKIE}=${stateCookie}` },
  });
}

const codeOf = (search: string) => new URLSearchParams(search).get('code');
const stateOf = (search: string) => new URLSearchParams(search).get('state');

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'webarchi-oidc-spent-'));
  writeFileSync(join(dir, 'admin-password'), 'the admin password\n');
  mock = await startMockProvider({ clients: { [CLIENT_ID]: CLIENT_SECRET } });
});

afterAll(async () => {
  await mock.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('a state of the sign-in through the provider (issue #323)', { timeout: 30_000 }, () => {
  it('is spent by its first callback: a second code for the same state signs nobody in', async () => {
    const { app } = await appWithLinkedUser();
    try {
      const { location, stateCookie } = await start(app);
      // The same authorization request twice, as a kept address at the provider gives: two codes
      // for one state, nonce, and challenge, each of which the provider exchanges once.
      const first = await authorize(location);
      const second = await authorize(location);
      expect(codeOf(second)).not.toBe(codeOf(first));
      expect(stateOf(second)).toBe(stateOf(first));

      const signedIn = await callback(app, first, stateCookie);
      expect(signedIn.headers.location).toBe(`${WEB}/#/`);
      expect(cookiesOf(signedIn.headers).get(SESSION_COOKIE)).toMatch(/^v1\./);

      // The kept cookie with the code that was never exchanged: refused for its state alone.
      const exchanged = mock.issued();
      const replayed = await callback(app, second, stateCookie);
      expect(replayed.statusCode).toBe(303);
      expect(replayed.headers.location).toBe(`${WEB}/#/?sso=failed`);
      expect(cookiesOf(replayed.headers).get(SESSION_COOKIE)).toBeUndefined();
      expect(cookiesOf(replayed.headers).get(STATE_COOKIE)).toBe('');
      expect(mock.issued()).toBe(exchanged);
    } finally {
      await app.app.close();
    }
  });

  it('is what refuses it: the second code signs in when it comes first', async () => {
    // The control of the test above: the provider does exchange the second code of a request, so
    // the refusal there is the app-api's, and the first code is refused after it in its turn.
    const { app } = await appWithLinkedUser();
    try {
      const { location, stateCookie } = await start(app);
      const first = await authorize(location);
      const second = await authorize(location);
      const signedIn = await callback(app, second, stateCookie);
      expect(signedIn.headers.location).toBe(`${WEB}/#/`);
      expect(cookiesOf(signedIn.headers).get(SESSION_COOKIE)).toMatch(/^v1\./);
      const replayed = await callback(app, first, stateCookie);
      expect(replayed.headers.location).toBe(`${WEB}/#/?sso=failed`);
      expect(cookiesOf(replayed.headers).get(SESSION_COOKIE)).toBeUndefined();
    } finally {
      await app.app.close();
    }
  });

  it('is spent in its own app only, and another state is not', async () => {
    const { app } = await appWithLinkedUser();
    try {
      const one = await start(app);
      const other = await start(app);
      expect(stateOf(await authorize(one.location))).not.toBe(
        stateOf(await authorize(other.location)),
      );
      const first = await callback(app, await authorize(one.location), one.stateCookie);
      expect(first.headers.location).toBe(`${WEB}/#/`);
      // Another sign-in under way is not spent by it.
      const second = await callback(app, await authorize(other.location), other.stateCookie);
      expect(second.headers.location).toBe(`${WEB}/#/`);
      expect(cookiesOf(second.headers).get(SESSION_COOKIE)).toMatch(/^v1\./);
    } finally {
      await app.app.close();
    }
  });

  it('is not spent by a callback that the provider refused, nor by one with another state', async () => {
    // What comes back before the state is spent leaves the sign-in under way as it was: a
    // cross-site request with a made-up state, on which the cookie travels too, ends nothing.
    const { app } = await appWithLinkedUser();
    try {
      const { location, stateCookie } = await start(app);
      const back = await authorize(location);
      const forged = await callback(app, '?code=made-up&state=made-up', stateCookie);
      expect(forged.headers.location).toBe(`${WEB}/#/?sso=failed`);
      expect(cookiesOf(forged.headers).has(STATE_COOKIE)).toBe(false);
      const signedIn = await callback(app, back, stateCookie);
      expect(signedIn.headers.location).toBe(`${WEB}/#/`);
      expect(cookiesOf(signedIn.headers).get(SESSION_COOKIE)).toMatch(/^v1\./);
    } finally {
      await app.app.close();
    }
  });
});

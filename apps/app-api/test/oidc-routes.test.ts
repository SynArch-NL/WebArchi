// The sign-in through the provider (iteration 20b, workset O2) against the mock provider in
// process: the start sends the browser to the provider with PKCE and keeps the state in a cookie;
// the callback exchanges the code, verifies the token, and issues the session of a linked user,
// returning to the route the sign-in started from; a wrong state or nonce, a missing cookie, and
// a provider's refusal return to the sign-in screen with ?sso=failed; an identity that no user
// holds is kept for an admin (none), or provisioned (user, disabled); a disabled user is refused.

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { startMockProvider, type StartedMockProvider } from '@webarchi/oidc-mock';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { bootstrapAccess } from '../src/access/bootstrap.ts';
import type { OidcProvision } from '../src/config.ts';
import { STARTS_PER_CLIENT } from '../src/routes/oidc.ts';
import { SYSTEM_ACTOR, operationsApp, type OperationsApp } from './operations-app.ts';

const ADMIN_PASSWORD = 'the admin password';
const ADMIN_EMAIL = 'admin@example.org';
const CLIENT_ID = 'webarchi-test';
const CLIENT_SECRET = 'the client secret';
const WEB = 'https://web.test';
const silentLog = { info: () => undefined, warn: () => undefined, error: () => undefined };

let mock: StartedMockProvider;
let dir: string;

async function appWith(provision: OidcProvision): Promise<OperationsApp> {
  const built = await operationsApp([], {
    access: {
      oidc: {
        issuer: mock.url,
        discoveryUrl: `${mock.url}/.well-known/openid-configuration`,
        clientId: CLIENT_ID,
        clientSecret: CLIENT_SECRET,
        provision,
        publicWebUrl: WEB,
      },
    },
  });
  await bootstrapAccess({
    store: built.access.store,
    grants: built.access.grants,
    systemActor: SYSTEM_ACTOR,
    passwordFile: join(dir, 'admin-password'),
    email: ADMIN_EMAIL,
    reset: false,
    mustChangePassword: false,
    log: silentLog,
  });
  return built;
}

/** The cookies of a response, by name, as the browser would keep them. */
function cookiesOf(headers: Record<string, unknown>): Map<string, string> {
  const raw = headers['set-cookie'] as string | string[] | undefined;
  const list = Array.isArray(raw) ? raw : raw === undefined ? [] : [raw];
  const cookies = new Map<string, string>();
  for (const header of list) {
    const [pair] = header.split(';');
    const separator = pair?.indexOf('=') ?? -1;
    if (pair !== undefined && separator > 0) {
      cookies.set(pair.slice(0, separator), pair.slice(separator + 1));
    }
  }
  return cookies;
}

const cookieHeader = (cookies: Map<string, string>) =>
  [...cookies].map(([name, value]) => `${name}=${value}`).join('; ');

/** Starts a sign-in: the provider's address to send the browser to, and the state cookie. */
async function start(app: OperationsApp, returnTo?: string, remoteAddress = '127.0.0.1') {
  const response = await app.app.inject({
    method: 'GET',
    remoteAddress,
    url: `/api/session/oidc/start${returnTo === undefined ? '' : `?return=${encodeURIComponent(returnTo)}`}`,
  });
  expect(response.statusCode).toBe(303);
  const location = new URL(response.headers.location ?? '');
  const cookies = cookiesOf(response.headers);
  return { location, cookies };
}

/** The browser at the provider: asserts the subject and claims, and gets sent to the callback. */
async function authorize(
  location: URL,
  assertion: Record<string, string>,
): Promise<{ search: string }> {
  for (const [key, value] of Object.entries(assertion)) {
    location.searchParams.set(key, value);
  }
  const response = await fetch(location, { redirect: 'manual' });
  expect(response.status).toBe(302);
  const back = new URL(response.headers.get('location') ?? '');
  expect(back.origin + back.pathname).toBe(`${WEB}/api/session/oidc/callback`);
  return { search: back.search };
}

async function callback(
  app: OperationsApp,
  search: string,
  cookies: Map<string, string>,
  remoteAddress = '127.0.0.1',
) {
  return app.app.inject({
    method: 'GET',
    remoteAddress,
    url: `/api/session/oidc/callback${search}`,
    headers: { cookie: cookieHeader(cookies) },
  });
}

/** Addresses of one IPv6 connection's networks, all of which are one client to the limits (#296). */
const inOneNetwork = (count: number) => `2001:db8:1:${count.toString(16)}::1`;

/** The whole way for a subject: the start, the provider, and the callback. */
async function signInAs(app: OperationsApp, assertion: Record<string, string>, returnTo?: string) {
  const { location, cookies } = await start(app, returnTo);
  const { search } = await authorize(location, assertion);
  return callback(app, search, cookies);
}

async function adminToken(app: OperationsApp): Promise<string> {
  const response = await app.app.inject({
    method: 'POST',
    url: '/api/session',
    payload: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD, bearer: true },
  });
  expect(response.statusCode).toBe(200);
  return response.json<{ token: string }>().token;
}

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'webarchi-oidc-'));
  writeFileSync(join(dir, 'admin-password'), `${ADMIN_PASSWORD}\n`);
  mock = await startMockProvider({ clients: { [CLIENT_ID]: CLIENT_SECRET } });
});

afterAll(async () => {
  await mock.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('the sign-in through the provider', { timeout: 30_000 }, () => {
  it('sends the browser to the provider with PKCE and a state cookie, and signs a linked user in on the way back', async () => {
    const app = await appWith('none');
    try {
      const user = await app.access.store.createUser(
        { email: 'kim@example.org', displayName: 'Kim', level: 'user', mustChangePassword: false },
        SYSTEM_ACTOR,
      );
      await app.access.store.linkIdentity(
        user.id,
        { issuer: mock.url, subject: 'sub-kim' },
        SYSTEM_ACTOR,
      );
      const { location, cookies } = await start(app, '#/models/m1');
      expect(location.origin + location.pathname).toBe(`${mock.url}/authorize`);
      expect(location.searchParams.get('client_id')).toBe(CLIENT_ID);
      expect(location.searchParams.get('redirect_uri')).toBe(`${WEB}/api/session/oidc/callback`);
      expect(location.searchParams.get('code_challenge_method')).toBe('S256');
      expect(location.searchParams.get('scope')).toBe('openid profile email');
      expect(cookies.get('webarchi_session_test_oidc')).toBeDefined();
      const { search } = await authorize(location, { sub: 'sub-kim' });
      const response = await callback(app, search, cookies);
      expect(response.statusCode).toBe(303);
      expect(response.headers.location).toBe(`${WEB}/#/models/m1`);
      const after = cookiesOf(response.headers);
      expect(after.get('webarchi_session_test_oidc')).toBe('');
      const session = after.get('webarchi_session_test');
      expect(session).toBeDefined();
      const me = await app.app.inject({
        method: 'GET',
        url: '/api/session',
        headers: { cookie: `webarchi_session_test=${session ?? ''}` },
      });
      expect(me.statusCode).toBe(200);
      expect(me.json()).toMatchObject({
        user: { id: user.id, hasPassword: false, signedInWith: 'provider' },
      });
      // A route that is not the web's returns to the library.
      const elsewhere = await signInAs(app, { sub: 'sub-kim' }, 'https://evil.example/');
      expect(elsewhere.headers.location).toBe(`${WEB}/#/`);
    } finally {
      await app.app.close();
    }
  });

  it('returns to the sign-in screen with ?sso=failed on a wrong state, a wrong nonce, a missing cookie, or a refusal', async () => {
    const app = await appWith('none');
    try {
      const user = await app.access.store.createUser(
        {
          email: 'mila@example.org',
          displayName: 'Mila',
          level: 'user',
          mustChangePassword: false,
        },
        SYSTEM_ACTOR,
      );
      await app.access.store.linkIdentity(
        user.id,
        { issuer: mock.url, subject: 'sub-mila' },
        SYSTEM_ACTOR,
      );
      const failed = `${WEB}/#/?sso=failed`;
      // A wrong state: refused before anything is spent or cleared, so that a cross-site request
      // with a made-up state cannot end the sign-in under way; the provider's own return still
      // signs in.
      let flow = await start(app);
      let back = await authorize(flow.location, { sub: 'sub-mila' });
      const tampered = new URLSearchParams(back.search);
      tampered.set('state', 'another');
      let response = await callback(app, `?${tampered.toString()}`, flow.cookies);
      expect(response.statusCode).toBe(303);
      expect(response.headers.location).toBe(failed);
      expect(response.headers['set-cookie']).toBeUndefined();
      const genuine = await callback(app, back.search, flow.cookies);
      expect(genuine.headers.location).toBe(`${WEB}/#/`);
      expect(cookiesOf(genuine.headers).get('webarchi_session_test')).toBeDefined();
      // A token with another nonce than the request's.
      flow = await start(app);
      back = await authorize(flow.location, { sub: 'sub-mila', nonce_override: 'other' });
      response = await callback(app, back.search, flow.cookies);
      expect(response.headers.location).toBe(failed);
      // No cookie: the browser lost it, or the callback was not asked for.
      flow = await start(app);
      back = await authorize(flow.location, { sub: 'sub-mila' });
      response = await callback(app, back.search, new Map());
      expect(response.headers.location).toBe(failed);
      // The provider refused, with the request's state as OAuth 2.0 has it answer.
      flow = await start(app);
      const refusedState = new URL(flow.location).searchParams.get('state') ?? '';
      response = await callback(
        app,
        `?error=access_denied&error_description=no&state=${encodeURIComponent(refusedState)}`,
        flow.cookies,
      );
      expect(response.headers.location).toBe(failed);
      expect(cookiesOf(response.headers).get('webarchi_session_test')).toBeUndefined();
    } finally {
      await app.app.close();
    }
  });

  it('keeps an identity that no user holds for an admin, who links it away, and refuses a disabled user', async () => {
    const app = await appWith('none');
    try {
      const response = await signInAs(app, {
        sub: 'sub-new',
        email: 'new@example.org',
        // The attempt keeps the name claim on one line, as the user made from it stores it (#168).
        name: ' New\nOne ',
        email_verified: 'true',
      });
      expect(response.statusCode).toBe(303);
      expect(response.headers.location).toBe(`${WEB}/#/?sso=unlinked`);
      const admin = await adminToken(app);
      const attempts = await app.app.inject({
        method: 'GET',
        url: '/api/session/oidc/attempts',
        headers: { authorization: `Bearer ${admin}` },
      });
      expect(attempts.statusCode).toBe(200);
      expect(attempts.json()).toMatchObject({
        items: [
          {
            issuer: mock.url,
            subject: 'sub-new',
            email: 'new@example.org',
            name: 'New One',
            emailVerified: true,
          },
        ],
      });
      // The admin creates the user from the attempt and links it; the attempt leaves the list.
      const created = await app.app.inject({
        method: 'POST',
        url: '/api/users',
        headers: { authorization: `Bearer ${admin}` },
        payload: { email: 'new@example.org', displayName: 'New One', level: 'user' },
      });
      expect(created.statusCode).toBe(201);
      const user = created.json<{ user: { id: string } }>().user;
      const linked = await app.app.inject({
        method: 'POST',
        url: `/api/users/${user.id}/identities`,
        headers: { authorization: `Bearer ${admin}` },
        payload: { issuer: mock.url, subject: 'sub-new' },
      });
      expect(linked.statusCode).toBe(201);
      const after = await app.app.inject({
        method: 'GET',
        url: '/api/session/oidc/attempts',
        headers: { authorization: `Bearer ${admin}` },
      });
      expect(after.json()).toEqual({ items: [] });
      const signedIn = await signInAs(app, { sub: 'sub-new' }, '#/');
      expect(signedIn.headers.location).toBe(`${WEB}/#/`);
      expect(cookiesOf(signedIn.headers).get('webarchi_session_test')).toBeDefined();
      // Disabled: refused with the reason.
      await app.access.store.setEnabled(user.id, false, SYSTEM_ACTOR);
      const disabled = await signInAs(app, { sub: 'sub-new' });
      expect(disabled.headers.location).toBe(`${WEB}/#/?sso=disabled`);
      // The attempts are the admin's.
      const asUser = await app.app.inject({ method: 'GET', url: '/api/session/oidc/attempts' });
      expect(asUser.statusCode).toBe(401);
    } finally {
      await app.app.close();
    }
  });

  it('provisions a user under user, verified only when the token says so, and keeps one whose address is in use or missing', async () => {
    const app = await appWith('user');
    try {
      // An attempt kept earlier for the identity (under none, or without an address) is settled
      // by the provisioning: the admin no longer sees it.
      app.access.attempts.record(
        { issuer: mock.url, subject: 'sub-v', email: 'verified@example.org' },
        Math.floor(Date.now() / 1000),
      );
      const verified = await signInAs(app, {
        sub: 'sub-v',
        email: 'Verified@Example.org',
        // A name claim is stored on one line, as every display name is (#168).
        name: ' Verified\n User ',
        email_verified: 'true',
      });
      expect(verified.headers.location).toBe(`${WEB}/#/`);
      const session = cookiesOf(verified.headers).get('webarchi_session_test') ?? '';
      const me = await app.app.inject({
        method: 'GET',
        url: '/api/session',
        headers: { cookie: `webarchi_session_test=${session}` },
      });
      expect(me.json()).toMatchObject({
        user: {
          email: 'verified@example.org',
          emailVerified: true,
          displayName: 'Verified User',
          level: 'user',
        },
      });
      const stored = await app.access.store.userByEmail('verified@example.org');
      expect(stored?.createdBy).toBe(SYSTEM_ACTOR);
      expect(
        app.access.attempts.list(Math.floor(Date.now() / 1000)).map((each) => each.subject),
      ).not.toContain('sub-v');
      expect(
        (await app.access.store.identitiesOf(stored?.id ?? '')).map((each) => each.subject),
      ).toEqual(['sub-v']);
      // Unverified when the token does not say, and when the address is preferred_username, for
      // which email_verified vouches nothing.
      const unverified = await signInAs(app, {
        sub: 'sub-u',
        preferred_username: 'u@example.org',
        email_verified: 'true',
        // A name without a visible character is none: the address stands in for it.
        name: '\u200B',
      });
      expect(unverified.headers.location).toBe(`${WEB}/#/`);
      const provisioned = await app.access.store.userByEmail('u@example.org');
      expect(provisioned?.emailVerifiedAt).toBeUndefined();
      expect(provisioned?.displayName).toBe('u@example.org');
      // An address in use, or none: kept for an admin, nothing linked.
      const inUse = await signInAs(app, {
        sub: 'sub-admin',
        email: ADMIN_EMAIL,
        email_verified: 'true',
        // A name claim without a visible character is no name for the attempt either (#168).
        name: '\u200B',
      });
      expect(inUse.headers.location).toBe(`${WEB}/#/?sso=unlinked`);
      const none = await signInAs(app, { sub: 'sub-none', name: 'No Address' });
      expect(none.headers.location).toBe(`${WEB}/#/?sso=unlinked`);
      // An attempt names the address the token gave, verified only when it was the email claim.
      const admin = await adminToken(app);
      const attempts = await app.app.inject({
        method: 'GET',
        url: '/api/session/oidc/attempts',
        headers: { authorization: `Bearer ${admin}` },
      });
      const bySubject = new Map(
        attempts
          .json<{
            items: { subject: string; email?: string; emailVerified?: boolean; name?: string }[];
          }>()
          .items.map((each) => [each.subject, each]),
      );
      expect(bySubject.get('sub-admin')).toMatchObject({ email: ADMIN_EMAIL, emailVerified: true });
      expect(bySubject.get('sub-admin')).not.toHaveProperty('name');
      expect(bySubject.get('sub-none')?.name).toBe('No Address');
      expect(bySubject.get('sub-none')?.email).toBeUndefined();
      expect(
        app.access.attempts
          .list(Math.floor(Date.now() / 1000))
          .map((each) => each.subject)
          .sort(),
      ).toEqual(['sub-admin', 'sub-none']);
      expect(await app.access.store.userByIdentity(mock.url, 'sub-admin')).toBeUndefined();
    } finally {
      await app.app.close();
    }
  });

  it('refuses a token of another issuer or audience, an expired one, and a replayed state', async () => {
    const app = await appWith('none');
    try {
      const user = await app.access.store.createUser(
        {
          email: 'noor@example.org',
          displayName: 'Noor',
          level: 'user',
          mustChangePassword: false,
        },
        SYSTEM_ACTOR,
      );
      await app.access.store.linkIdentity(
        user.id,
        { issuer: mock.url, subject: 'sub-noor' },
        SYSTEM_ACTOR,
      );
      const failed = `${WEB}/#/?sso=failed`;
      for (const override of [
        { issuer_override: 'https://other.example' },
        { audience_override: 'another-client' },
        { expires_in_override: '-600' },
      ]) {
        const response = await signInAs(app, { sub: 'sub-noor', ...override });
        expect(response.headers.location, JSON.stringify(override)).toBe(failed);
        expect(cookiesOf(response.headers).get('webarchi_session_test')).toBeUndefined();
      }
      // The client's metadata survives those refusals: the next start still goes to the provider.
      const flow = await start(app);
      const back = await authorize(flow.location, { sub: 'sub-noor' });
      const first = await callback(app, back.search, flow.cookies);
      expect(first.headers.location).toBe(`${WEB}/#/`);
      // The same cookie and query a second time: the state is spent.
      const again = await callback(app, back.search, flow.cookies);
      expect(again.headers.location).toBe(failed);
    } finally {
      await app.app.close();
    }
  });

  it('answers 503 while the discovery fails, and keeps the metadata it has when the provider goes away', async () => {
    const unreachable = await operationsApp([], {
      access: {
        oidc: {
          issuer: 'http://127.0.0.1:9',
          discoveryUrl: 'http://127.0.0.1:9/.well-known/openid-configuration',
          clientId: CLIENT_ID,
          clientSecret: CLIENT_SECRET,
          publicWebUrl: WEB,
        },
      },
    });
    try {
      const response = await unreachable.app.inject({
        method: 'GET',
        url: '/api/session/oidc/start',
      });
      expect(response.statusCode).toBe(503);
      expect(response.json()).toMatchObject({ code: 'ProviderUnavailable' });
    } finally {
      await unreachable.app.close();
    }
    // A provider that answered once and then goes away: the start still works from the metadata
    // in hand, and the callback fails on the exchange alone.
    const passing = await startMockProvider({ clients: { [CLIENT_ID]: CLIENT_SECRET } });
    const app = await operationsApp([], {
      access: {
        oidc: {
          issuer: passing.url,
          discoveryUrl: `${passing.url}/.well-known/openid-configuration`,
          clientId: CLIENT_ID,
          clientSecret: CLIENT_SECRET,
          publicWebUrl: WEB,
        },
      },
    });
    try {
      const flow = await app.app.inject({ method: 'GET', url: '/api/session/oidc/start' });
      expect(flow.statusCode).toBe(303);
      const location = new URL(flow.headers.location ?? '');
      location.searchParams.set('sub', 'sub-gone');
      const sent = await fetch(location, { redirect: 'manual' });
      const back = new URL(sent.headers.get('location') ?? '');
      await passing.close();
      const response = await app.app.inject({
        method: 'GET',
        url: `/api/session/oidc/callback${back.search}`,
        headers: { cookie: cookieHeader(cookiesOf(flow.headers)) },
      });
      expect(response.headers.location).toBe(`${WEB}/#/?sso=failed`);
      const next = await app.app.inject({ method: 'GET', url: '/api/session/oidc/start' });
      expect(next.statusCode).toBe(303);
    } finally {
      await app.app.close();
    }
  });

  it('provisions a disabled user under disabled, in one change', async () => {
    const app = await appWith('disabled');
    try {
      // Disabled from the start: nothing enables and then disables it.
      const store = app.access.store as { setEnabled: typeof app.access.store.setEnabled };
      store.setEnabled = () => Promise.reject(new Error('a user is never disabled afterwards'));
      const response = await signInAs(app, { sub: 'sub-d', email: 'd@example.org', name: 'D' });
      expect(response.headers.location).toBe(`${WEB}/#/?sso=disabled`);
      const user = await app.access.store.userByEmail('d@example.org');
      expect(user?.enabled).toBe(false);
      expect((await app.access.store.userByIdentity(mock.url, 'sub-d'))?.user.id).toBe(user?.id);
    } finally {
      await app.app.close();
    }
  });

  it('limits the callbacks per client address, counting none whose cookie and state disagree', async () => {
    const app = await appWith('none');
    try {
      const user = await app.access.store.createUser(
        { email: 'lim@example.org', displayName: 'Lim', level: 'user', mustChangePassword: false },
        SYSTEM_ACTOR,
      );
      await app.access.store.linkIdentity(
        user.id,
        { issuer: mock.url, subject: 'sub-lim' },
        SYSTEM_ACTOR,
      );
      // Forged callbacks, as a page could send them from a victim's browser: without the cookie,
      // and with another state than the cookie's. None counts.
      const held = await start(app);
      for (let count = 0; count < 5; count += 1) {
        const bare = await app.app.inject({
          method: 'GET',
          url: '/api/session/oidc/callback?code=x&state=y',
        });
        expect(bare.statusCode).toBe(303);
        const forged = await callback(app, '?code=x&state=forged', held.cookies);
        expect(forged.statusCode).toBe(303);
      }
      // As many genuine callbacks as the app-api takes count; the next is refused before its state
      // is spent. They start at another address, whose starts have a limit of their own.
      const elsewhere = (count: number) => `203.0.113.${String(1 + (count % 2))}`;
      for (let count = 0; count < STARTS_PER_CLIENT; count += 1) {
        const flow = await start(app, undefined, elsewhere(count));
        const back = await authorize(flow.location, { sub: 'sub-lim' });
        const signedIn = await callback(app, back.search, flow.cookies, inOneNetwork(count));
        expect(signedIn.headers.location).toBe(`${WEB}/#/`);
      }
      const flow = await start(app, undefined, elsewhere(0));
      const back = await authorize(flow.location, { sub: 'sub-lim' });
      const refused = await callback(
        app,
        back.search,
        flow.cookies,
        inOneNetwork(STARTS_PER_CLIENT),
      );
      expect(refused.statusCode).toBe(429);
      expect(refused.headers['set-cookie']).toBeUndefined();
      expect(refused.json()).toMatchObject({ code: 'TooManyAttempts' });
    } finally {
      await app.app.close();
    }
  });

  it('answers 404 without a provider, and limits the starts per client address', async () => {
    const plain = await operationsApp([], { access: {} });
    try {
      const startWithout = await plain.app.inject({
        method: 'GET',
        url: '/api/session/oidc/start',
      });
      expect(startWithout.statusCode).toBe(404);
      expect(startWithout.json()).toMatchObject({ code: 'ProviderNotConfigured' });
      const back = await plain.app.inject({
        method: 'GET',
        url: '/api/session/oidc/callback?code=x&state=y',
      });
      expect(back.statusCode).toBe(404);
    } finally {
      await plain.app.close();
    }
    const app = await appWith('none');
    try {
      let last = 0;
      for (let count = 0; count <= STARTS_PER_CLIENT; count += 1) {
        const started = await app.app.inject({
          method: 'GET',
          url: '/api/session/oidc/start',
          remoteAddress: inOneNetwork(count),
        });
        last = started.statusCode;
      }
      expect(last).toBe(429);
      // Another client starts all the same.
      await start(app, undefined, '2001:db8:2::1');
    } finally {
      await app.app.close();
    }
  });
});

describe('unlinking an identity (#327)', { timeout: 30_000 }, () => {
  it('ends the sessions that began through it, and the identity signs nobody in any more', async () => {
    const app = await appWith('none');
    try {
      const user = await app.access.store.createUser(
        {
          email: 'linked@example.org',
          displayName: 'Linked',
          level: 'user',
          mustChangePassword: false,
        },
        SYSTEM_ACTOR,
      );
      await app.access.store.linkIdentity(
        user.id,
        { issuer: mock.url, subject: 'sub-linked' },
        SYSTEM_ACTOR,
      );
      const signedIn = await signInAs(app, { sub: 'sub-linked' });
      const cookie = `webarchi_session_test=${cookiesOf(signedIn.headers).get('webarchi_session_test') ?? ''}`;
      const session = () =>
        app.app.inject({ method: 'GET', url: '/api/session', headers: { cookie } });
      expect((await session()).json()).toMatchObject({
        user: { id: user.id, signedInWith: 'provider' },
      });
      const unlinked = await app.app.inject({
        method: 'DELETE',
        url: `/api/users/${user.id}/identities/0`,
        headers: { authorization: `Bearer ${await adminToken(app)}` },
      });
      expect(unlinked.statusCode).toBe(204);
      // At once, not after the 30 s that a user is kept: the route forgets the user.
      const ended = await session();
      expect(ended.statusCode).toBe(401);
      expect(ended.json()).toMatchObject({ code: 'Unauthenticated' });
      const again = await signInAs(app, { sub: 'sub-linked' });
      expect(again.headers.location).toBe(`${WEB}/#/?sso=unlinked`);
      expect(cookiesOf(again.headers).get('webarchi_session_test')).toBeUndefined();
    } finally {
      await app.app.close();
    }
  });
});

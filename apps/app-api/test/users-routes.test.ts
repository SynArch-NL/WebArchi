// The user routes (ADR-0016, workset 5; ADR-0017, iteration 20c): the directory for every signed-in
// user and the admin's management of users by their e-mail address, with a given, a generated, or
// no password, and the refusals Forbidden, EmailTaken, WeakPassword, PasswordConflict, OwnAccount,
// and UserNotFound, against the in-memory HealthyData. A user's address is unverified until a code
// mailed to it is entered; the tests sign such users in through the code, as a person does.

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { bootstrapAccess } from '../src/access/bootstrap.ts';
import { codeFor } from './mail-codes.ts';
import { SYSTEM_ACTOR, operationsApp, type OperationsApp } from './operations-app.ts';

const ADMIN_PASSWORD = 'the admin password';
const ADMIN_EMAIL = 'admin@example.org';
const MILA_PASSWORD = 'mila has a long password';
const UNKNOWN = '7c9e6679-7425-40de-944b-e07fc1f90ae7';

let built: OperationsApp | undefined;
let dir: string;
const silentLog = { info: () => undefined, warn: () => undefined, error: () => undefined };

interface UserBody {
  id: string;
  iri: string;
  username?: string;
  displayName: string;
  email?: string;
  emailVerified: boolean;
  level: string;
  enabled: boolean;
  createdBy: string;
  deletedAt?: string;
}

function appOf(): OperationsApp {
  if (built === undefined) {
    throw new Error('the app was not built');
  }
  return built;
}

const signIn = (email: string, password: string) =>
  appOf().app.inject({
    method: 'POST',
    url: '/api/session',
    payload: { email, password, bearer: true },
  });

/** The code mailed to the address, entered: the session it answers. */
async function withCode(email: string) {
  const code = await codeFor(appOf().access.mailer, email);
  return appOf().app.inject({
    method: 'POST',
    url: '/api/session/code/verify',
    payload: { email, code, bearer: true },
  });
}

/** A bearer token of the user: the password, and the code when the address is not verified yet. */
async function tokenOf(email: string, password: string): Promise<string> {
  let response = await signIn(email, password);
  if (response.statusCode === 403) {
    expect(response.json()).toMatchObject({ code: 'EmailNotVerified' });
    response = await withCode(email);
  }
  expect(response.statusCode, `the sign-in of ${email}`).toBe(200);
  return response.json<{ token: string }>().token;
}

function auth(token: string): Record<string, string> {
  return { authorization: `Bearer ${token}` };
}

async function adminId(token: string): Promise<string> {
  const me = await appOf().app.inject({ method: 'GET', url: '/api/session', headers: auth(token) });
  return me.json<{ user: { id: string } }>().user.id;
}

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'webarchi-users-'));
  writeFileSync(join(dir, 'admin-password'), `${ADMIN_PASSWORD}\n`);
  built = await operationsApp([], { access: {} });
  await bootstrapAccess({
    store: appOf().access.store,
    grants: appOf().access.grants,
    systemActor: SYSTEM_ACTOR,
    passwordFile: join(dir, 'admin-password'),
    email: ADMIN_EMAIL,
    reset: false,
    mustChangePassword: false,
    log: silentLog,
  });
}, 60_000);

afterAll(async () => {
  await built?.app.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('the user routes', () => {
  let mila: UserBody;
  let milaEmail = 'mila@example.org';
  let noor: UserBody;
  let noorPassword: string;

  it('let an admin create users by address, with a given, a generated, or no password', async () => {
    const { app } = appOf();
    const admin = await tokenOf(ADMIN_EMAIL, ADMIN_PASSWORD);
    const post = (payload: Record<string, unknown>) =>
      app.inject({ method: 'POST', url: '/api/users', headers: auth(admin), payload });
    const given = await post({
      email: 'Mila@Example.org',
      displayName: 'Mila Jansen',
      level: 'user',
      password: MILA_PASSWORD,
      mustChangePassword: false,
    });
    expect(given.statusCode).toBe(201);
    const givenBody = given.json<{ user: UserBody; password?: string }>();
    expect(givenBody.password).toBeUndefined();
    expect(givenBody.user).toMatchObject({
      displayName: 'Mila Jansen',
      email: 'mila@example.org',
      emailVerified: false,
      level: 'user',
      enabled: true,
    });
    expect(givenBody.user.username).toBeUndefined();
    expect(givenBody.user.createdBy).toMatch(/\/user\/[0-9a-f-]{36}$/);
    mila = givenBody.user;

    const generated = await post({
      email: 'noor@example.org',
      displayName: 'Noor',
      level: 'model-admin',
      generatePassword: true,
    });
    expect(generated.statusCode).toBe(201);
    const generatedBody = generated.json<{ user: UserBody; password?: string }>();
    expect(generatedBody.password).toMatch(/^\S{4}-\S{4}-\S{4}-\S{4}$/);
    noor = generatedBody.user;
    noorPassword = generatedBody.password ?? '';

    // No password: the user signs in by code.
    const codeOnly = await post({ email: 'sam@example.org', displayName: 'Sam', level: 'user' });
    expect(codeOnly.statusCode).toBe(201);
    expect(codeOnly.json<{ password?: string }>().password).toBeUndefined();
    await app.inject({
      method: 'POST',
      url: '/api/session/code',
      payload: { email: 'sam@example.org' },
    });
    const sam = await withCode('sam@example.org');
    expect(sam.statusCode).toBe(200);
    expect(sam.json()).toMatchObject({ user: { hasPassword: false, emailVerified: true } });
  }, 60_000);

  it('make a user with a generated password verify the address and change the password first', async () => {
    const { app } = appOf();
    const first = await signIn('noor@example.org', noorPassword);
    expect(first.statusCode).toBe(403);
    expect(first.json()).toMatchObject({ code: 'EmailNotVerified' });
    const verified = await withCode('noor@example.org');
    expect(verified.statusCode).toBe(200);
    expect(verified.json()).toMatchObject({
      user: { mustChangePassword: true, emailVerified: true },
    });
    const token = verified.json<{ token: string }>().token;
    const refused = await app.inject({ method: 'GET', url: '/api/models', headers: auth(token) });
    expect(refused.statusCode).toBe(403);
    expect(refused.json()).toMatchObject({ code: 'PasswordChangeRequired' });
    const changed = await app.inject({
      method: 'POST',
      url: '/api/session/password',
      headers: auth(token),
      payload: { currentPassword: noorPassword, newPassword: 'a brand new password for noor' },
    });
    expect(changed.statusCode).toBe(200);
    noorPassword = 'a brand new password for noor';
    const renewed = changed.json<{ token: string }>().token;
    const allowed = await app.inject({ method: 'GET', url: '/api/models', headers: auth(renewed) });
    expect(allowed.statusCode).toBe(200);
  }, 60_000);

  it('show every signed-in user the directory with the addresses, and an admin the rest, with a query', async () => {
    const { app } = appOf();
    const milaToken = await tokenOf(milaEmail, MILA_PASSWORD);
    const everyone = await app.inject({
      method: 'GET',
      url: '/api/users',
      headers: auth(milaToken),
    });
    expect(everyone.statusCode).toBe(200);
    const items = everyone.json<{ items: Record<string, unknown>[] }>().items;
    expect(items.map((item) => item.email)).toEqual([
      ADMIN_EMAIL,
      'mila@example.org',
      'noor@example.org',
      'sam@example.org',
    ]);
    expect(Object.keys(items[1] ?? {}).sort()).toEqual(['displayName', 'email', 'id', 'iri']);
    const queried = await app.inject({
      method: 'GET',
      url: '/api/users?query=NOO',
      headers: auth(milaToken),
    });
    expect(queried.json<{ items: UserBody[] }>().items.map((item) => item.email)).toEqual([
      'noor@example.org',
    ]);
    const admin = await tokenOf(ADMIN_EMAIL, ADMIN_PASSWORD);
    const full = await app.inject({ method: 'GET', url: '/api/users', headers: auth(admin) });
    expect(full.json<{ items: UserBody[] }>().items[1]).toMatchObject({
      email: 'mila@example.org',
      emailVerified: true,
      level: 'user',
      enabled: true,
    });
    expect(full.json<{ items: UserBody[] }>().items[1]).toHaveProperty('createdAt');
    const anonymous = await app.inject({ method: 'GET', url: '/api/users' });
    expect(anonymous.statusCode).toBe(401);
  }, 60_000);

  it('refuse the admin routes to every other level with 403 Forbidden', async () => {
    const { app } = appOf();
    const noorToken = await tokenOf('noor@example.org', noorPassword);
    for (const [method, url, payload] of [
      ['POST', '/api/users', { email: 'x@example.org', displayName: 'x', level: 'user' }],
      ['GET', `/api/users/${mila.id}`, undefined],
      ['PATCH', `/api/users/${mila.id}`, { displayName: 'x' }],
      ['POST', `/api/users/${mila.id}/password`, {}],
      ['POST', `/api/users/${mila.id}/sessions/end`, undefined],
      ['DELETE', `/api/users/${mila.id}`, undefined],
    ] as const) {
      const response = await app.inject({
        method,
        url,
        headers: auth(noorToken),
        ...(payload === undefined ? {} : { payload }),
      });
      expect(response.statusCode, `${method} ${url}`).toBe(403);
      expect(response.json()).toMatchObject({ code: 'Forbidden' });
    }
  }, 60_000);

  it('refuse a taken address, a weak password or one equal to the address, and a malformed request', async () => {
    const { app } = appOf();
    const admin = await tokenOf(ADMIN_EMAIL, ADMIN_PASSWORD);
    const post = (payload: Record<string, unknown>) =>
      app.inject({ method: 'POST', url: '/api/users', headers: auth(admin), payload });
    const taken = await post({ email: 'MILA@example.org', displayName: 'Another', level: 'user' });
    expect(taken.statusCode).toBe(409);
    expect(taken.json()).toMatchObject({ code: 'EmailTaken' });
    const weak = await post({
      email: 'tom@example.org',
      displayName: 'Tom',
      level: 'user',
      password: 'short',
    });
    expect(weak.statusCode).toBe(400);
    expect(weak.json()).toMatchObject({ code: 'WeakPassword' });
    const same = await post({
      email: 'samuel.long@example.org',
      displayName: 'Long',
      level: 'user',
      password: 'Samuel.Long@Example.org',
    });
    expect(same.statusCode).toBe(400);
    expect(same.json()).toMatchObject({ code: 'WeakPassword' });
    const both = await post({
      email: 'tom@example.org',
      displayName: 'Tom',
      level: 'user',
      password: 'a long enough password',
      generatePassword: true,
    });
    expect(both.statusCode).toBe(400);
    expect(both.json()).toMatchObject({ code: 'PasswordConflict' });
    for (const email of ['not an address', 'nobody', '@example.org']) {
      expect((await post({ email, displayName: 'x', level: 'user' })).statusCode, email).toBe(400);
    }
    expect((await post({ displayName: 'No address', level: 'user' })).statusCode).toBe(400);
    // The display name is as mandatory as the address, and one without a visible character is
    // none (#168).
    expect((await post({ email: 'tom@example.org', level: 'user' })).statusCode).toBe(400);
    for (const displayName of ['', ' ', '\u200B']) {
      const unnamed = await post({ email: 'tom@example.org', displayName, level: 'user' });
      expect(unnamed.statusCode, JSON.stringify(displayName)).toBe(400);
    }
    const invisible = await post({
      email: 'tom@example.org',
      displayName: ' \u200B ',
      level: 'user',
    });
    expect(invisible.json()).toMatchObject({
      code: 'ValidationFailed',
      message: 'The display name needs a visible character',
    });
    const badLevel = await post({ email: 'tom@example.org', displayName: 'Tom', level: 'root' });
    expect(badLevel.statusCode).toBe(400);
    const list = await app.inject({ method: 'GET', url: '/api/users', headers: auth(admin) });
    expect(list.json<{ items: UserBody[] }>().items).toHaveLength(4);
  }, 60_000);

  it('change the display name, the address, the level, and the state, but never their own level or state', async () => {
    const { app } = appOf();
    const admin = await tokenOf(ADMIN_EMAIL, ADMIN_PASSWORD);
    const patch = (userId: string, payload: Record<string, unknown>) =>
      app.inject({ method: 'PATCH', url: `/api/users/${userId}`, headers: auth(admin), payload });
    // A display name is stored on one line, and one without a visible character is refused (#168).
    const unnamed = await patch(mila.id, { displayName: '\u200B' });
    expect(unnamed.statusCode).toBe(400);
    expect(unnamed.json()).toMatchObject({ code: 'ValidationFailed' });
    // Told before the user is looked up: the name is wrong for any user.
    const nobody = await patch('00000000-0000-4000-8000-000000000000', { displayName: ' ' });
    expect(nobody.statusCode).toBe(400);
    expect(nobody.json()).toMatchObject({ code: 'ValidationFailed' });
    const renamed = await patch(mila.id, { displayName: ' Mila\r\n J. ' });
    expect(renamed.statusCode).toBe(200);
    expect(renamed.json()).toMatchObject({
      displayName: 'Mila J.',
      level: 'user',
      email: 'mila@example.org',
      emailVerified: true,
    });
    // The address stays: it cannot be removed, nor take another user's.
    expect((await patch(mila.id, { email: null })).statusCode).toBe(400);
    expect((await patch(mila.id, { email: 'noor@example.org' })).json()).toMatchObject({
      code: 'EmailTaken',
    });
    const promoted = await patch(mila.id, { level: 'model-admin', email: 'Mila@Example.net' });
    expect(promoted.json()).toMatchObject({
      level: 'model-admin',
      email: 'mila@example.net',
      emailVerified: false,
    });
    milaEmail = 'mila@example.net';
    // The old address no longer signs in; the new one asks for its code first.
    expect((await signIn('mila@example.org', MILA_PASSWORD)).statusCode).toBe(401);
    const milaToken = await tokenOf(milaEmail, MILA_PASSWORD);

    const disabled = await patch(mila.id, { enabled: false });
    expect(disabled.json()).toMatchObject({ enabled: false });
    const ended = await app.inject({
      method: 'GET',
      url: '/api/session',
      headers: auth(milaToken),
    });
    expect(ended.statusCode).toBe(401);
    expect((await signIn(milaEmail, MILA_PASSWORD)).statusCode).toBe(401);
    expect((await patch(mila.id, { enabled: true })).json()).toMatchObject({ enabled: true });
    await tokenOf(milaEmail, MILA_PASSWORD);

    const me = await adminId(admin);
    const ownLevel = await patch(me, { level: 'user' });
    expect(ownLevel.statusCode).toBe(400);
    expect(ownLevel.json()).toMatchObject({ code: 'OwnAccount' });
    const ownState = await patch(me, { enabled: false });
    expect(ownState.statusCode).toBe(400);
    expect(ownState.json()).toMatchObject({ code: 'OwnAccount' });
    const ownName = await patch(me, { displayName: 'Root', level: 'admin' });
    expect(ownName.statusCode).toBe(200);
    expect(ownName.json()).toMatchObject({ displayName: 'Root', level: 'admin' });

    const unknown = await patch(UNKNOWN, { displayName: 'x' });
    expect(unknown.statusCode).toBe(404);
    expect(unknown.json()).toMatchObject({ code: 'UserNotFound' });
    const malformed = await patch('not-a-uuid', { displayName: 'x' });
    expect(malformed.statusCode).toBe(400);
  }, 60_000);

  it('set a password, given or generated, and end the sessions', async () => {
    const { app } = appOf();
    const admin = await tokenOf(ADMIN_EMAIL, ADMIN_PASSWORD);
    const before = await tokenOf(milaEmail, MILA_PASSWORD);
    const given = await app.inject({
      method: 'POST',
      url: `/api/users/${mila.id}/password`,
      headers: auth(admin),
      payload: { password: 'given by the admin!', mustChangePassword: false },
    });
    expect(given.statusCode).toBe(200);
    expect(given.json<{ password?: string }>().password).toBeUndefined();
    const old = await app.inject({ method: 'GET', url: '/api/session', headers: auth(before) });
    expect(old.statusCode).toBe(401);
    const relogin = await signIn(milaEmail, 'given by the admin!');
    expect(relogin.statusCode).toBe(200);
    expect(relogin.json()).toMatchObject({ user: { mustChangePassword: false } });

    const generated = await app.inject({
      method: 'POST',
      url: `/api/users/${mila.id}/password`,
      headers: auth(admin),
      payload: {},
    });
    expect(generated.statusCode).toBe(200);
    const password = generated.json<{ password?: string }>().password ?? '';
    expect(password).toMatch(/^\S{4}-\S{4}-\S{4}-\S{4}$/);
    const forced = await signIn(milaEmail, password);
    expect(forced.statusCode).toBe(200);
    expect(forced.json()).toMatchObject({ user: { mustChangePassword: true } });

    const ended = await app.inject({
      method: 'POST',
      url: `/api/users/${mila.id}/sessions/end`,
      headers: auth(admin),
    });
    expect(ended.statusCode).toBe(204);
    const after = await app.inject({
      method: 'GET',
      url: '/api/session',
      headers: auth(forced.json<{ token: string }>().token),
    });
    expect(after.statusCode).toBe(401);
    const weak = await app.inject({
      method: 'POST',
      url: `/api/users/${mila.id}/password`,
      headers: auth(admin),
      payload: { password: 'short' },
    });
    expect(weak.statusCode).toBe(400);
    expect(weak.json()).toMatchObject({ code: 'WeakPassword' });
  }, 60_000);

  it('leave the password of an admin to the own route and to another admin, however the own account is named', async () => {
    const { app, access } = appOf();
    const admin = await tokenOf(ADMIN_EMAIL, ADMIN_PASSWORD);
    const me = await adminId(admin);
    const set = (token: string, userId: string, payload: Record<string, unknown>) =>
      app.inject({
        method: 'POST',
        url: `/api/users/${userId}/password`,
        headers: auth(token),
        payload,
      });
    /** The same ID with every character percent-encoded, which the router decodes. */
    const encoded = Buffer.from(me).toString('hex').replace(/../g, '%$&');
    const written = vi.spyOn(access.store, 'setPassword');
    // The authentication reads the user at most once per request; the route, refusing, reads none.
    const read = vi.spyOn(access.store, 'userById');
    try {
      for (const userId of [me, encoded]) {
        // Refused before the user is read and the password is looked at: the weak one gets the same
        // answer.
        for (const payload of [
          {},
          { password: 'another password of the admin', mustChangePassword: false },
          { password: 'short' },
        ]) {
          const own = await set(admin, userId, payload);
          expect(own.statusCode, `${userId} ${JSON.stringify(payload)}`).toBe(400);
          expect(own.json()).toMatchObject({ code: 'OwnAccount' });
          expect(own.json()).not.toHaveProperty('password');
        }
      }
      // In capitals it is no ID of the contract, so no other name of the account gets further.
      expect((await set(admin, me.toUpperCase(), {})).statusCode).toBe(400);
      expect(written).not.toHaveBeenCalled();
      expect(read.mock.calls.length).toBeLessThanOrEqual(7);
    } finally {
      written.mockRestore();
      read.mockRestore();
    }
    // The session goes on, and the password is the one it was.
    expect(await adminId(admin)).toBe(me);
    expect((await signIn(ADMIN_EMAIL, ADMIN_PASSWORD)).statusCode).toBe(200);

    // Another admin sets it, as that of any other user.
    const created = await app.inject({
      method: 'POST',
      url: '/api/users',
      headers: auth(admin),
      payload: {
        email: 'second-admin@example.org',
        displayName: 'Second admin',
        level: 'admin',
        password: 'the second admin password',
        mustChangePassword: false,
      },
    });
    expect(created.statusCode).toBe(201);
    const second = await tokenOf('second-admin@example.org', 'the second admin password');
    const byAnother = await set(second, me, {
      password: ADMIN_PASSWORD,
      mustChangePassword: false,
    });
    expect(byAnother.statusCode).toBe(200);
    const deleted = await app.inject({
      method: 'DELETE',
      url: `/api/users/${created.json<{ user: UserBody }>().user.id}`,
      headers: auth(await tokenOf(ADMIN_EMAIL, ADMIN_PASSWORD)),
    });
    expect(deleted.statusCode).toBe(204);
  }, 60_000);

  it('delete a user as a tombstone that frees the address, never the admin themselves', async () => {
    const { app } = appOf();
    const admin = await tokenOf(ADMIN_EMAIL, ADMIN_PASSWORD);
    const deleted = await app.inject({
      method: 'DELETE',
      url: `/api/users/${mila.id}`,
      headers: auth(admin),
    });
    expect(deleted.statusCode).toBe(204);
    const login = await signIn(milaEmail, 'given by the admin!');
    expect(login.statusCode).toBe(401);
    expect(login.json()).toMatchObject({ code: 'InvalidCredentials' });
    const tombstone = await app.inject({
      method: 'GET',
      url: `/api/users/${mila.id}`,
      headers: auth(admin),
    });
    expect(tombstone.statusCode).toBe(200);
    expect(tombstone.json()).toMatchObject({ displayName: 'Mila J.', enabled: false });
    expect(tombstone.json<UserBody>().email).toBeUndefined();
    expect(tombstone.json<UserBody>().deletedAt).toMatch(/^\d{4}-/);

    const hidden = await app.inject({ method: 'GET', url: '/api/users', headers: auth(admin) });
    expect(hidden.json<{ items: UserBody[] }>().items.map((item) => item.email)).toEqual([
      ADMIN_EMAIL,
      'noor@example.org',
      'sam@example.org',
    ]);
    const shown = await app.inject({
      method: 'GET',
      url: '/api/users?includeDeleted=true',
      headers: auth(admin),
    });
    const shownMila = shown
      .json<{ items: UserBody[] }>()
      .items.find((item) => item.displayName === 'Mila J.');
    expect(shownMila?.deletedAt).toBeDefined();
    const noorToken = await tokenOf('noor@example.org', noorPassword);
    const ignored = await app.inject({
      method: 'GET',
      url: '/api/users?includeDeleted=true',
      headers: auth(noorToken),
    });
    expect(ignored.json<{ items: UserBody[] }>().items.map((item) => item.email)).toEqual([
      ADMIN_EMAIL,
      'noor@example.org',
      'sam@example.org',
    ]);

    const again = await app.inject({
      method: 'DELETE',
      url: `/api/users/${mila.id}`,
      headers: auth(admin),
    });
    expect(again.statusCode).toBe(204);
    for (const [method, url, payload] of [
      ['PATCH', `/api/users/${mila.id}`, { displayName: 'x' }],
      ['POST', `/api/users/${mila.id}/password`, {}],
      // A tombstone's sessions ended with the deletion; nothing is written to it (#385).
      ['POST', `/api/users/${mila.id}/sessions/end`, undefined],
    ] as const) {
      const response = await app.inject({
        method,
        url,
        headers: auth(admin),
        ...(payload === undefined ? {} : { payload }),
      });
      expect(response.statusCode, `${method} ${url}`).toBe(404);
      expect(response.json()).toMatchObject({ code: 'UserNotFound' });
    }
    const reused = await app.inject({
      method: 'POST',
      url: '/api/users',
      headers: auth(admin),
      payload: { email: milaEmail, displayName: 'Mila the second', level: 'user' },
    });
    expect(reused.statusCode).toBe(201);
    expect(reused.json<{ user: UserBody }>().user.id).not.toBe(mila.id);

    const own = await app.inject({
      method: 'DELETE',
      url: `/api/users/${await adminId(admin)}`,
      headers: auth(admin),
    });
    expect(own.statusCode).toBe(400);
    expect(own.json()).toMatchObject({ code: 'OwnAccount' });
    const unknown = await app.inject({
      method: 'DELETE',
      url: `/api/users/${UNKNOWN}`,
      headers: auth(admin),
    });
    expect(unknown.statusCode).toBe(404);
    expect(noor.level).toBe('model-admin');
  }, 60_000);
});

describe('the user routes of an installation without mail (ADR-0017)', () => {
  it('create no user and change no address, as a new address could never be verified', async () => {
    const quiet = await operationsApp([], { access: { sendsMail: false } });
    try {
      const access = quiet.access;
      await bootstrapAccess({
        store: access.store,
        grants: access.grants,
        systemActor: SYSTEM_ACTOR,
        passwordFile: join(dir, 'admin-password'),
        email: ADMIN_EMAIL,
        reset: false,
        mustChangePassword: false,
        log: silentLog,
      });
      const login = await quiet.app.inject({
        method: 'POST',
        url: '/api/session',
        payload: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD, bearer: true },
      });
      const headers = auth(login.json<{ token: string }>().token);
      const created = await quiet.app.inject({
        method: 'POST',
        url: '/api/users',
        headers,
        payload: { email: 'nomail@example.org', displayName: 'No mail', level: 'user' },
      });
      expect(created.statusCode).toBe(503);
      expect(created.json()).toMatchObject({ code: 'MailUnavailable' });
      expect(await access.store.userByEmail('nomail@example.org')).toBeUndefined();
      // A display name that could never be stored is told first, also without mail (#168).
      const unnamed = await quiet.app.inject({
        method: 'POST',
        url: '/api/users',
        headers,
        payload: { email: 'nomail@example.org', displayName: '\u200B', level: 'user' },
      });
      expect(unnamed.statusCode).toBe(400);
      expect(unnamed.json()).toMatchObject({ code: 'ValidationFailed' });
      // A user from a sign-in attempt needs no mail (iteration 20b): the identity signs in, and
      // the address is verified as the claim gave it.
      access.attempts.record(
        {
          issuer: 'https://login.example/tenant/v2.0',
          subject: 'sub-attempt',
          email: 'attempt@example.org',
          emailVerified: true,
        },
        Math.floor(Date.now() / 1000),
      );
      const fromAttempt = await quiet.app.inject({
        method: 'POST',
        url: '/api/users',
        headers,
        payload: {
          email: 'attempt@example.org',
          displayName: 'From an attempt',
          level: 'user',
          identity: { issuer: 'https://login.example/tenant/v2.0', subject: 'sub-attempt' },
        },
      });
      expect(fromAttempt.statusCode).toBe(201);
      expect(fromAttempt.json()).toMatchObject({
        user: { email: 'attempt@example.org', emailVerified: true },
      });
      // A deleted user's address is refused as for no user, not for the mail (#385).
      const attemptId = fromAttempt.json<{ user: { id: string } }>().user.id;
      const deleted = await quiet.app.inject({
        method: 'DELETE',
        url: `/api/users/${attemptId}`,
        headers,
      });
      expect(deleted.statusCode).toBe(204);
      const tombstone = await quiet.app.inject({
        method: 'PATCH',
        url: `/api/users/${attemptId}`,
        headers,
        payload: { email: 'back@example.org' },
      });
      expect(tombstone.statusCode).toBe(404);
      expect(tombstone.json()).toMatchObject({ code: 'UserNotFound' });
      // Told before the current password is asked for: no password makes the change.
      const me = await adminIdOf(quiet, headers);
      const moved = await quiet.app.inject({
        method: 'PATCH',
        url: `/api/users/${me}`,
        headers,
        payload: { email: 'elsewhere@example.org' },
      });
      expect(moved.statusCode).toBe(503);
      expect(moved.json()).toMatchObject({ code: 'MailUnavailable' });
      // The same address, or another field, changes as before.
      const same = await quiet.app.inject({
        method: 'PATCH',
        url: `/api/users/${me}`,
        headers,
        payload: { email: ADMIN_EMAIL.toUpperCase(), displayName: 'The administrator' },
      });
      expect(same.statusCode).toBe(200);
      expect(same.json()).toMatchObject({ email: ADMIN_EMAIL, emailVerified: true });
    } finally {
      await quiet.app.close();
    }
  }, 60_000);
});

async function adminIdOf(app: OperationsApp, headers: Record<string, string>): Promise<string> {
  const me = await app.app.inject({ method: 'GET', url: '/api/session', headers });
  return me.json<{ user: { id: string } }>().user.id;
}

describe('the external identities of a user (iteration 20b, workset O1)', () => {
  const ISSUER = 'https://login.example/tenant/v2.0';
  const SVEN_PASSWORD = 'sven has a long password';

  it('let an admin make a user from a sign-in attempt, with its identity and the address as the claim gave it (O4)', async () => {
    const { app, access } = appOf();
    const admin = await tokenOf(ADMIN_EMAIL, ADMIN_PASSWORD);
    const nowSeconds = Math.floor(Date.now() / 1000);
    access.attempts.record(
      { issuer: ISSUER, subject: 'sub-ada', email: 'ada@example.org', emailVerified: true },
      nowSeconds,
    );
    const create = (payload: Record<string, unknown>) =>
      app.inject({ method: 'POST', url: '/api/users', headers: auth(admin), payload });
    const created = await create({
      email: 'Ada@example.org',
      displayName: 'Ada',
      level: 'user',
      identity: { issuer: ISSUER, subject: 'sub-ada' },
    });
    expect(created.statusCode).toBe(201);
    const ada = created.json<{ user: UserBody; password?: string }>();
    expect(ada.password).toBeUndefined();
    expect(ada.user).toMatchObject({ email: 'ada@example.org', emailVerified: true });
    const identities = await app.inject({
      method: 'GET',
      url: `/api/users/${ada.user.id}/identities`,
      headers: auth(admin),
    });
    expect(identities.json()).toMatchObject({
      items: [{ index: 0, issuer: ISSUER, subject: 'sub-ada' }],
    });
    // The attempt is settled; the identity is taken; an issuer that is none is refused.
    expect(access.attempts.list(nowSeconds).map((each) => each.subject)).not.toContain('sub-ada');
    const taken = await create({
      email: 'ada-again@example.org',
      displayName: 'Ada again',
      level: 'user',
      identity: { issuer: ISSUER, subject: 'sub-ada' },
    });
    expect(taken.statusCode).toBe(409);
    expect(taken.json()).toMatchObject({ code: 'IdentityTaken' });
    expect(await access.store.userByEmail('ada-again@example.org')).toBeUndefined();
    const unknown = await create({
      email: 'ada-ftp@example.org',
      displayName: 'Ada by ftp',
      level: 'user',
      identity: { issuer: 'ftp://login.example', subject: 'sub-ftp' },
    });
    expect(unknown.statusCode).toBe(400);
    expect(unknown.json()).toMatchObject({ code: 'UnknownIssuer' });
    // Without the token's word, the address is unverified, as for any new user: no attempt, or an
    // attempt whose token named another address, or one that did not say email_verified.
    access.attempts.record(
      { issuer: ISSUER, subject: 'sub-cy', email: 'cy@example.org', emailVerified: true },
      nowSeconds,
    );
    access.attempts.record(
      { issuer: ISSUER, subject: 'sub-di', email: 'di@example.org', emailVerified: false },
      nowSeconds,
    );
    // An attempt past its hour, as a screen kept open would still show it, vouches for nothing.
    access.attempts.record(
      { issuer: ISSUER, subject: 'sub-ex', email: 'ex@example.org', emailVerified: true },
      nowSeconds - 60 * 60 - 1,
    );
    for (const [email, subject] of [
      ['bo@example.org', 'sub-bo'],
      ['cy-elsewhere@example.org', 'sub-cy'],
      ['di@example.org', 'sub-di'],
      ['ex@example.org', 'sub-ex'],
    ]) {
      const plain = await create({
        email,
        displayName: email,
        level: 'user',
        identity: { issuer: ISSUER, subject },
      });
      expect(plain.statusCode, email).toBe(201);
      expect(plain.json()).toMatchObject({ user: { emailVerified: false } });
    }
    // A whitespace subject is refused as the link route refuses it.
    const blank = await create({
      email: 'ed@example.org',
      displayName: 'Ed',
      level: 'user',
      identity: { issuer: ISSUER, subject: '   ' },
    });
    expect(blank.statusCode).toBe(400);
    expect(blank.json()).toMatchObject({ code: 'ValidationFailed' });
  });

  it('let an admin link, list, and unlink identities, which stay unique, and refuse anyone else', async () => {
    const { app } = appOf();
    const admin = await tokenOf(ADMIN_EMAIL, ADMIN_PASSWORD);
    const create = async (email: string, displayName: string) => {
      const created = await app.inject({
        method: 'POST',
        url: '/api/users',
        headers: auth(admin),
        payload: {
          email,
          displayName,
          level: 'user',
          password: SVEN_PASSWORD,
          mustChangePassword: false,
        },
      });
      expect(created.statusCode).toBe(201);
      return created.json<{ user: UserBody }>().user;
    };
    const sven = await create('sven@example.org', 'Sven');
    const ines = await create('ines@example.org', 'Ines');
    const identities = (userId: string) => `/api/users/${userId}/identities`;
    const link = (userId: string, token: string, payload: Record<string, unknown>) =>
      app.inject({ method: 'POST', url: identities(userId), headers: auth(token), payload });

    const empty = await app.inject({
      method: 'GET',
      url: identities(sven.id),
      headers: auth(admin),
    });
    expect(empty.statusCode).toBe(200);
    expect(empty.json()).toEqual({ items: [] });

    const linked = await link(sven.id, admin, { issuer: ISSUER, subject: 'sub-sven' });
    expect(linked.statusCode).toBe(201);
    const record = linked.json<{
      index: number;
      iri: string;
      issuer: string;
      subject: string;
      linkedBy: string;
    }>();
    expect(record).toMatchObject({
      index: 0,
      iri: `${sven.iri}/identity/0`,
      issuer: ISSUER,
      subject: 'sub-sven',
    });
    expect(record.linkedBy).toMatch(/\/user\/[0-9a-f-]{36}$/);
    const listed = await app.inject({
      method: 'GET',
      url: identities(sven.id),
      headers: auth(admin),
    });
    expect(
      listed.json<{ items: { subject: string }[] }>().items.map((each) => each.subject),
    ).toEqual(['sub-sven']);
    // Unique among the users that are not deleted: the same user and another one alike.
    expect((await link(sven.id, admin, { issuer: ISSUER, subject: 'sub-sven' })).statusCode).toBe(
      409,
    );
    const taken = await link(ines.id, admin, { issuer: ISSUER, subject: 'sub-sven' });
    expect(taken.statusCode).toBe(409);
    expect(taken.json()).toMatchObject({ code: 'IdentityTaken' });
    // The body is checked, and an unknown user is not found.
    expect((await link(sven.id, admin, { issuer: '', subject: 'x' })).statusCode).toBe(400);
    const unknown = await link(UNKNOWN, admin, { issuer: ISSUER, subject: 'sub-x' });
    expect(unknown.statusCode).toBe(404);
    expect(unknown.json()).toMatchObject({ code: 'UserNotFound' });
    // A user, their own identities included, is refused: the routes are the admin's.
    const svenToken = await tokenOf('sven@example.org', SVEN_PASSWORD);
    expect(
      (await app.inject({ method: 'GET', url: identities(sven.id), headers: auth(svenToken) }))
        .statusCode,
    ).toBe(403);
    expect((await link(sven.id, svenToken, { issuer: ISSUER, subject: 'sub-2' })).statusCode).toBe(
      403,
    );
    expect(
      (
        await app.inject({
          method: 'DELETE',
          url: `${identities(sven.id)}/0`,
          headers: auth(svenToken),
        })
      ).statusCode,
    ).toBe(403);
    // Unlinked once; a second time there is nothing to unlink.
    const unlinked = await app.inject({
      method: 'DELETE',
      url: `${identities(sven.id)}/0`,
      headers: auth(admin),
    });
    expect(unlinked.statusCode).toBe(204);
    const again = await app.inject({
      method: 'DELETE',
      url: `${identities(sven.id)}/0`,
      headers: auth(admin),
    });
    expect(again.statusCode).toBe(404);
    expect(again.json()).toMatchObject({ code: 'IdentityNotFound' });
    // Free again for another user.
    expect((await link(ines.id, admin, { issuer: ISSUER, subject: 'sub-sven' })).statusCode).toBe(
      201,
    );
  });

  it('trims the identity, takes an issuer that is a URL only, and refuses what is not there', async () => {
    const { app } = appOf();
    const admin = await tokenOf(ADMIN_EMAIL, ADMIN_PASSWORD);
    const created = await app.inject({
      method: 'POST',
      url: '/api/users',
      headers: auth(admin),
      payload: {
        email: 'lena@example.org',
        displayName: 'Lena',
        level: 'user',
        password: SVEN_PASSWORD,
        mustChangePassword: false,
      },
    });
    const lena = created.json<{ user: UserBody }>().user;
    const identities = `/api/users/${lena.id}/identities`;
    const link = (payload: Record<string, unknown>) =>
      app.inject({ method: 'POST', url: identities, headers: auth(admin), payload });
    const trimmed = await link({ issuer: ` ${ISSUER} `, subject: ' sub-lena ' });
    expect(trimmed.statusCode).toBe(201);
    expect(trimmed.json()).toMatchObject({ index: 0, issuer: ISSUER, subject: 'sub-lena' });
    for (const issuer of [
      'not a url',
      'ftp://issuer.example',
      'http://issuer.example',
      `${ISSUER}?x=1`,
      `${ISSUER}#f`,
    ]) {
      const refused = await link({ issuer, subject: 'sub-2' });
      expect(refused.statusCode, issuer).toBe(400);
      expect(refused.json()).toMatchObject({ code: 'UnknownIssuer' });
    }
    expect((await link({ issuer: ISSUER, subject: '   ' })).statusCode).toBe(400);
    // The index is a number; an unknown user has no identities to unlink.
    for (const index of ['abc', '-1', '1.5']) {
      const bad = await app.inject({
        method: 'DELETE',
        url: `${identities}/${index}`,
        headers: auth(admin),
      });
      expect(bad.statusCode, index).toBe(400);
    }
    const unknown = await app.inject({
      method: 'DELETE',
      url: `/api/users/${UNKNOWN}/identities/0`,
      headers: auth(admin),
    });
    expect(unknown.statusCode).toBe(404);
    expect(unknown.json()).toMatchObject({ code: 'UserNotFound' });
    // The highest index unlinked, the next link takes it again.
    expect((await link({ issuer: ISSUER, subject: 'sub-lena-2' })).json()).toMatchObject({
      index: 1,
    });
    expect(
      (await app.inject({ method: 'DELETE', url: `${identities}/1`, headers: auth(admin) }))
        .statusCode,
    ).toBe(204);
    expect((await link({ issuer: ISSUER, subject: 'sub-lena-3' })).json()).toMatchObject({
      index: 1,
      iri: `${lena.iri}/identity/1`,
    });
    // A tombstone takes no identity.
    const deleted = await app.inject({
      method: 'DELETE',
      url: `/api/users/${lena.id}`,
      headers: auth(admin),
    });
    expect(deleted.statusCode).toBe(204);
    const onTombstone = await link({ issuer: ISSUER, subject: 'sub-lena-4' });
    expect(onTombstone.statusCode).toBe(404);
    expect(onTombstone.json()).toMatchObject({ code: 'UserNotFound' });
  });

  it('with a provider configured, takes its issuer only, and lets an admin link an admin account', async () => {
    const withProvider = await operationsApp([], {
      access: { provider: { name: 'Mock', issuer: ISSUER } },
    });
    try {
      const { app, access } = withProvider;
      await bootstrapAccess({
        store: access.store,
        grants: access.grants,
        systemActor: SYSTEM_ACTOR,
        passwordFile: join(dir, 'admin-password'),
        email: ADMIN_EMAIL,
        reset: false,
        mustChangePassword: false,
        log: silentLog,
      });
      const admin = await app.inject({
        method: 'POST',
        url: '/api/session',
        payload: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD, bearer: true },
      });
      const token = admin.json<{ token: string }>().token;
      const me = await app.inject({
        method: 'GET',
        url: '/api/session',
        headers: { authorization: `Bearer ${token}` },
      });
      const adminUser = me.json<{ user: { id: string } }>().user;
      const link = (issuer: string) =>
        app.inject({
          method: 'POST',
          url: `/api/users/${adminUser.id}/identities`,
          headers: { authorization: `Bearer ${token}` },
          payload: { issuer, subject: 'sub-admin', currentPassword: ADMIN_PASSWORD },
        });
      const other = await link('https://other.example/v2.0');
      expect(other.statusCode).toBe(400);
      expect(other.json()).toMatchObject({ code: 'UnknownIssuer' });
      // An admin may link an identity to an admin account (decision 10.13), to their own with the
      // current password (own-account-confirmed.test.ts).
      expect((await link(ISSUER)).statusCode).toBe(201);
    } finally {
      await withProvider.app.close();
    }
  });

  it("takes an issuer over plain HTTP only where the smoke stack's allowance is set", async () => {
    const allowed = await operationsApp([], {
      access: { provider: { name: 'Mock', issuer: 'http://127.0.0.1:3012', allowHttp: true } },
    });
    try {
      const { app, access } = allowed;
      await bootstrapAccess({
        store: access.store,
        grants: access.grants,
        systemActor: SYSTEM_ACTOR,
        passwordFile: join(dir, 'admin-password'),
        email: ADMIN_EMAIL,
        reset: false,
        mustChangePassword: false,
        log: silentLog,
      });
      const admin = await app.inject({
        method: 'POST',
        url: '/api/session',
        payload: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD, bearer: true },
      });
      const token = admin.json<{ token: string }>().token;
      const me = await app.inject({
        method: 'GET',
        url: '/api/session',
        headers: { authorization: `Bearer ${token}` },
      });
      const adminUser = me.json<{ user: { id: string } }>().user;
      const linked = await app.inject({
        method: 'POST',
        url: `/api/users/${adminUser.id}/identities`,
        headers: { authorization: `Bearer ${token}` },
        payload: {
          issuer: 'http://127.0.0.1:3012',
          subject: 'sub-admin',
          currentPassword: ADMIN_PASSWORD,
        },
      });
      expect(linked.statusCode).toBe(201);
    } finally {
      await allowed.app.close();
    }
  });
});

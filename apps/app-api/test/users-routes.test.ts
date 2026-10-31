// The user routes (ADR-0016, workset 5): the directory for every signed-in user and the admin's
// management of users, with the refusals Forbidden, UsernameTaken, WeakPassword, OwnAccount, and
// UserNotFound, against the in-memory HealthyData.

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { bootstrapAccess } from '../src/access/bootstrap.ts';
import { SYSTEM_ACTOR, operationsApp, type OperationsApp } from './operations-app.ts';

const ADMIN_PASSWORD = 'the admin password';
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
  level: string;
  enabled: boolean;
  createdBy: string;
  deletedAt?: string;
}

function appOf(): OperationsApp & { access: NonNullable<OperationsApp['access']> } {
  if (built?.access === undefined) {
    throw new Error('the app was not built');
  }
  return built as OperationsApp & { access: NonNullable<OperationsApp['access']> };
}

async function tokenOf(username: string, password: string): Promise<string> {
  const response = await appOf().app.inject({
    method: 'POST',
    url: '/api/session',
    payload: { username, password, bearer: true },
  });
  expect(response.statusCode, `the login of ${username}`).toBe(200);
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
  let noor: UserBody;
  let noorPassword: string;

  it('let an admin create users, with a given password or a generated one shown once', async () => {
    const { app } = appOf();
    const admin = await tokenOf('admin', ADMIN_PASSWORD);
    const given = await app.inject({
      method: 'POST',
      url: '/api/users',
      headers: auth(admin),
      payload: {
        username: 'Mila',
        displayName: 'Mila Jansen',
        email: 'mila@example.org',
        level: 'user',
        password: MILA_PASSWORD,
        mustChangePassword: false,
      },
    });
    expect(given.statusCode).toBe(201);
    const givenBody = given.json<{ user: UserBody; password?: string }>();
    expect(givenBody.password).toBeUndefined();
    expect(givenBody.user).toMatchObject({
      username: 'mila',
      displayName: 'Mila Jansen',
      email: 'mila@example.org',
      level: 'user',
      enabled: true,
    });
    expect(givenBody.user.createdBy).toMatch(/\/user\/[0-9a-f-]{36}$/);
    mila = givenBody.user;

    const generated = await app.inject({
      method: 'POST',
      url: '/api/users',
      headers: auth(admin),
      payload: { username: 'noor', displayName: 'Noor', level: 'model-admin' },
    });
    expect(generated.statusCode).toBe(201);
    const generatedBody = generated.json<{ user: UserBody; password?: string }>();
    expect(generatedBody.password).toMatch(/^\S{4}-\S{4}-\S{4}-\S{4}$/);
    noor = generatedBody.user;
    noorPassword = generatedBody.password ?? '';
  }, 60_000);

  it('make a user with a generated password change it before anything else', async () => {
    const { app } = appOf();
    const first = await app.inject({
      method: 'POST',
      url: '/api/session',
      payload: { username: 'noor', password: noorPassword, bearer: true },
    });
    expect(first.statusCode).toBe(200);
    expect(first.json()).toMatchObject({ user: { mustChangePassword: true } });
    const token = first.json<{ token: string }>().token;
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

  it('show every signed-in user the directory without levels, and an admin the rest, with a query', async () => {
    const { app } = appOf();
    const milaToken = await tokenOf('mila', MILA_PASSWORD);
    const everyone = await app.inject({
      method: 'GET',
      url: '/api/users',
      headers: auth(milaToken),
    });
    expect(everyone.statusCode).toBe(200);
    const items = everyone.json<{ items: Record<string, unknown>[] }>().items;
    expect(items.map((item) => item.username)).toEqual(['admin', 'mila', 'noor']);
    expect(Object.keys(items[1] ?? {}).sort()).toEqual(['displayName', 'id', 'iri', 'username']);
    const queried = await app.inject({
      method: 'GET',
      url: '/api/users?query=NOO',
      headers: auth(milaToken),
    });
    expect(queried.json<{ items: UserBody[] }>().items.map((item) => item.username)).toEqual([
      'noor',
    ]);
    const admin = await tokenOf('admin', ADMIN_PASSWORD);
    const full = await app.inject({ method: 'GET', url: '/api/users', headers: auth(admin) });
    expect(full.json<{ items: UserBody[] }>().items[1]).toMatchObject({
      username: 'mila',
      email: 'mila@example.org',
      level: 'user',
      enabled: true,
    });
    expect(full.json<{ items: UserBody[] }>().items[1]).toHaveProperty('createdAt');
    const anonymous = await app.inject({ method: 'GET', url: '/api/users' });
    expect(anonymous.statusCode).toBe(401);
  }, 60_000);

  it('refuse the admin routes to every other level with 403 Forbidden', async () => {
    const { app } = appOf();
    const noorToken = await tokenOf('noor', noorPassword);
    for (const [method, url, payload] of [
      ['POST', '/api/users', { username: 'x', displayName: 'x', level: 'user' }],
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

  it('refuse a taken username, a weak or username-equal password, and a malformed request', async () => {
    const { app } = appOf();
    const admin = await tokenOf('admin', ADMIN_PASSWORD);
    const post = (payload: Record<string, unknown>) =>
      app.inject({ method: 'POST', url: '/api/users', headers: auth(admin), payload });
    const taken = await post({ username: 'MILA', displayName: 'Another Mila', level: 'user' });
    expect(taken.statusCode).toBe(409);
    expect(taken.json()).toMatchObject({ code: 'UsernameTaken' });
    const weak = await post({
      username: 'sam',
      displayName: 'Sam',
      level: 'user',
      password: 'short',
    });
    expect(weak.statusCode).toBe(400);
    expect(weak.json()).toMatchObject({ code: 'WeakPassword' });
    const same = await post({
      username: 'longusername1234',
      displayName: 'Long',
      level: 'user',
      password: 'longusername1234',
    });
    expect(same.statusCode).toBe(400);
    expect(same.json()).toMatchObject({ code: 'WeakPassword' });
    const spaced = await post({ username: 'with space', displayName: 'Spaced', level: 'user' });
    expect(spaced.statusCode).toBe(400);
    const badLevel = await post({ username: 'sam', displayName: 'Sam', level: 'root' });
    expect(badLevel.statusCode).toBe(400);
    const list = await app.inject({ method: 'GET', url: '/api/users', headers: auth(admin) });
    expect(list.json<{ items: UserBody[] }>().items).toHaveLength(3);
  }, 60_000);

  it('change the display name, the e-mail, the level, and the state, but never their own level or state', async () => {
    const { app } = appOf();
    const admin = await tokenOf('admin', ADMIN_PASSWORD);
    const patch = (userId: string, payload: Record<string, unknown>) =>
      app.inject({ method: 'PATCH', url: `/api/users/${userId}`, headers: auth(admin), payload });
    const renamed = await patch(mila.id, { displayName: 'Mila J.', email: null });
    expect(renamed.statusCode).toBe(200);
    expect(renamed.json()).toMatchObject({ displayName: 'Mila J.', level: 'user' });
    expect(renamed.json<UserBody>().email).toBeUndefined();
    const promoted = await patch(mila.id, { level: 'model-admin', email: 'mila@example.net' });
    expect(promoted.json()).toMatchObject({ level: 'model-admin', email: 'mila@example.net' });

    const milaToken = await tokenOf('mila', MILA_PASSWORD);
    const disabled = await patch(mila.id, { enabled: false });
    expect(disabled.json()).toMatchObject({ enabled: false });
    const ended = await app.inject({
      method: 'GET',
      url: '/api/session',
      headers: auth(milaToken),
    });
    expect(ended.statusCode).toBe(401);
    const refusedLogin = await app.inject({
      method: 'POST',
      url: '/api/session',
      payload: { username: 'mila', password: MILA_PASSWORD },
    });
    expect(refusedLogin.statusCode).toBe(401);
    expect((await patch(mila.id, { enabled: true })).json()).toMatchObject({ enabled: true });
    await tokenOf('mila', MILA_PASSWORD);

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
    const admin = await tokenOf('admin', ADMIN_PASSWORD);
    const before = await tokenOf('mila', MILA_PASSWORD);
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
    const relogin = await app.inject({
      method: 'POST',
      url: '/api/session',
      payload: { username: 'mila', password: 'given by the admin!', bearer: true },
    });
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
    const forced = await app.inject({
      method: 'POST',
      url: '/api/session',
      payload: { username: 'mila', password, bearer: true },
    });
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

  it('delete a user as a tombstone that frees the username, never the admin themselves', async () => {
    const { app } = appOf();
    const admin = await tokenOf('admin', ADMIN_PASSWORD);
    const deleted = await app.inject({
      method: 'DELETE',
      url: `/api/users/${mila.id}`,
      headers: auth(admin),
    });
    expect(deleted.statusCode).toBe(204);
    const login = await app.inject({
      method: 'POST',
      url: '/api/session',
      payload: { username: 'mila', password: 'given by the admin!' },
    });
    expect(login.statusCode).toBe(401);
    expect(login.json()).toMatchObject({ code: 'InvalidCredentials' });
    const tombstone = await app.inject({
      method: 'GET',
      url: `/api/users/${mila.id}`,
      headers: auth(admin),
    });
    expect(tombstone.statusCode).toBe(200);
    expect(tombstone.json()).toMatchObject({ username: 'mila', enabled: false });
    expect(tombstone.json<UserBody>().deletedAt).toMatch(/^\d{4}-/);

    const hidden = await app.inject({ method: 'GET', url: '/api/users', headers: auth(admin) });
    expect(hidden.json<{ items: UserBody[] }>().items.map((item) => item.username)).toEqual([
      'admin',
      'noor',
    ]);
    const shown = await app.inject({
      method: 'GET',
      url: '/api/users?includeDeleted=true',
      headers: auth(admin),
    });
    const shownMila = shown.json<{ items: UserBody[] }>().items.find((i) => i.username === 'mila');
    expect(shownMila?.deletedAt).toBeDefined();
    const noorToken = await tokenOf('noor', noorPassword);
    const ignored = await app.inject({
      method: 'GET',
      url: '/api/users?includeDeleted=true',
      headers: auth(noorToken),
    });
    expect(ignored.json<{ items: UserBody[] }>().items.map((item) => item.username)).toEqual([
      'admin',
      'noor',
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
    ] as const) {
      const response = await app.inject({ method, url, headers: auth(admin), payload });
      expect(response.statusCode, `${method} ${url}`).toBe(404);
      expect(response.json()).toMatchObject({ code: 'UserNotFound' });
    }
    const reused = await app.inject({
      method: 'POST',
      url: '/api/users',
      headers: auth(admin),
      payload: { username: 'mila', displayName: 'Mila the second', level: 'user' },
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

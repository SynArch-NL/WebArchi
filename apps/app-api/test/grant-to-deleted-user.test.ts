// A grant names a user who is stored and not deleted (ADR-0016; issue #323): a deleted user, of
// whom the tombstone is still stored, gets no grant, exactly as a user who was never stored, and
// nothing is written; the same request for a user who is there gives the grant. Over HealthyData
// in memory.

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { bootstrapAccess } from '../src/access/bootstrap.ts';
import { SYSTEM_ACTOR, operationsApp, type OperationsApp } from './operations-app.ts';

const PASSWORD = 'a password of twelve or more';
const ADMIN_EMAIL = 'admin@example.org';
const NEVER_STORED = '7c9e6679-7425-40de-944b-e07fc1f90ae7';
const silentLog = { info: () => undefined, warn: () => undefined, error: () => undefined };

type App = OperationsApp & { access: NonNullable<OperationsApp['access']> };

let built: OperationsApp | undefined;
let dir: string;
let authorization: string;
let modelId: string;
let deletedId: string;
let liveId: string;

function appOf(): App {
  if (built?.access === undefined) {
    throw new Error('the app was not built');
  }
  return built as App;
}

function call(method: 'GET' | 'POST' | 'PUT', url: string, payload?: Record<string, unknown>) {
  return appOf().app.inject({
    method,
    url,
    headers: { authorization },
    ...(payload === undefined ? {} : { payload }),
  });
}

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'webarchi-grant-deleted-'));
  writeFileSync(join(dir, 'admin-password'), `${PASSWORD}\n`);
  built = await operationsApp([], { access: {} });
  const { access, app } = appOf();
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
  const login = await app.inject({
    method: 'POST',
    url: '/api/session',
    payload: { email: ADMIN_EMAIL, password: PASSWORD, bearer: true },
  });
  authorization = `Bearer ${login.json<{ token: string }>().token}`;
  const created = await call('POST', '/api/models', { name: 'Shared' });
  expect(created.statusCode).toBe(201);
  modelId = created.json<{ id: string }>().id;
  const user = (name: string) =>
    access.store.createUser(
      { email: `${name}@example.org`, displayName: name, level: 'user', mustChangePassword: false },
      SYSTEM_ACTOR,
    );
  liveId = (await user('live')).id;
  const gone = await user('gone');
  deletedId = gone.id;
  const tombstone = await access.store.deleteUser(gone.id, SYSTEM_ACTOR);
  expect(tombstone.deletedAt).toBeDefined();
}, 60_000);

afterAll(async () => {
  await built?.app.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('a grant for a deleted user (issue #323)', { timeout: 30_000 }, () => {
  it('is refused as for a user who was never stored, and writes nothing', async () => {
    // The tombstone is stored: the refusal is for the deletion, not for a user that is missing.
    expect(await appOf().access.store.userById(deletedId)).toMatchObject({ displayName: 'gone' });
    const before = JSON.stringify(appOf().healthyData.stored());
    for (const userId of [deletedId, NEVER_STORED]) {
      for (const role of ['reader', 'editor', 'owner']) {
        const response = await call('PUT', `/api/models/${modelId}/access/${userId}`, { role });
        expect(response.statusCode, `${role} for ${userId}`).toBe(404);
        expect(response.json(), `${role} for ${userId}`).toMatchObject({
          code: 'UserNotFound',
          message: `No user ${userId} is stored`,
        });
      }
    }
    expect(JSON.stringify(appOf().healthyData.stored())).toBe(before);
    const grants = await call('GET', `/api/models/${modelId}/access`);
    expect(grants.json<{ items: { user: { id: string } }[] }>().items).toHaveLength(1);
  });

  it('is given to a user who is there: the control', async () => {
    const response = await call('PUT', `/api/models/${modelId}/access/${liveId}`, {
      role: 'reader',
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ user: { id: liveId }, role: 'reader' });
  });
});

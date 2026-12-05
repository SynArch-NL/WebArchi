// A user's role on a model, kept for a few seconds (performance plan F1, #245; decision 4):
// requests that arrive together share one lookup, the role is kept for ROLE_KEPT_MS, a write of
// users and grants forgets it, and a lookup under way at that moment keeps nothing, so a withdrawn
// grant never comes back. Every path of the access data that changes a grant forgets the kept
// role, over HealthyData in memory.

import { readFileSync } from 'node:fs';

import type { Role } from '@webarchi/core';
import { loadArchimateFile } from '@webarchi/archimate-io';
import { modelIri, modelToTriples } from '@webarchi/model-rdf';
import { describe, expect, it, vi } from 'vitest';

import { createAccessData } from '../src/access/access-data.ts';
import { createRoleCache, ROLE_KEPT_MS, ROLES_KEPT } from '../src/access/role-cache.ts';
import { createHealthyDataClient } from '../src/healthydata/client.ts';
import { createModelStore } from '../src/models/model-store.ts';
import { memoryCertificate, memoryHealthyData } from '@webarchi/healthydata-client/testing';
import { APP_API_CLIENT, BASE_IRI } from './operations-app.ts';

const ARCHISURANCE = new URL(
  '../../../packages/semantic-install/assets/generated/Archisurance.archimate',
  import.meta.url,
);
const SYSTEM = `${BASE_IRI}actor/system`;
const NOW = new Date('2026-11-27T12:00:00.000Z');
const M1 = modelIri(BASE_IRI, 'm1');
const GONE = modelIri(BASE_IRI, 'gone');
const USER = `${BASE_IRI}user/u`;

/** A lookup whose answers the test gives, one by one, and which counts its calls. */
function controlledLookup() {
  const asked: { readonly user: string; readonly model: string; answer(role?: Role): void }[] = [];
  const lookup = (user: string, model: string) =>
    new Promise<Role | undefined>((resolve) => {
      asked.push({ user, model, answer: resolve });
    });
  return { asked, lookup };
}

describe('the kept roles (performance plan F1)', () => {
  it('looks a role up once for requests that arrive together', async () => {
    const { asked, lookup } = controlledLookup();
    const roles = createRoleCache({ lookup });
    const together = Promise.all([1, 2, 3].map(() => roles.roleOf(USER, M1)));
    expect(asked).toHaveLength(1);
    asked[0]?.answer('editor');
    expect(await together).toEqual(['editor', 'editor', 'editor']);
  });

  it(`keeps a role for ${String(ROLE_KEPT_MS)} ms, and asks again after it`, async () => {
    const { asked, lookup } = controlledLookup();
    let clock = 0;
    const roles = createRoleCache({ lookup, now: () => clock });
    const first = roles.roleOf(USER, M1);
    asked[0]?.answer('reader');
    expect(await first).toBe('reader');
    clock = ROLE_KEPT_MS - 1;
    expect(await roles.roleOf(USER, M1)).toBe('reader');
    expect(asked).toHaveLength(1);
    clock = ROLE_KEPT_MS;
    const later = roles.roleOf(USER, M1);
    expect(asked).toHaveLength(2);
    asked[1]?.answer(undefined);
    expect(await later).toBeUndefined();
  });

  it('keeps nothing of a lookup under way when it forgets: a withdrawn grant does not come back', async () => {
    const { asked, lookup } = controlledLookup();
    const roles = createRoleCache({ lookup });
    // A lookup begins, the grant is withdrawn, and the lookup then answers with the old role.
    const before = roles.roleOf(USER, M1);
    roles.forget();
    // A request after the write does not share the lookup that began before it.
    const after = roles.roleOf(USER, M1);
    expect(asked).toHaveLength(2);
    asked[0]?.answer('owner');
    asked[1]?.answer(undefined);
    expect(await before).toBe('owner');
    expect(await after).toBeUndefined();
    // The old role was not kept: the next request has the role of after the write.
    expect(await roles.roleOf(USER, M1)).toBeUndefined();
    expect(asked).toHaveLength(2);
  });

  it('keeps a role from when it was asked, not from when its answer came', async () => {
    const { asked, lookup } = controlledLookup();
    let clock = 0;
    const roles = createRoleCache({ lookup, now: () => clock });
    const slow = roles.roleOf(USER, M1);
    clock = 3_000;
    asked[0]?.answer('reader');
    expect(await slow).toBe('reader');
    clock = ROLE_KEPT_MS - 1;
    expect(await roles.roleOf(USER, M1)).toBe('reader');
    clock = ROLE_KEPT_MS;
    void roles.roleOf(USER, M1);
    expect(asked).toHaveLength(2);
  });

  it('forgets what it kept when it holds, keeps no role asked for meanwhile, and keeps them after', async () => {
    const { asked, lookup } = controlledLookup();
    let clock = 0;
    const roles = createRoleCache({ lookup, now: () => clock });
    const kept = roles.roleOf(USER, `${M1}-kept`);
    asked[0]?.answer('owner');
    await kept;
    roles.hold(1_000);
    void roles.roleOf(USER, `${M1}-kept`);
    expect(asked).toHaveLength(2);
    asked.splice(0, 2);
    clock = 500;
    const during = roles.roleOf(USER, M1);
    asked[0]?.answer('editor');
    expect(await during).toBe('editor');
    // Not kept: a write whose outcome is not known may still be committed.
    const again = roles.roleOf(USER, M1);
    expect(asked).toHaveLength(2);
    asked[1]?.answer('editor');
    await again;
    clock = 1_000;
    const after = roles.roleOf(USER, M1);
    asked[2]?.answer('reader');
    expect(await after).toBe('reader');
    expect(await roles.roleOf(USER, M1)).toBe('reader');
    expect(asked).toHaveLength(3);
  });

  it('keeps nothing while a deletion runs, nothing asked before its end, and after a failure for a while', async () => {
    const { asked, lookup } = controlledLookup();
    let clock = 0;
    const roles = createRoleCache({ lookup, now: () => clock });
    let finish: (failed: boolean) => void = () => undefined;
    const deletion = roles.holdWhile(
      () =>
        new Promise<void>((resolve, reject) => {
          finish = (failed) => {
            if (failed) {
              reject(new Error('no answer'));
            } else {
              resolve();
            }
          };
        }),
      1_000,
    );
    // Asked while the deletion runs, answered after it ended: kept nowhere.
    const during = roles.roleOf(USER, M1);
    clock = 10_000;
    finish(false);
    await deletion;
    asked[0]?.answer('owner');
    expect(await during).toBe('owner');
    const after = roles.roleOf(USER, M1);
    expect(asked).toHaveLength(2);
    asked[1]?.answer(undefined);
    expect(await after).toBeUndefined();
    expect(await roles.roleOf(USER, M1)).toBeUndefined();
    expect(asked).toHaveLength(2);
    // A deletion that fails holds for its time after it.
    const failing = roles.holdWhile(() => Promise.reject(new Error('no answer')), 1_000);
    await expect(failing).rejects.toThrow('no answer');
    const held = roles.roleOf(USER, M1);
    asked[2]?.answer(undefined);
    await held;
    void roles.roleOf(USER, M1);
    expect(asked).toHaveLength(4);
  });

  it('keeps no failed lookup', async () => {
    let calls = 0;
    const roles = createRoleCache({
      lookup: () => {
        calls += 1;
        return calls === 1 ? Promise.reject(new Error('no answer')) : Promise.resolve('reader');
      },
    });
    await expect(roles.roleOf(USER, M1)).rejects.toThrow('no answer');
    expect(await roles.roleOf(USER, M1)).toBe('reader');
    expect(calls).toBe(2);
  });

  it(`keeps at most ${String(ROLES_KEPT)} roles, the oldest going first`, async () => {
    let calls = 0;
    const roles = createRoleCache({
      lookup: () => {
        calls += 1;
        return Promise.resolve<Role>('reader');
      },
    });
    for (let index = 0; index <= ROLES_KEPT; index += 1) {
      await roles.roleOf(USER, `${M1}-${String(index)}`);
    }
    expect(calls).toBe(ROLES_KEPT + 1);
    // The newest is kept; the oldest went to make room for it.
    await roles.roleOf(USER, `${M1}-${String(ROLES_KEPT)}`);
    expect(calls).toBe(ROLES_KEPT + 1);
    await roles.roleOf(USER, `${M1}-0`);
    expect(calls).toBe(ROLES_KEPT + 2);
  });
});

/** The access data of an app-api as the server makes it, with its kept roles. */
function accessWithRoles() {
  const model = loadArchimateFile(new Uint8Array(readFileSync(ARCHISURANCE))).model;
  const healthyData = memoryHealthyData(
    modelToTriples(model, { baseIri: BASE_IRI, modelId: 'm1' }),
    { clients: [APP_API_CLIENT] },
  );
  const client = createHealthyDataClient({
    baseUrl: new URL('http://healthydata.test'),
    timeoutMs: 1000,
    fetch: healthyData.fetch,
    clientCertificate: memoryCertificate(APP_API_CLIENT.id),
    onBehalfOf: SYSTEM,
  });
  const store = createModelStore(client, {
    writeTimeoutMs: 1000,
    maxBodyBytes: 64 * 1024 * 1024,
    tripleBudget: 200_000,
  });
  let ids = 0;
  return createAccessData({
    client,
    store,
    baseIri: BASE_IRI,
    now: () => NOW,
    newId: () => `0f8fad5b-d9cb-469f-a165-7086772895${String(++ids).padStart(2, '0')}`,
  });
}

const user = (name: string, level: 'user' | 'admin' = 'user') =>
  ({
    email: `${name}@example.org`,
    displayName: name,
    level,
    passwordHash: 'scrypt$131072$8$1$c2FsdA$aGFzaA',
    mustChangePassword: false,
  }) as const;

describe('what the access data forgets the kept roles at (#245)', () => {
  it('forgets after a write that succeeded, and holds after one that failed', async () => {
    const data = accessWithRoles();
    const forget = vi.spyOn(data.roles, 'forget');
    const hold = vi.spyOn(data.roles, 'hold');
    await data.access.ensureRegistry(SYSTEM);
    const kim = await data.access.createUser(user('kim'), SYSTEM);
    await data.grants.setGrant({ model: M1, user: kim.iri, role: 'owner' }, SYSTEM);
    expect(hold).not.toHaveBeenCalled();
    const forgotten = forget.mock.calls.length;
    // The last owner stays: a refused write, which holds, as a failed one may still be stored.
    await expect(
      data.grants.setGrant({ model: M1, user: kim.iri, role: 'reader' }, SYSTEM),
    ).rejects.toMatchObject({ code: 'LastOwner' });
    expect(hold).toHaveBeenCalledTimes(1);
    expect(forget.mock.calls.length).toBe(forgotten);
  });

  it("holds while a model's deletion runs, and forgets at its announcement", async () => {
    const data = accessWithRoles();
    const forget = vi.spyOn(data.roles, 'forget');
    const holdWhile = vi.spyOn(data.roles, 'holdWhile');
    expect(await data.whileDeleting(() => Promise.resolve('deleted'))).toBe('deleted');
    expect(holdWhile).toHaveBeenCalledTimes(1);
    data.changes.publish({ kind: 'deleted', model: M1 });
    expect(forget).toHaveBeenCalled();
  });

  it('answers the authorization with the kept roles', async () => {
    const data = accessWithRoles();
    await data.access.ensureRegistry(SYSTEM);
    const kim = await data.access.createUser(user('kim'), SYSTEM);
    await data.grants.setGrant({ model: M1, user: kim.iri, role: 'editor' }, SYSTEM);
    const lookups = vi.spyOn(data.grants, 'roleOf');
    expect(await data.authority.roleOf(kim.iri, M1)).toBe('editor');
    expect(await data.authority.roleOf(kim.iri, M1)).toBe('editor');
    expect(lookups).toHaveBeenCalledTimes(1);
  });
});

describe('every write of grants forgets the kept roles (#245)', () => {
  it('when a grant is given, changed, and taken', async () => {
    const { access, grants, roles } = accessWithRoles();
    await access.ensureRegistry(SYSTEM);
    const kim = await access.createUser(user('kim'), SYSTEM);
    expect(await roles.roleOf(kim.iri, M1)).toBeUndefined();
    await grants.setGrant({ model: M1, user: kim.iri, role: 'reader' }, SYSTEM);
    expect(await roles.roleOf(kim.iri, M1)).toBe('reader');
    await grants.setGrant({ model: M1, user: kim.iri, role: 'editor' }, SYSTEM);
    expect(await roles.roleOf(kim.iri, M1)).toBe('editor');
    await grants.removeGrant(M1, kim.iri, SYSTEM);
    expect(await roles.roleOf(kim.iri, M1)).toBeUndefined();
  });

  it('when the grants of a deleted user are taken over', async () => {
    const { access, grants, roles } = accessWithRoles();
    await access.ensureRegistry(SYSTEM);
    const admin = await access.createUser(user('root', 'admin'), SYSTEM);
    const solo = await access.createUser(user('solo'), SYSTEM);
    await grants.setGrant({ model: M1, user: solo.iri, role: 'owner' }, SYSTEM);
    expect(await roles.roleOf(admin.iri, M1)).toBeUndefined();
    await access.deleteUser(solo.id, admin.iri);
    expect(await roles.roleOf(admin.iri, M1)).toBe('owner');
  });

  it('when the models without an owner are adopted, and the orphans removed', async () => {
    const { access, grants, roles } = accessWithRoles();
    await access.ensureRegistry(SYSTEM);
    const admin = await access.createUser(user('root', 'admin'), SYSTEM);
    expect(await roles.roleOf(admin.iri, M1)).toBeUndefined();
    await grants.adoptOwnerless(admin.iri, SYSTEM);
    expect(await roles.roleOf(admin.iri, M1)).toBe('owner');
    await grants.setGrant({ model: GONE, user: admin.iri, role: 'reader' }, SYSTEM);
    expect(await roles.roleOf(admin.iri, GONE)).toBe('reader');
    await grants.cleanupOrphans(admin.iri);
    expect(await roles.roleOf(admin.iri, GONE)).toBeUndefined();
  });
});

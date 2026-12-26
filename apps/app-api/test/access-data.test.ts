// The kept roles of the access data (performance plan F1, #245; decision 4): the authorization asks
// them, a role is kept for ROLE_KEPT_MS, and every path of the access data that changes a grant
// forgets it, so that a withdrawn grant never comes back; over HealthyData in memory. How an answer
// is kept and forgotten is the cache's (lookup-cache.test.ts).

import { readFileSync } from 'node:fs';

import { loadArchimateFile } from '@webarchi/archimate-io';
import { modelIri, modelToTriples } from '@webarchi/model-rdf';
import { describe, expect, it, vi } from 'vitest';

import { createAccessData, ROLE_KEPT_MS } from '../src/access/access-data.ts';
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

/** The access data of an app-api as the server makes it, with its kept roles. */
function accessWithRoles(rolesNow?: () => number) {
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
    ...(rolesNow === undefined ? {} : { rolesNow }),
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
    const forget = vi.spyOn(data.roles, 'forgetAll');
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
    const forget = vi.spyOn(data.roles, 'forgetAll');
    const holdWhile = vi.spyOn(data.roles, 'holdWhile');
    expect(await data.whileDeleting(() => Promise.resolve('deleted'))).toBe('deleted');
    expect(holdWhile).toHaveBeenCalledTimes(1);
    data.changes.publish({ kind: 'deleted', model: M1 });
    expect(forget).toHaveBeenCalled();
  });

  it(`answers the authorization with the kept roles, for ${String(ROLE_KEPT_MS)} ms`, async () => {
    let clock = 0;
    const data = accessWithRoles(() => clock);
    await data.access.ensureRegistry(SYSTEM);
    const kim = await data.access.createUser(user('kim'), SYSTEM);
    await data.grants.setGrant({ model: M1, user: kim.iri, role: 'editor' }, SYSTEM);
    const lookups = vi.spyOn(data.grants, 'roleOf');
    expect(await data.authority.roleOf(kim.iri, M1)).toBe('editor');
    clock = ROLE_KEPT_MS - 1;
    expect(await data.authority.roleOf(kim.iri, M1)).toBe('editor');
    expect(lookups).toHaveBeenCalledTimes(1);
    clock = ROLE_KEPT_MS;
    expect(await data.authority.roleOf(kim.iri, M1)).toBe('editor');
    expect(lookups).toHaveBeenCalledTimes(2);
  });
});

describe('every write of grants forgets the kept roles (#245)', () => {
  it('when a grant is given, changed, and taken', async () => {
    const { access, grants, authority } = accessWithRoles();
    await access.ensureRegistry(SYSTEM);
    const kim = await access.createUser(user('kim'), SYSTEM);
    expect(await authority.roleOf(kim.iri, M1)).toBeUndefined();
    await grants.setGrant({ model: M1, user: kim.iri, role: 'reader' }, SYSTEM);
    expect(await authority.roleOf(kim.iri, M1)).toBe('reader');
    await grants.setGrant({ model: M1, user: kim.iri, role: 'editor' }, SYSTEM);
    expect(await authority.roleOf(kim.iri, M1)).toBe('editor');
    await grants.removeGrant(M1, kim.iri, SYSTEM);
    expect(await authority.roleOf(kim.iri, M1)).toBeUndefined();
  });

  it('when the grants of a deleted user are taken over', async () => {
    const { access, grants, authority } = accessWithRoles();
    await access.ensureRegistry(SYSTEM);
    const admin = await access.createUser(user('root', 'admin'), SYSTEM);
    const solo = await access.createUser(user('solo'), SYSTEM);
    await grants.setGrant({ model: M1, user: solo.iri, role: 'owner' }, SYSTEM);
    expect(await authority.roleOf(admin.iri, M1)).toBeUndefined();
    await access.deleteUser(solo.id, admin.iri);
    expect(await authority.roleOf(admin.iri, M1)).toBe('owner');
  });

  it('when the models without an owner are adopted, and the orphans removed', async () => {
    const { access, grants, authority } = accessWithRoles();
    await access.ensureRegistry(SYSTEM);
    const admin = await access.createUser(user('root', 'admin'), SYSTEM);
    expect(await authority.roleOf(admin.iri, M1)).toBeUndefined();
    await grants.adoptOwnerless(admin.iri, SYSTEM);
    expect(await authority.roleOf(admin.iri, M1)).toBe('owner');
    await grants.setGrant({ model: GONE, user: admin.iri, role: 'reader' }, SYSTEM);
    expect(await authority.roleOf(admin.iri, GONE)).toBe('reader');
    await grants.cleanupOrphans(admin.iri);
    expect(await authority.roleOf(admin.iri, GONE)).toBeUndefined();
  });
});

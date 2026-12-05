// The grant store (ADR-0016): roles on models as grants under the registry's lock, one per user
// and model; the last owner kept; the owner's grant of a new model as triples for its batch; the
// grants of a deleted user with the deleting admin's takeover; the orphans; and the adoption of
// the models without an owner. Over HealthyData in memory.

import { readFileSync } from 'node:fs';

import { loadArchimateFile } from '@webarchi/archimate-io';
import { modelIri, modelToTriples } from '@webarchi/model-rdf';
import { describe, expect, it } from 'vitest';

import { grantFrom } from '../src/access/grant-triples.ts';
import { createGrantStore, type GrantStore } from '../src/access/grants.ts';
import { createAccessStore, type AccessStore } from '../src/access/store.ts';
import { createHealthyDataClient } from '../src/healthydata/client.ts';
import { createModelStore } from '../src/models/model-store.ts';
import {
  memoryCertificate,
  memoryHealthyData,
  type MemoryHealthyData,
} from '@webarchi/healthydata-client/testing';
import { APP_API_CLIENT, BASE_IRI } from './operations-app.ts';

const ARCHISURANCE = new URL(
  '../../../packages/semantic-install/assets/generated/Archisurance.archimate',
  import.meta.url,
);
const SYSTEM = `${BASE_IRI}actor/system`;
const NOW = new Date('2026-10-31T12:00:00.000Z');
const M1 = modelIri(BASE_IRI, 'm1');
const GONE = modelIri(BASE_IRI, 'gone');

function setUp(): { access: AccessStore; grants: GrantStore; healthyData: MemoryHealthyData } {
  const model = loadArchimateFile(new Uint8Array(readFileSync(ARCHISURANCE))).model;
  const healthyData = memoryHealthyData(
    modelToTriples(model, { baseIri: BASE_IRI, modelId: 'm1' }),
    {
      clients: [APP_API_CLIENT],
    },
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
  const newId = () => `0f8fad5b-d9cb-469f-a165-7086772895${String(++ids).padStart(2, '0')}`;
  const access = createAccessStore({ client, store, baseIri: BASE_IRI, now: () => NOW, newId });
  const grants = createGrantStore({ client, store, baseIri: BASE_IRI, now: () => NOW, newId });
  return { access, grants, healthyData };
}

const user = (name: string) =>
  ({
    email: `${name}@example.org`,
    displayName: name,
    level: 'user',
    passwordHash: 'scrypt$131072$8$1$c2FsdA$aGFzaA',
    mustChangePassword: false,
  }) as const;

describe('the grant store', () => {
  it('gives, changes, and takes roles under the registry, one grant per user and model', async () => {
    const { access, grants } = setUp();
    await access.ensureRegistry(SYSTEM);
    const kim = await access.createUser(user('kim'), SYSTEM);
    const given = await grants.setGrant({ model: M1, user: kim.iri, role: 'reader' }, SYSTEM);
    expect(given).toMatchObject({ model: M1, user: kim.iri, role: 'reader', grantedBy: SYSTEM });
    expect(given.grantedAt).toBe(NOW.toISOString());
    const changed = await grants.setGrant({ model: M1, user: kim.iri, role: 'editor' }, kim.iri);
    expect(changed.id).toBe(given.id);
    expect(changed).toMatchObject({ role: 'editor', grantedBy: kim.iri });
    expect(await grants.grantsOfModel(M1)).toHaveLength(1);
    expect(await grants.grantsOfUser(kim.iri)).toHaveLength(1);
    expect(await grants.roleOf(kim.iri, M1)).toBe('editor');
    expect(await grants.roleOf(kim.iri, GONE)).toBeUndefined();
    expect(await grants.removeGrant(M1, kim.iri, SYSTEM)).toBe(true);
    expect(await grants.removeGrant(M1, kim.iri, SYSTEM)).toBe(false);
    expect(await grants.roleOf(kim.iri, M1)).toBeUndefined();
    expect(await grants.modelExists(M1)).toBe(true);
    expect(await grants.modelExists(GONE)).toBe(false);
  });

  it('keeps the last owner of a model', async () => {
    const { access, grants } = setUp();
    await access.ensureRegistry(SYSTEM);
    const one = await access.createUser(user('one'), SYSTEM);
    const two = await access.createUser(user('two'), SYSTEM);
    await grants.setGrant({ model: M1, user: one.iri, role: 'owner' }, SYSTEM);
    await expect(
      grants.setGrant({ model: M1, user: one.iri, role: 'reader' }, SYSTEM),
    ).rejects.toMatchObject({ code: 'LastOwner' });
    await expect(grants.removeGrant(M1, one.iri, SYSTEM)).rejects.toMatchObject({
      code: 'LastOwner',
    });
    await grants.setGrant({ model: M1, user: two.iri, role: 'owner' }, one.iri);
    expect(
      (await grants.setGrant({ model: M1, user: one.iri, role: 'reader' }, two.iri)).role,
    ).toBe('reader');
    await expect(grants.removeGrant(M1, two.iri, one.iri)).rejects.toMatchObject({
      code: 'LastOwner',
    });
    expect(await grants.removeGrant(M1, one.iri, two.iri)).toBe(true);
    expect((await grants.grantsOfModel(M1)).map((grant) => grant.user)).toEqual([two.iri]);
  });

  it("writes the owner's grant of a new model as triples that form a grant", () => {
    const { grants } = setUp();
    const owner = `${BASE_IRI}user/7c9e6679-7425-40de-944b-e07fc1f90ae7`;
    const triples = grants.ownerGrantTriples(M1, owner, NOW.toISOString());
    expect(triples).toHaveLength(6);
    const subject = triples[0]?.subject ?? '';
    expect(subject).toMatch(new RegExp(`^${BASE_IRI}access/grant/[0-9a-f-]{36}$`));
    const grant = grantFrom(
      BASE_IRI,
      subject,
      triples.map((triple) => ({
        predicate: triple.predicate,
        object: triple.object.value,
      })),
    );
    expect(grant).toMatchObject({ model: M1, user: owner, role: 'owner', grantedBy: owner });
  });

  it("deletes a user's grants with the user, and the deleting admin takes the models owned alone", async () => {
    const { access, grants } = setUp();
    await access.ensureRegistry(SYSTEM);
    const admin = await access.createUser({ ...user('root'), level: 'admin' }, SYSTEM);
    const solo = await access.createUser(user('solo'), SYSTEM);
    const shared = await access.createUser(user('shared'), SYSTEM);
    const other = await access.createUser(user('other'), SYSTEM);
    await grants.setGrant({ model: M1, user: solo.iri, role: 'owner' }, SYSTEM);
    await grants.setGrant({ model: M1, user: shared.iri, role: 'reader' }, SYSTEM);
    await grants.setGrant({ model: GONE, user: solo.iri, role: 'owner' }, SYSTEM);
    await grants.setGrant({ model: GONE, user: other.iri, role: 'owner' }, SYSTEM);
    // The admin reads m1 already: the takeover turns that grant into the owner grant (one grant
    // per user and model), under its own ID.
    const reading = await grants.setGrant({ model: M1, user: admin.iri, role: 'reader' }, SYSTEM);
    await access.deleteUser(solo.id, admin.iri);
    expect(await grants.grantsOfUser(solo.iri)).toEqual([]);
    // m1: solo was the only owner, so the admin took it over; shared keeps the reader grant.
    const onM1 = await grants.grantsOfModel(M1);
    expect(onM1.find((grant) => grant.user === admin.iri)).toMatchObject({
      id: reading.id,
      role: 'owner',
    });
    expect(onM1.map((grant) => [grant.user, grant.role, grant.grantedBy])).toEqual(
      expect.arrayContaining([
        [shared.iri, 'reader', SYSTEM],
        [admin.iri, 'owner', admin.iri],
      ]),
    );
    expect(onM1).toHaveLength(2);
    // gone: other owns it too, so nothing is taken over.
    expect((await grants.grantsOfModel(GONE)).map((grant) => grant.user)).toEqual([other.iri]);
  });

  it('removes the orphans and adopts the models without an owner', async () => {
    const { access, grants } = setUp();
    await access.ensureRegistry(SYSTEM);
    const admin = await access.createUser({ ...user('root'), level: 'admin' }, SYSTEM);
    const kim = await access.createUser(user('kim'), SYSTEM);
    // The admin edits m1 already: the adoption turns that grant into the owner grant.
    const editing = await grants.setGrant({ model: M1, user: admin.iri, role: 'editor' }, SYSTEM);
    expect(await grants.adoptOwnerless(admin.iri, SYSTEM)).toBe(1);
    expect(await grants.adoptOwnerless(admin.iri, SYSTEM)).toBe(0);
    expect(await grants.grantsOfModel(M1)).toMatchObject([
      { id: editing.id, user: admin.iri, role: 'owner', grantedBy: SYSTEM },
    ]);
    // An orphan by its model, and one by its user.
    await grants.setGrant({ model: GONE, user: kim.iri, role: 'reader' }, SYSTEM);
    await grants.setGrant({ model: M1, user: kim.iri, role: 'reader' }, SYSTEM);
    await access.deleteUser(kim.id, admin.iri);
    expect((await grants.listAll()).map((grant) => grant.model).sort()).toEqual([M1]);
    await grants.setGrant({ model: GONE, user: admin.iri, role: 'reader' }, SYSTEM);
    expect(await grants.cleanupOrphans(admin.iri)).toBe(1);
    expect(await grants.cleanupOrphans(admin.iri)).toBe(0);
    expect((await grants.listAll()).map((grant) => grant.model)).toEqual([M1]);
  });
});

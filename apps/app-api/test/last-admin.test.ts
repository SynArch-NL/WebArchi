// The last enabled admin with a second admin beside it (ADR-0016; issue #323): an admin that is
// disabled or deleted is no admin that remains, so the one enabled admin still stays one, whatever
// would take the level or the state away; with a second enabled admin each of them may go, and an
// admin who is disabled already is no last admin. Over HealthyData in memory.

import { ACC_TERMS } from '@webarchi/core';
import type { RdfTriple } from '@webarchi/model-rdf';
import { describe, expect, it } from 'vitest';

import { createAccessStore, type AccessStore, type User } from '../src/access/store.ts';
import { createHealthyDataClient } from '../src/healthydata/client.ts';
import { createModelStore } from '../src/models/model-store.ts';
import {
  memoryCertificate,
  memoryHealthyData,
  type MemoryHealthyData,
} from '@webarchi/healthydata-client/testing';
import { APP_API_CLIENT, BASE_IRI } from './operations-app.ts';

const SYSTEM = `${BASE_IRI}actor/system`;
const NOW = new Date('2026-12-04T12:00:00.000Z');

/** A store over HealthyData in memory with the given triples stored. */
function storeOver(triples: readonly RdfTriple[] = []): {
  store: AccessStore;
  healthyData: MemoryHealthyData;
} {
  const healthyData = memoryHealthyData(triples, { clients: [APP_API_CLIENT] });
  const client = createHealthyDataClient({
    baseUrl: new URL('http://healthydata.test'),
    timeoutMs: 1000,
    fetch: healthyData.fetch,
    clientCertificate: memoryCertificate(APP_API_CLIENT.id),
    onBehalfOf: SYSTEM,
  });
  let ids = 0;
  const store = createAccessStore({
    client,
    store: createModelStore(client, {
      writeTimeoutMs: 1000,
      maxBodyBytes: 64 * 1024 * 1024,
      tripleBudget: 200_000,
    }),
    baseIri: BASE_IRI,
    now: () => NOW,
    newId: () => `0f8fad5b-d9cb-469f-a165-7086772895${String(++ids).padStart(2, '0')}`,
  });
  return { store, healthyData };
}

/** A store with the registry and two admins, `first` and `second`, and a user beside them. */
async function twoAdmins(): Promise<{
  store: AccessStore;
  healthyData: MemoryHealthyData;
  first: User;
  second: User;
  user: User;
}> {
  const { store, healthyData } = storeOver();
  await store.ensureRegistry(SYSTEM);
  const create = (name: string, level: 'admin' | 'user') =>
    store.createUser(
      {
        email: `${name}@example.org`,
        displayName: name,
        level,
        passwordHash: 'scrypt$131072$8$1$c2FsdA$aGFzaA',
        mustChangePassword: false,
      },
      SYSTEM,
    );
  return {
    store,
    healthyData,
    first: await create('first', 'admin'),
    second: await create('second', 'admin'),
    user: await create('user', 'user'),
  };
}

/** Everything that takes an admin away, each on a store of its own. */
const TAKES_AWAY: readonly (readonly [
  string,
  (store: AccessStore, user: User) => Promise<User>,
])[] = [
  ['a demotion to a user', (store, user) => store.updateUser(user.id, { level: 'user' }, SYSTEM)],
  [
    'a demotion to a model admin',
    (store, user) => store.updateUser(user.id, { level: 'model-admin' }, SYSTEM),
  ],
  ['disabling', (store, user) => store.updateUser(user.id, { enabled: false }, SYSTEM)],
  ['a deletion', (store, user) => store.deleteUser(user.id, SYSTEM)],
];

describe('the last enabled admin beside a second admin (issue #323)', () => {
  for (const [what, take] of TAKES_AWAY) {
    it(`stays one through ${what} while the second admin is disabled`, async () => {
      const { store, first, second } = await twoAdmins();
      // The second admin keeps the level and is disabled: no admin who can sign in remains.
      const disabled = await store.updateUser(second.id, { enabled: false }, first.iri);
      expect(disabled).toMatchObject({ level: 'admin', enabled: false });
      await expect(take(store, first)).rejects.toMatchObject({ code: 'LastAdmin' });
      expect(await store.userById(first.id)).toEqual(first);
    });

    it(`stays one through ${what} while the second admin is deleted`, async () => {
      const { store, first, second } = await twoAdmins();
      // The tombstone keeps the level of the admin it was.
      const gone = await store.deleteUser(second.id, first.iri);
      expect(gone).toMatchObject({ level: 'admin', enabled: false, deletedAt: NOW.toISOString() });
      await expect(take(store, first)).rejects.toMatchObject({ code: 'LastAdmin' });
      expect(await store.userById(first.id)).toEqual(first);
    });

    it(`stays one through ${what} while the second admin is demoted`, async () => {
      const { store, first, second } = await twoAdmins();
      await store.updateUser(second.id, { level: 'model-admin' }, first.iri);
      await expect(take(store, first)).rejects.toMatchObject({ code: 'LastAdmin' });
      expect(await store.userById(first.id)).toEqual(first);
    });

    it(`goes through ${what} while the second admin is enabled, who then stays`, async () => {
      const { store, first, second } = await twoAdmins();
      await take(store, first);
      await expect(take(store, second)).rejects.toMatchObject({ code: 'LastAdmin' });
      expect(await store.userById(second.id)).toEqual(second);
    });
  }

  for (const [what, take] of TAKES_AWAY) {
    it(`stays one through ${what} beside a deleted admin that is stored as enabled`, async () => {
      // The store disables the user that it deletes, so its own writes leave no tombstone that
      // is enabled. The deletion counts by itself all the same: with the stored state changed
      // by hand, the tombstone is still no admin that remains.
      const { store: before, healthyData, first, second } = await twoAdmins();
      await before.deleteUser(second.id, first.iri);
      const { store } = storeOver(
        healthyData
          .stored()
          .map(({ triple }) =>
            triple.subject === second.iri && triple.predicate === ACC_TERMS.enabled
              ? { ...triple, object: { ...triple.object, value: 'true' } }
              : triple,
          ),
      );
      expect(await store.userById(second.id)).toMatchObject({
        level: 'admin',
        enabled: true,
        deletedAt: NOW.toISOString(),
      });
      await expect(take(store, first)).rejects.toMatchObject({ code: 'LastAdmin' });
      expect(await store.userById(first.id)).toEqual(first);
    });
  }

  it('counts the second admin again once it is enabled again', async () => {
    const { store, first, second } = await twoAdmins();
    await store.updateUser(second.id, { enabled: false }, first.iri);
    await expect(store.deleteUser(first.id, SYSTEM)).rejects.toMatchObject({ code: 'LastAdmin' });
    await store.updateUser(second.id, { enabled: true }, first.iri);
    expect(await store.deleteUser(first.id, second.iri)).toMatchObject({ enabled: false });
  });

  it('lets a disabled admin be demoted and deleted beside the one enabled admin', async () => {
    // An admin who is disabled already is no last admin: taking it away leaves the enabled one.
    const { store, first, second } = await twoAdmins();
    await store.updateUser(second.id, { enabled: false }, first.iri);
    expect((await store.updateUser(second.id, { level: 'user' }, first.iri)).level).toBe('user');
    const other = await twoAdmins();
    await other.store.updateUser(other.second.id, { enabled: false }, other.first.iri);
    expect(await other.store.deleteUser(other.second.id, other.first.iri)).toMatchObject({
      deletedAt: NOW.toISOString(),
    });
  });

  it('counts no user and no model admin as an admin that remains', async () => {
    // The user beside the admins is enabled and no admin: it keeps nobody from being the last.
    const { store, first, second, user } = await twoAdmins();
    await store.updateUser(user.id, { level: 'model-admin' }, first.iri);
    await store.deleteUser(second.id, first.iri);
    await expect(store.deleteUser(first.id, SYSTEM)).rejects.toMatchObject({ code: 'LastAdmin' });
  });
});

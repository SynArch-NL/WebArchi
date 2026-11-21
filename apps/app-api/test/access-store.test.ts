// The access store over HealthyData in memory (ADR-0016): the registry created once, users with
// their credentials, the address unique also when two creates race, and the credential version
// that a password change, ending the sessions, and disabling raise.

import { ACC_TERMS, registryIri, userIri } from '@webarchi/core';
import { describe, expect, it } from 'vitest';

import { AccessError, createAccessStore, type AccessStore } from '../src/access/store.ts';
import { createHealthyDataClient } from '../src/healthydata/client.ts';
import { createModelStore } from '../src/models/model-store.ts';
import {
  memoryCertificate,
  memoryHealthyData,
  type MemoryHealthyData,
  type MemoryHealthyDataOptions,
} from './memory-healthydata.ts';
import { APP_API_CLIENT, BASE_IRI } from './operations-app.ts';

const SYSTEM = `${BASE_IRI}actor/system`;
const NOW = new Date('2026-10-30T12:00:00.000Z');
const UNKNOWN_USER = '7c9e6679-7425-40de-944b-e07fc1f90ae7';

function storeOver(memoryOptions: MemoryHealthyDataOptions = {}): {
  store: AccessStore;
  healthyData: MemoryHealthyData;
} {
  const healthyData = memoryHealthyData([], { clients: [APP_API_CLIENT], ...memoryOptions });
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

const NEW_USER = {
  email: 'Jip@Example.org',
  displayName: 'Jip',
  level: 'user' as const,
  passwordHash: 'scrypt$131072$8$1$c2FsdA$aGFzaA',
  mustChangePassword: true,
};

describe('the access store', () => {
  it('creates the registry once, with the system actor as its last change', async () => {
    const { store, healthyData } = storeOver();
    expect(await store.hasUsers()).toBe(false);
    await store.ensureRegistry(SYSTEM);
    await store.ensureRegistry(SYSTEM);
    const registry = healthyData
      .stored()
      .filter((item) => item.triple.subject === registryIri(BASE_IRI));
    expect(registry).toHaveLength(3);
    expect(
      registry.find((item) => item.triple.predicate === ACC_TERMS.lastChangedBy)?.triple.object,
    ).toEqual({ termType: 'iri', value: SYSTEM });
  });

  it('refuses to write a user before the registry exists', async () => {
    const { store } = storeOver();
    await expect(store.createUser(NEW_USER, SYSTEM)).rejects.toThrow(/registry/);
  });

  it('stores a user with its credential and its address in lower case, and reads it back by ID and by address', async () => {
    const { store } = storeOver();
    await store.ensureRegistry(SYSTEM);
    const created = await store.createUser(NEW_USER, SYSTEM);
    expect(created).toEqual({
      id: '0f8fad5b-d9cb-469f-a165-708677289501',
      iri: userIri(BASE_IRI, '0f8fad5b-d9cb-469f-a165-708677289501'),
      displayName: 'Jip',
      email: 'jip@example.org',
      level: 'user',
      enabled: true,
      credentialVersion: 0,
      createdAt: NOW.toISOString(),
      createdBy: SYSTEM,
    });
    expect(await store.userById(created.id)).toEqual(created);
    expect(await store.userByEmail(' JIP@example.ORG ')).toEqual(created);
    expect(await store.userByEmail('nobody@example.org')).toBeUndefined();
    expect(await store.userById('7c9e6679-7425-40de-944b-e07fc1f90ae7')).toBeUndefined();
    expect(await store.credentialOf(created)).toEqual({
      passwordHash: NEW_USER.passwordHash,
      mustChangePassword: true,
      passwordChangedAt: NOW.toISOString(),
    });
    expect(await store.hasUsers()).toBe(true);
    expect((await store.listUsers()).map((user) => user.email)).toEqual(['jip@example.org']);
    // The address is unverified until a code sent to it is entered; the first admin's counts at once.
    expect(created.emailVerifiedAt).toBeUndefined();
    const verified = await store.markEmailVerified(created.id, created.iri);
    expect(verified.emailVerifiedAt).toBe(NOW.toISOString());
    expect(await store.markEmailVerified(created.id, created.iri)).toEqual(verified);
    const admin = await store.createUser(
      { ...NEW_USER, email: 'admin@example.org', emailVerified: true },
      SYSTEM,
    );
    expect(admin.emailVerifiedAt).toBe(NOW.toISOString());
  });

  it('refuses an address that another user has, in any case', async () => {
    const { store } = storeOver();
    await store.ensureRegistry(SYSTEM);
    await store.createUser(NEW_USER, SYSTEM);
    await expect(
      store.createUser({ ...NEW_USER, email: ' jIp@EXAMPLE.org ' }, SYSTEM),
    ).rejects.toMatchObject({
      code: 'EmailTaken',
    });
    expect((await store.listUsers()).length).toBe(1);
  });

  it('stores a display name on one line and refuses one without a visible character, at a create and at a change', async () => {
    const { store } = storeOver();
    await store.ensureRegistry(SYSTEM);
    const created = await store.createUser(
      { ...NEW_USER, displayName: ' Mila\r\n Jansen\t' },
      SYSTEM,
    );
    expect(created.displayName).toBe('Mila Jansen');
    expect((await store.userById(created.id))?.displayName).toBe('Mila Jansen');
    for (const displayName of ['', ' \n ', '\u200B']) {
      await expect(
        store.createUser({ ...NEW_USER, email: 'other@example.org', displayName }, SYSTEM),
        JSON.stringify(displayName),
      ).rejects.toMatchObject({ code: 'ValidationFailed' });
      await expect(
        store.updateUser(created.id, { displayName }, SYSTEM),
        JSON.stringify(displayName),
      ).rejects.toMatchObject({ code: 'ValidationFailed' });
    }
    const changed = await store.updateUser(created.id, { displayName: 'Mila\nde Vries' }, SYSTEM);
    expect(changed.displayName).toBe('Mila de Vries');
    expect((await store.userById(created.id))?.displayName).toBe('Mila de Vries');
    // A change of a user that does not exist is refused for its name before the user is read.
    await expect(
      store.updateUser('no-such-user', { displayName: '\u200B' }, SYSTEM),
    ).rejects.toMatchObject({ code: 'ValidationFailed' });
    expect((await store.listUsers()).length).toBe(1);
  });

  it('refuses the address when a competing create stored it between the read and the dry run', async () => {
    // Another instance stores the same address after this one's uniqueness read: its dry run
    // meets the replaced registry (409), the change is built again, and the read then finds it.
    const race: { competitor: AccessStore | undefined; done: boolean } = {
      competitor: undefined,
      done: false,
    };
    const { store, healthyData } = storeOver({
      beforeDryRun: async () => {
        if (!race.done && race.competitor !== undefined) {
          race.done = true;
          await race.competitor.createUser({ ...NEW_USER, displayName: 'The other Jip' }, SYSTEM);
        }
      },
    });
    // The registry first, before the competitor exists: its own dry run must not race.
    await store.ensureRegistry(SYSTEM);
    const client = createHealthyDataClient({
      baseUrl: new URL('http://healthydata.test'),
      timeoutMs: 1000,
      fetch: healthyData.fetch,
      clientCertificate: memoryCertificate(APP_API_CLIENT.id),
      onBehalfOf: SYSTEM,
    });
    race.competitor = createAccessStore({
      client,
      store: createModelStore(client, {
        writeTimeoutMs: 1000,
        maxBodyBytes: 64 * 1024 * 1024,
        tripleBudget: 200_000,
      }),
      baseIri: BASE_IRI,
      now: () => NOW,
      newId: () => '7c9e6679-7425-40de-944b-e07fc1f90ae7',
    });
    await expect(store.createUser(NEW_USER, SYSTEM)).rejects.toMatchObject({
      code: 'EmailTaken',
    });
    const users = await store.listUsers();
    expect(users.map((user) => user.displayName)).toEqual(['The other Jip']);
  });

  it('raises the credential version when the password changes, the sessions end, or the user is disabled', async () => {
    const { store } = storeOver();
    await store.ensureRegistry(SYSTEM);
    const created = await store.createUser(NEW_USER, SYSTEM);
    const admin = `${BASE_IRI}user/7c9e6679-7425-40de-944b-e07fc1f90ae7`;
    const changed = await store.setPassword(
      created.id,
      'scrypt$131072$8$1$bmV3$bmV3',
      false,
      admin,
    );
    expect(changed.credentialVersion).toBe(1);
    expect(await store.credentialOf(changed)).toMatchObject({
      passwordHash: 'scrypt$131072$8$1$bmV3$bmV3',
      mustChangePassword: false,
    });
    expect((await store.endSessions(created.id, created.iri)).credentialVersion).toBe(2);
    const disabled = await store.setEnabled(created.id, false, admin);
    expect(disabled).toMatchObject({ enabled: false, credentialVersion: 3 });
    // Enabling again ends no session.
    expect(await store.setEnabled(created.id, true, admin)).toMatchObject({
      enabled: true,
      credentialVersion: 3,
    });
    await expect(
      store.setPassword('7c9e6679-7425-40de-944b-e07fc1f90ae7', 'x', false, admin),
    ).rejects.toMatchObject({
      code: 'UserNotFound',
    });
    expect(await store.userById(created.id)).toMatchObject({ credentialVersion: 3, enabled: true });
  });

  it('changes a user, deletes one as a tombstone that frees the address, and keeps the last enabled admin', async () => {
    const { store } = storeOver();
    await store.ensureRegistry(SYSTEM);
    const root = await store.createUser(
      { ...NEW_USER, email: 'root@example.org', displayName: 'Root', level: 'admin' },
      SYSTEM,
    );
    const jip = await store.markEmailVerified(
      (await store.createUser(NEW_USER, SYSTEM)).id,
      SYSTEM,
    );

    const changed = await store.updateUser(
      jip.id,
      { displayName: 'Jip F.', level: 'model-admin' },
      root.iri,
    );
    expect(changed).toMatchObject({
      displayName: 'Jip F.',
      email: 'jip@example.org',
      emailVerifiedAt: NOW.toISOString(),
      level: 'model-admin',
      credentialVersion: 0,
    });
    // A new address is unverified and must be free; the same address keeps its verification.
    await expect(
      store.updateUser(jip.id, { email: 'ROOT@example.org' }, root.iri),
    ).rejects.toMatchObject({ code: 'EmailTaken' });
    const moved = await store.updateUser(jip.id, { email: 'Jip.F@Example.org' }, root.iri);
    expect(moved.email).toBe('jip.f@example.org');
    expect(moved.emailVerifiedAt).toBeUndefined();
    expect((await store.updateUser(jip.id, { email: 'jip.f@example.org' }, root.iri)).email).toBe(
      'jip.f@example.org',
    );
    // The first admin's address, verified by configuration.
    const given = await store.setVerifiedEmail(jip.id, 'jip@example.org', SYSTEM);
    expect(given).toMatchObject({ email: 'jip@example.org', emailVerifiedAt: NOW.toISOString() });
    await expect(store.setVerifiedEmail(jip.id, 'root@example.org', SYSTEM)).rejects.toMatchObject({
      code: 'EmailTaken',
    });
    expect(await store.updateUser(jip.id, { enabled: false }, root.iri)).toMatchObject({
      enabled: false,
      credentialVersion: 1,
    });
    expect(await store.updateUser(jip.id, { enabled: true }, root.iri)).toMatchObject({
      enabled: true,
      credentialVersion: 1,
    });

    // The last enabled admin stays one, whatever takes the level or the state away.
    for (const attempt of [
      () => store.updateUser(root.id, { level: 'user' }, SYSTEM),
      () => store.updateUser(root.id, { enabled: false }, SYSTEM),
      () => store.deleteUser(root.id, SYSTEM),
    ]) {
      await expect(attempt()).rejects.toMatchObject({ code: 'LastAdmin' });
    }
    await store.updateUser(jip.id, { level: 'admin' }, root.iri);
    expect((await store.updateUser(root.id, { level: 'user' }, jip.iri)).level).toBe('user');

    // The tombstone: the credential and the address gone, the name kept, the address free again.
    const gone = await store.deleteUser(root.id, jip.iri);
    expect(gone).toMatchObject({
      displayName: 'Root',
      enabled: false,
      credentialVersion: 1,
      deletedAt: NOW.toISOString(),
    });
    expect(gone.email).toBeUndefined();
    expect(await store.credentialOf(gone)).toBeUndefined();
    expect(await store.userByEmail('root@example.org')).toBeUndefined();
    expect(await store.userById(root.id)).toEqual(gone);
    expect((await store.listUsers()).map((user) => user.email)).toEqual(['jip@example.org']);
    expect(
      (await store.listUsers({ includeDeleted: true })).map((user) => user.displayName),
    ).toEqual(['Jip F.', 'Root']);
    expect(await store.deleteUser(root.id, jip.iri)).toEqual(gone);
    await expect(store.updateUser(root.id, { displayName: 'Back' }, jip.iri)).rejects.toMatchObject(
      { code: 'UserNotFound' },
    );
    const again = await store.createUser({ ...NEW_USER, email: 'root@example.org' }, jip.iri);
    expect(again.id).not.toBe(root.id);
    await expect(
      store.updateUser('7c9e6679-7425-40de-944b-e07fc1f90ae7', { displayName: 'x' }, SYSTEM),
    ).rejects.toMatchObject({ code: 'UserNotFound' });
  });

  it('names the stored triples of a user that do not form one', async () => {
    const { store, healthyData } = storeOver();
    await store.ensureRegistry(SYSTEM);
    const created = await store.createUser(NEW_USER, SYSTEM);
    healthyData.remove(
      (triple) => triple.subject === created.iri && triple.predicate === ACC_TERMS.level,
    );
    await expect(store.userById(created.id)).rejects.toBeInstanceOf(AccessError);
    await expect(store.userById(created.id)).rejects.toMatchObject({ code: 'StoredUserInvalid' });
  });
});

describe('the registry lock before the reads it protects (the review of pull request B)', () => {
  it('refuses the address when a competing create lands between the registry read and the uniqueness read', async () => {
    // The competitor commits while this instance reads the registry, before its uniqueness read:
    // the registry this instance read is replaced, so its dry run meets a 409, the change is built
    // again, and the uniqueness read then finds the competitor's user. Read in the other order, the
    // uniqueness read would have passed and the registry read would have taken the new registry.
    const race: { competitor: AccessStore | undefined; done: boolean } = {
      competitor: undefined,
      done: false,
    };
    const { store, healthyData } = storeOver({
      beforeCall: async (request) => {
        if (
          !race.done &&
          race.competitor !== undefined &&
          request.method === 'GET' &&
          decodeURIComponent(request.url).includes(registryIri(BASE_IRI))
        ) {
          race.done = true;
          await race.competitor.createUser({ ...NEW_USER, displayName: 'The other Jip' }, SYSTEM);
        }
      },
    });
    await store.ensureRegistry(SYSTEM);
    const client = createHealthyDataClient({
      baseUrl: new URL('http://healthydata.test'),
      timeoutMs: 1000,
      fetch: healthyData.fetch,
      clientCertificate: memoryCertificate(APP_API_CLIENT.id),
      onBehalfOf: SYSTEM,
    });
    race.competitor = createAccessStore({
      client,
      store: createModelStore(client, {
        writeTimeoutMs: 1000,
        maxBodyBytes: 64 * 1024 * 1024,
        tripleBudget: 200_000,
      }),
      baseIri: BASE_IRI,
      now: () => NOW,
      newId: () => '7c9e6679-7425-40de-944b-e07fc1f90ae8',
    });
    await expect(store.createUser(NEW_USER, SYSTEM)).rejects.toMatchObject({
      code: 'EmailTaken',
    });
    expect(race.done).toBe(true);
    expect((await store.listUsers()).map((user) => user.displayName)).toEqual(['The other Jip']);
  });
});

describe('the external identities of the access store (iteration 20b)', () => {
  const ISSUER = 'https://login.example/tenant/v2.0';

  it('links an identity to a user, numbered from 0, finds the user by it, and unlinks it', async () => {
    const { store } = storeOver();
    await store.ensureRegistry(SYSTEM);
    const user = await store.createUser(NEW_USER, SYSTEM);
    expect(await store.identitiesOf(user.id)).toEqual([]);
    expect(await store.userByIdentity(ISSUER, 'sub-1')).toBeUndefined();
    const first = await store.linkIdentity(user.id, { issuer: ISSUER, subject: 'sub-1' }, SYSTEM);
    expect(first).toEqual({
      iri: `${user.iri}/identity/0`,
      index: 0,
      issuer: ISSUER,
      subject: 'sub-1',
      linkedAt: NOW.toISOString(),
      linkedBy: SYSTEM,
      userIri: user.iri,
    });
    const second = await store.linkIdentity(user.id, { issuer: ISSUER, subject: 'sub-2' }, SYSTEM);
    expect(second.index).toBe(1);
    expect((await store.identitiesOf(user.id)).map((each) => each.subject)).toEqual([
      'sub-1',
      'sub-2',
    ]);
    expect((await store.userByIdentity(ISSUER, 'sub-2'))?.user.id).toBe(user.id);
    // The same subject at another issuer is another identity.
    expect(await store.userByIdentity('https://other.example', 'sub-2')).toBeUndefined();
    await store.unlinkIdentity(user.id, 0, SYSTEM);
    expect((await store.identitiesOf(user.id)).map((each) => each.index)).toEqual([1]);
    expect(await store.userByIdentity(ISSUER, 'sub-1')).toBeUndefined();
    await expect(store.unlinkIdentity(user.id, 0, SYSTEM)).rejects.toMatchObject({
      code: 'IdentityNotFound',
    });
  });

  it('writes a user disabled from the start when asked', async () => {
    const { store } = storeOver();
    await store.ensureRegistry(SYSTEM);
    const user = await store.createUser({ ...NEW_USER, enabled: false }, SYSTEM);
    expect(user.enabled).toBe(false);
    expect((await store.userById(user.id))?.enabled).toBe(false);
    expect((await store.createUser({ ...NEW_USER, email: 'on@example.org' }, SYSTEM)).enabled).toBe(
      true,
    );
  });

  it('writes a user with its identity in one change, and refuses an identity in use', async () => {
    const { store } = storeOver();
    await store.ensureRegistry(SYSTEM);
    const identity = { issuer: ISSUER, subject: 'sub-provisioned' };
    const user = await store.createUser({ ...NEW_USER, identity }, SYSTEM);
    expect((await store.identitiesOf(user.id)).map((each) => [each.index, each.subject])).toEqual([
      [0, 'sub-provisioned'],
    ]);
    expect((await store.userByIdentity(ISSUER, 'sub-provisioned'))?.user.id).toBe(user.id);
    await expect(
      store.createUser({ ...NEW_USER, email: 'other@example.org', identity }, SYSTEM),
    ).rejects.toMatchObject({ code: 'IdentityTaken' });
    expect(await store.userByEmail('other@example.org')).toBeUndefined();
  });

  it('keeps an identity unique among the users that are not deleted', async () => {
    const { store } = storeOver();
    await store.ensureRegistry(SYSTEM);
    const jip = await store.createUser(NEW_USER, SYSTEM);
    const mila = await store.createUser({ ...NEW_USER, email: 'mila@example.org' }, SYSTEM);
    await store.linkIdentity(jip.id, { issuer: ISSUER, subject: 'sub-1' }, SYSTEM);
    await expect(
      store.linkIdentity(mila.id, { issuer: ISSUER, subject: 'sub-1' }, SYSTEM),
    ).rejects.toMatchObject({ code: 'IdentityTaken' });
    await expect(
      store.linkIdentity(jip.id, { issuer: ISSUER, subject: 'sub-1' }, SYSTEM),
    ).rejects.toMatchObject({ code: 'IdentityTaken' });
    // A deleted user's identities go with the user, and the identity is free again.
    const admin = await store.createUser(
      { ...NEW_USER, email: 'admin@example.org', level: 'admin' },
      SYSTEM,
    );
    await store.deleteUser(jip.id, admin.iri);
    expect(await store.userByIdentity(ISSUER, 'sub-1')).toBeUndefined();
    expect(await store.identitiesOf(jip.id)).toEqual([]);
    await expect(
      store.linkIdentity(jip.id, { issuer: ISSUER, subject: 'sub-1' }, SYSTEM),
    ).rejects.toMatchObject({ code: 'UserNotFound' });
    const linked = await store.linkIdentity(mila.id, { issuer: ISSUER, subject: 'sub-1' }, SYSTEM);
    expect(linked.index).toBe(0);
    await expect(store.identitiesOf(UNKNOWN_USER)).rejects.toMatchObject({ code: 'UserNotFound' });
  });
});

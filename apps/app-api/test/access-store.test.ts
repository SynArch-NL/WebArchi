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
} from '@webarchi/healthydata-client/testing';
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
  email: 'Kim@Example.org',
  displayName: 'Kim',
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
      displayName: 'Kim',
      email: 'kim@example.org',
      level: 'user',
      enabled: true,
      credentialVersion: 0,
      createdAt: NOW.toISOString(),
      createdBy: SYSTEM,
    });
    expect(await store.userById(created.id)).toEqual(created);
    expect(await store.userByEmail(' KIM@example.ORG ')).toEqual(created);
    expect(await store.userByEmail('nobody@example.org')).toBeUndefined();
    expect(await store.userById('7c9e6679-7425-40de-944b-e07fc1f90ae7')).toBeUndefined();
    expect(await store.credentialOf(created)).toEqual({
      passwordHash: NEW_USER.passwordHash,
      mustChangePassword: true,
      passwordChangedAt: NOW.toISOString(),
    });
    expect(await store.hasUsers()).toBe(true);
    expect((await store.listUsers()).map((user) => user.email)).toEqual(['kim@example.org']);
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
      store.createUser({ ...NEW_USER, email: ' kIm@EXAMPLE.org ' }, SYSTEM),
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
          await race.competitor.createUser({ ...NEW_USER, displayName: 'The other Kim' }, SYSTEM);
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
    expect(users.map((user) => user.displayName)).toEqual(['The other Kim']);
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

  it('writes a change asked under a credential version only while the user has it', async () => {
    const { store } = storeOver();
    await store.ensureRegistry(SYSTEM);
    const kim = await store.createUser(NEW_USER, SYSTEM);
    const asked = kim.credentialVersion;
    const ended = await store.endSessions(kim.id, SYSTEM);
    const identity = { issuer: 'https://login.example', subject: 'sub-kim' };
    for (const [what, write] of [
      ['the address', (v: number) => store.updateUser(kim.id, { email: 'k@x.example' }, SYSTEM, v)],
      ['the password', (v: number) => store.setPassword(kim.id, 'hash', false, SYSTEM, v)],
      ['the identity', (v: number) => store.linkIdentity(kim.id, identity, SYSTEM, v)],
      ['the verification', (v: number) => store.markEmailVerified(kim.id, SYSTEM, v)],
    ] as const) {
      await expect(write(asked), what).rejects.toMatchObject({ code: 'CredentialsChanged' });
    }
    expect(await store.userById(kim.id)).toEqual(ended);
    expect(await store.identitiesOf(kim.id)).toEqual([]);
    expect(await store.markEmailVerified(kim.id, SYSTEM, ended.credentialVersion)).toMatchObject({
      emailVerifiedAt: NOW.toISOString(),
    });
  });

  it('changes a user, deletes one as a tombstone that frees the address, and keeps the last enabled admin', async () => {
    const { store } = storeOver();
    await store.ensureRegistry(SYSTEM);
    const root = await store.createUser(
      { ...NEW_USER, email: 'root@example.org', displayName: 'Root', level: 'admin' },
      SYSTEM,
    );
    const kim = await store.markEmailVerified(
      (await store.createUser(NEW_USER, SYSTEM)).id,
      SYSTEM,
    );

    const changed = await store.updateUser(
      kim.id,
      { displayName: 'Kim K.', level: 'model-admin' },
      root.iri,
    );
    expect(changed).toMatchObject({
      displayName: 'Kim K.',
      email: 'kim@example.org',
      emailVerifiedAt: NOW.toISOString(),
      level: 'model-admin',
      credentialVersion: 0,
    });
    // A new address is unverified and must be free; the same address keeps its verification.
    await expect(
      store.updateUser(kim.id, { email: 'ROOT@example.org' }, root.iri),
    ).rejects.toMatchObject({ code: 'EmailTaken' });
    const moved = await store.updateUser(kim.id, { email: 'Kim.K@Example.org' }, root.iri);
    expect(moved.email).toBe('kim.k@example.org');
    expect(moved.emailVerifiedAt).toBeUndefined();
    // A new address ends the sessions, the address as it is does not; nor does anything twice.
    expect(moved.credentialVersion).toBe(1);
    expect(await store.updateUser(kim.id, { email: 'kim.k@example.org' }, root.iri)).toMatchObject({
      email: 'kim.k@example.org',
      credentialVersion: 1,
    });
    expect(await store.updateUser(kim.id, { enabled: false }, root.iri)).toMatchObject({
      enabled: false,
      credentialVersion: 2,
    });
    expect(await store.updateUser(kim.id, { enabled: true }, root.iri)).toMatchObject({
      enabled: true,
      credentialVersion: 2,
    });
    expect(
      await store.updateUser(kim.id, { email: 'kim@example.net', enabled: false }, root.iri),
    ).toMatchObject({ credentialVersion: 3 });
    await store.updateUser(kim.id, { email: 'kim.k@example.org', enabled: true }, root.iri);

    // The last enabled admin stays one, whatever takes the level or the state away.
    for (const attempt of [
      () => store.updateUser(root.id, { level: 'user' }, SYSTEM),
      () => store.updateUser(root.id, { enabled: false }, SYSTEM),
      () => store.deleteUser(root.id, SYSTEM),
    ]) {
      await expect(attempt()).rejects.toMatchObject({ code: 'LastAdmin' });
    }
    await store.updateUser(kim.id, { level: 'admin' }, root.iri);
    expect((await store.updateUser(root.id, { level: 'user' }, kim.iri)).level).toBe('user');

    // The tombstone: the credential and the address gone, the name kept, the address free again.
    const gone = await store.deleteUser(root.id, kim.iri);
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
    expect((await store.listUsers()).map((user) => user.email)).toEqual(['kim.k@example.org']);
    expect(
      (await store.listUsers({ includeDeleted: true })).map((user) => user.displayName),
    ).toEqual(['Kim K.', 'Root']);
    expect(await store.deleteUser(root.id, kim.iri)).toEqual(gone);
    await expect(store.updateUser(root.id, { displayName: 'Back' }, kim.iri)).rejects.toMatchObject(
      { code: 'UserNotFound' },
    );
    const again = await store.createUser({ ...NEW_USER, email: 'root@example.org' }, kim.iri);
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
          await race.competitor.createUser({ ...NEW_USER, displayName: 'The other Kim' }, SYSTEM);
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
    expect((await store.listUsers()).map((user) => user.displayName)).toEqual(['The other Kim']);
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
    const kim = await store.createUser(NEW_USER, SYSTEM);
    const mila = await store.createUser({ ...NEW_USER, email: 'mila@example.org' }, SYSTEM);
    await store.linkIdentity(kim.id, { issuer: ISSUER, subject: 'sub-1' }, SYSTEM);
    await expect(
      store.linkIdentity(mila.id, { issuer: ISSUER, subject: 'sub-1' }, SYSTEM),
    ).rejects.toMatchObject({ code: 'IdentityTaken' });
    await expect(
      store.linkIdentity(kim.id, { issuer: ISSUER, subject: 'sub-1' }, SYSTEM),
    ).rejects.toMatchObject({ code: 'IdentityTaken' });
    // A deleted user's identities go with the user, and the identity is free again.
    const admin = await store.createUser(
      { ...NEW_USER, email: 'admin@example.org', level: 'admin' },
      SYSTEM,
    );
    await store.deleteUser(kim.id, admin.iri);
    expect(await store.userByIdentity(ISSUER, 'sub-1')).toBeUndefined();
    expect(await store.identitiesOf(kim.id)).toEqual([]);
    await expect(
      store.linkIdentity(kim.id, { issuer: ISSUER, subject: 'sub-1' }, SYSTEM),
    ).rejects.toMatchObject({ code: 'UserNotFound' });
    const linked = await store.linkIdentity(mila.id, { issuer: ISSUER, subject: 'sub-1' }, SYSTEM);
    expect(linked.index).toBe(0);
    await expect(store.identitiesOf(UNKNOWN_USER)).rejects.toMatchObject({ code: 'UserNotFound' });
  });
});

describe('unlinking an identity ends the sessions of its user (#327)', () => {
  it('raises the credential version in the change that takes the identity away, and only then', async () => {
    const { store, healthyData } = storeOver();
    await store.ensureRegistry(SYSTEM);
    const user = await store.createUser(
      { ...NEW_USER, email: 'linked@example.org', displayName: 'Linked' },
      SYSTEM,
    );
    const issuer = 'https://login.example/tenant/v2.0';
    await store.linkIdentity(user.id, { issuer, subject: 'sub-1' }, SYSTEM);
    await store.linkIdentity(user.id, { issuer, subject: 'sub-2' }, SYSTEM);
    // Linking ends nothing.
    expect(await store.userById(user.id)).toMatchObject({ credentialVersion: 0 });
    const transactions = () =>
      healthyData.audit().filter((line) => line.route === 'POST /triples/transaction').length;
    const before = transactions();
    const unlinked = await store.unlinkIdentity(user.id, 0, SYSTEM);
    expect(unlinked).toEqual({ ...user, credentialVersion: 1 });
    expect(await store.userById(user.id)).toEqual(unlinked);
    // One change, as a dry run and its commit: the identity and the version go together.
    expect(transactions() - before).toBe(2);
    expect((await store.identitiesOf(user.id)).map((each) => each.subject)).toEqual(['sub-2']);
    // The credential stays: the password still signs in.
    expect(await store.credentialOf(unlinked)).toMatchObject({
      passwordHash: NEW_USER.passwordHash,
    });
    // An unlinking that finds no identity changes nothing.
    await expect(store.unlinkIdentity(user.id, 0, SYSTEM)).rejects.toMatchObject({
      code: 'IdentityNotFound',
    });
    expect(await store.userById(user.id)).toMatchObject({ credentialVersion: 1 });
  });
});

describe('setEnabled and the last enabled admin (#327)', () => {
  it('refuses to disable the last enabled admin, as updateUser does, and disables any other user', async () => {
    const { store } = storeOver();
    await store.ensureRegistry(SYSTEM);
    const first = await store.createUser(
      { ...NEW_USER, email: 'first@example.org', displayName: 'First', level: 'admin' },
      SYSTEM,
    );
    const failure = await store.setEnabled(first.id, false, SYSTEM).then(
      () => undefined,
      (error: unknown) => error,
    );
    expect(failure).toBeInstanceOf(AccessError);
    expect(failure).toMatchObject({ code: 'LastAdmin' });
    expect(await store.userById(first.id)).toEqual(first);
    // Enabling is never refused, and writes the user as it is.
    expect(await store.setEnabled(first.id, true, SYSTEM)).toMatchObject({
      enabled: true,
      credentialVersion: 0,
    });
    // With a second enabled admin, either may be disabled, and then the other is the last.
    const second = await store.createUser(
      { ...NEW_USER, email: 'second@example.org', displayName: 'Second', level: 'admin' },
      SYSTEM,
    );
    expect(await store.setEnabled(first.id, false, SYSTEM)).toMatchObject({
      enabled: false,
      credentialVersion: 1,
    });
    await expect(store.setEnabled(second.id, false, SYSTEM)).rejects.toMatchObject({
      code: 'LastAdmin',
    });
    // A user of another level is disabled whatever the admins are.
    const plain = await store.createUser(
      { ...NEW_USER, email: 'plain@example.org', displayName: 'Plain' },
      SYSTEM,
    );
    expect(await store.setEnabled(plain.id, false, SYSTEM)).toMatchObject({ enabled: false });
  });
});

describe('no write but the deletion reaches a deleted user (#385)', () => {
  const ISSUER = 'https://login.example/tenant/v2.0';

  /** A store with an admin and a deleted user, Kim, whose tombstone the admin left. */
  async function withTombstone(memoryOptions: MemoryHealthyDataOptions = {}) {
    const { store, healthyData } = storeOver(memoryOptions);
    await store.ensureRegistry(SYSTEM);
    const admin = await store.createUser(
      { ...NEW_USER, email: 'admin@example.org', displayName: 'Admin', level: 'admin' },
      SYSTEM,
    );
    const kim = await store.createUser(NEW_USER, SYSTEM);
    await store.linkIdentity(kim.id, { issuer: ISSUER, subject: 'sub-kim' }, SYSTEM);
    const tombstone = await store.deleteUser(kim.id, admin.iri);
    return { store, healthyData, admin, tombstone };
  }

  /** The stored triples and the transactions so far, to show that a refusal wrote nothing. */
  function written(healthyData: MemoryHealthyData) {
    return {
      stored: healthyData.stored().map((item) => item.id),
      transactions: healthyData.audit().filter((line) => line.route === 'POST /triples/transaction')
        .length,
    };
  }

  it('refuses to enable or to disable a tombstone, and writes nothing', async () => {
    const { store, healthyData, admin, tombstone } = await withTombstone();
    expect(tombstone).toMatchObject({ enabled: false, deletedAt: NOW.toISOString() });
    const before = written(healthyData);
    for (const enabled of [true, false]) {
      await expect(
        store.setEnabled(tombstone.id, enabled, admin.iri),
        String(enabled),
      ).rejects.toMatchObject({ code: 'UserNotFound' });
    }
    expect(written(healthyData)).toEqual(before);
    expect(await store.userById(tombstone.id)).toEqual(tombstone);
    // Not counted as an enabled admin either: the admin stays the last one.
    await expect(store.setEnabled(admin.id, false, SYSTEM)).rejects.toMatchObject({
      code: 'LastAdmin',
    });
  });

  it('refuses every other write of the user to a tombstone, and writes nothing', async () => {
    const { store, healthyData, admin, tombstone } = await withTombstone();
    // A tombstone of before iteration 20c may still hold its address, unverified.
    healthyData.insert([
      {
        subject: tombstone.iri,
        predicate: ACC_TERMS.email,
        object: {
          termType: 'literal',
          value: 'kim@example.org',
          datatype: 'http://www.w3.org/2001/XMLSchema#string',
        },
      },
    ]);
    const stored = await store.userById(tombstone.id);
    expect(stored).toMatchObject({ email: 'kim@example.org', deletedAt: NOW.toISOString() });
    const before = written(healthyData);
    const writes: Record<string, () => Promise<unknown>> = {
      setPassword: () =>
        store.setPassword(tombstone.id, 'scrypt$1$1$1$c2FsdA$aGFzaA', false, SYSTEM),
      endSessions: () => store.endSessions(tombstone.id, admin.iri),
      markEmailVerified: () => store.markEmailVerified(tombstone.id, SYSTEM),
      // Refused for the tombstone before the address is weighed, which the admin holds.
      updateUser: () => store.updateUser(tombstone.id, { email: 'admin@example.org' }, admin.iri),
    };
    for (const [name, write] of Object.entries(writes)) {
      await expect(write(), name).rejects.toMatchObject({ code: 'UserNotFound' });
    }
    expect(written(healthyData)).toEqual(before);
    expect(await store.userById(tombstone.id)).toEqual(stored);
    expect(await store.credentialOf(tombstone)).toBeUndefined();
    // Its identities went with the deletion, so an unlinking finds none and writes nothing.
    await expect(store.unlinkIdentity(tombstone.id, 0, admin.iri)).rejects.toMatchObject({
      code: 'IdentityNotFound',
    });
    // The deletion itself answers the tombstone unchanged.
    expect(await store.deleteUser(tombstone.id, admin.iri)).toEqual(stored);
    expect(written(healthyData)).toEqual(before);
  });

  it('refuses to enable a user whose deletion commits between the read and the dry run', async () => {
    // The break-glass enables the admin it reset while another admin deletes that user: the
    // deletion replaces the registry, the dry run meets a 409, and the read again finds the tombstone.
    const race: { deletion: (() => Promise<unknown>) | undefined } = { deletion: undefined };
    const { store, healthyData } = storeOver({
      beforeDryRun: async () => {
        const deletion = race.deletion;
        race.deletion = undefined;
        await deletion?.();
      },
    });
    await store.ensureRegistry(SYSTEM);
    const admin = await store.createUser(
      { ...NEW_USER, email: 'admin@example.org', displayName: 'Admin', level: 'admin' },
      SYSTEM,
    );
    const kim = await store.createUser({ ...NEW_USER, enabled: false }, SYSTEM);
    const client = createHealthyDataClient({
      baseUrl: new URL('http://healthydata.test'),
      timeoutMs: 1000,
      fetch: healthyData.fetch,
      clientCertificate: memoryCertificate(APP_API_CLIENT.id),
      onBehalfOf: SYSTEM,
    });
    const competitor = createAccessStore({
      client,
      store: createModelStore(client, {
        writeTimeoutMs: 1000,
        maxBodyBytes: 64 * 1024 * 1024,
        tripleBudget: 200_000,
      }),
      baseIri: BASE_IRI,
      now: () => NOW,
    });
    race.deletion = () => competitor.deleteUser(kim.id, admin.iri);
    await expect(store.setEnabled(kim.id, true, SYSTEM)).rejects.toMatchObject({
      code: 'UserNotFound',
    });
    expect(race.deletion).toBeUndefined();
    expect(await store.userById(kim.id)).toMatchObject({
      enabled: false,
      deletedAt: NOW.toISOString(),
    });
  });
});

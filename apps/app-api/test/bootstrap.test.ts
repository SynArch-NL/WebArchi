// The access data at start (ADR-0016): the registry, the first admin from the password file, the
// file ignored once users exist, and the break-glass reset.

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { ACC_TERMS } from '@webarchi/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  adoptingOwner,
  BootstrapConfigurationError,
  bootstrapAccess,
  shouldRetryBootstrap,
} from '../src/access/bootstrap.ts';
import { verifyPassword } from '../src/access/password.ts';
import { createAccessStore, type AccessStore, type User } from '../src/access/store.ts';
import { createHealthyDataClient } from '../src/healthydata/client.ts';
import { createModelStore } from '../src/models/model-store.ts';
import {
  memoryCertificate,
  memoryHealthyData,
  type MemoryHealthyData,
} from '@webarchi/healthydata-client/testing';
import { APP_API_CLIENT, BASE_IRI, SYSTEM_ACTOR } from './operations-app.ts';

let dir: string;
const ADMIN_EMAIL = 'admin@example.org';
let store: AccessStore;
let healthyData: MemoryHealthyData;
const log = {
  lines: [] as string[],
  info(...args: unknown[]) {
    this.lines.push(`info ${args.map(String).join(' ')}`);
  },
  warn(...args: unknown[]) {
    this.lines.push(`warn ${args.map(String).join(' ')}`);
  },
  error(...args: unknown[]) {
    this.lines.push(`error ${args.map(String).join(' ')}`);
  },
};

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'webarchi-bootstrap-'));
  writeFileSync(join(dir, 'password'), 'the first password\n');
  healthyData = memoryHealthyData([], { clients: [APP_API_CLIENT] });
  const client = createHealthyDataClient({
    baseUrl: new URL('http://healthydata.test'),
    timeoutMs: 1000,
    fetch: healthyData.fetch,
    clientCertificate: memoryCertificate(APP_API_CLIENT.id),
    onBehalfOf: SYSTEM_ACTOR,
  });
  store = createAccessStore({
    client,
    store: createModelStore(client, {
      writeTimeoutMs: 1000,
      maxBodyBytes: 64 * 1024 * 1024,
      tripleBudget: 200_000,
    }),
    baseIri: BASE_IRI,
  });
  log.lines = [];
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** The value, which the test expects to be there. */
function defined<T>(value: T | undefined | null): T {
  if (value === undefined || value === null) {
    throw new Error('expected a value');
  }
  return value;
}

const options = () => ({
  store,
  systemActor: SYSTEM_ACTOR,
  passwordFile: join(dir, 'password'),
  email: ADMIN_EMAIL,
  reset: false,
  mustChangePassword: true,
  log,
});

describe('the bootstrap of the access data', () => {
  it('creates the registry and the first admin with its verified address, who must change the password', async () => {
    await bootstrapAccess(options());
    const admin = await store.userByEmail(ADMIN_EMAIL);
    expect(admin).toMatchObject({
      email: ADMIN_EMAIL,
      level: 'admin',
      enabled: true,
      createdBy: SYSTEM_ACTOR,
    });
    expect(admin?.emailVerifiedAt).toBeDefined();
    expect(admin?.username).toBeUndefined();
    const credential = defined(await store.credentialOf(defined(admin)));
    expect(credential.mustChangePassword).toBe(true);
    expect(await verifyPassword('the first password', credential.passwordHash)).toBe(true);
    expect(log.lines.join('\n')).not.toContain('the first password');
    expect(log.lines.some((line) => line.includes('first admin'))).toBe(true);
  }, 30_000);

  it('ignores the file once a user exists, and only warns without a file and without users', async () => {
    await bootstrapAccess(options());
    writeFileSync(join(dir, 'password'), 'another password\n');
    await bootstrapAccess(options());
    const admin = await store.userByEmail(ADMIN_EMAIL);
    expect(
      await verifyPassword(
        'the first password',
        defined(await store.credentialOf(defined(admin))).passwordHash,
      ),
    ).toBe(true);
    expect(log.lines.some((line) => line.includes('ignored'))).toBe(true);
    expect((await store.listUsers()).length).toBe(1);
    const empty = createAccessStoreLike();
    await bootstrapAccess({ ...options(), store: empty, passwordFile: undefined });
    expect(await empty.hasUsers()).toBe(false);
    expect(log.lines.some((line) => line.includes('503 NoUsers'))).toBe(true);
  }, 60_000);

  it('resets the admin from the file as the break-glass: a new password, enabled, sessions ended', async () => {
    await bootstrapAccess(options());
    const admin = defined(await store.userByEmail(ADMIN_EMAIL));
    await store.setPassword(admin.id, 'scrypt$131072$8$1$bG9zdA$bG9zdA', false, admin.iri);
    // Another admin disabled this one: the last enabled admin is never disabled (#327).
    const other = await store.createUser(
      {
        email: 'other@example.org',
        displayName: 'Other',
        level: 'admin',
        mustChangePassword: false,
      },
      admin.iri,
    );
    await store.setEnabled(admin.id, false, other.iri);
    writeFileSync(join(dir, 'password'), 'the reset password\n');
    await bootstrapAccess({ ...options(), reset: true });
    const reset = defined(await store.userByEmail(ADMIN_EMAIL));
    expect(reset.enabled).toBe(true);
    expect(reset.credentialVersion).toBeGreaterThan(admin.credentialVersion + 1);
    const credential = defined(await store.credentialOf(reset));
    expect(credential.mustChangePassword).toBe(true);
    expect(await verifyPassword('the reset password', credential.passwordHash)).toBe(true);
    expect(log.lines.some((line) => line.includes('BREAK-GLASS'))).toBe(true);
    await expect(
      bootstrapAccess({ ...options(), reset: true, passwordFile: undefined }),
    ).rejects.toThrow(/PASSWORD_FILE/);
  }, 60_000);

  it('verifies the configured address of an admin who holds it, and the address of an admin the break-glass resets', async () => {
    await bootstrapAccess(options());
    const admin = defined(await store.userByEmail(ADMIN_EMAIL));
    // The admin moves to another address, which is then unverified.
    await store.updateUser(admin.id, { email: 'moved@example.org' }, admin.iri);
    expect((await store.userById(admin.id))?.emailVerifiedAt).toBeUndefined();
    // Configured with the new address, the next start verifies it.
    await bootstrapAccess({ ...options(), email: 'moved@example.org' });
    expect((await store.userById(admin.id))?.emailVerifiedAt).toBeDefined();
    expect(log.lines.some((line) => line.includes('verified by configuration'))).toBe(true);
    // The break-glass needs no mail either: it verifies the address of the admin it resets.
    await store.updateUser(admin.id, { email: 'again@example.org' }, admin.iri);
    writeFileSync(join(dir, 'password'), 'the reset password\n');
    await bootstrapAccess({ ...options(), email: 'again@example.org', reset: true });
    expect((await store.userById(admin.id))?.emailVerifiedAt).toBeDefined();
  }, 60_000);

  it('neither verifies nor resets a user who is no admin and holds the configured address', async () => {
    await bootstrapAccess(options());
    const admin = defined(await store.userByEmail(ADMIN_EMAIL));
    await store.updateUser(admin.id, { email: 'moved@example.org' }, admin.iri);
    const taker = await store.createUser(
      {
        email: ADMIN_EMAIL,
        displayName: 'Took the address',
        level: 'user',
        passwordHash: 'scrypt$131072$8$1$bG9zdA$bG9zdA',
        mustChangePassword: false,
      },
      admin.iri,
    );
    await bootstrapAccess(options());
    expect((await store.userById(taker.id))?.emailVerifiedAt).toBeUndefined();
    expect(log.lines.some((line) => line.startsWith('warn') && line.includes('not an admin'))).toBe(
      true,
    );
    writeFileSync(join(dir, 'password'), 'the reset password\n');
    await expect(bootstrapAccess({ ...options(), reset: true })).rejects.toThrow(/not an admin/);
    const kept = defined(await store.credentialOf(defined(await store.userById(taker.id))));
    expect(await verifyPassword('the reset password', kept.passwordHash)).toBe(false);
  }, 60_000);

  it('refuses to create the first admin without its address (ADR-0017)', async () => {
    await expect(bootstrapAccess({ ...options(), email: undefined })).rejects.toBeInstanceOf(
      BootstrapConfigurationError,
    );
    expect(await store.hasUsers()).toBe(false);
  }, 30_000);
});

/** A second store over an empty HealthyData of its own. */
function createAccessStoreLike(): AccessStore {
  const healthyData = memoryHealthyData([], { clients: [APP_API_CLIENT] });
  const client = createHealthyDataClient({
    baseUrl: new URL('http://healthydata.test'),
    timeoutMs: 1000,
    fetch: healthyData.fetch,
    clientCertificate: memoryCertificate(APP_API_CLIENT.id),
    onBehalfOf: SYSTEM_ACTOR,
  });
  return createAccessStore({
    client,
    store: createModelStore(client, {
      writeTimeoutMs: 1000,
      maxBodyBytes: 64 * 1024 * 1024,
      tripleBudget: 200_000,
    }),
    baseIri: BASE_IRI,
  });
}

describe('an address that two users hold (the review of pull request #47)', () => {
  it('give an address that two users share to neither: no sign-in or code reaches one by chance', async () => {
    await bootstrapAccess(options());
    const admin = defined(await store.userByEmail(ADMIN_EMAIL));
    const other = await store.createUser(
      {
        email: 'other@example.org',
        displayName: 'Other',
        level: 'user',
        mustChangePassword: false,
      },
      admin.iri,
    );
    // Written past the registry, which keeps addresses unique (as the store of before iteration
    // 20c wrote them, or another client of HealthyData could): the other user has the admin's
    // address too.
    const subject = `${BASE_IRI}user/${other.id}`;
    healthyData.remove(
      (triple) => triple.subject === subject && triple.predicate === ACC_TERMS.email,
    );
    healthyData.insert([
      {
        subject,
        predicate: ACC_TERMS.email,
        object: {
          termType: 'literal',
          value: ADMIN_EMAIL,
          datatype: 'http://www.w3.org/2001/XMLSchema#string',
        },
      },
    ]);
    expect(await store.userByEmail(ADMIN_EMAIL)).toBeUndefined();
    await expect(
      store.createUser(
        { email: ADMIN_EMAIL, displayName: 'Third', level: 'user', mustChangePassword: false },
        admin.iri,
      ),
    ).rejects.toMatchObject({ code: 'EmailTaken' });
    // An admin gives one of them another address: the address names the other one again.
    await store.updateUser(other.id, { email: 'other@example.org' }, admin.iri);
    expect((await store.userByEmail(ADMIN_EMAIL))?.id).toBe(admin.id);
  }, 60_000);
});

describe('the review of pull request B', () => {
  const someone = (username: string, level: User['level'], enabled: boolean): User => ({
    id: username,
    iri: `${BASE_IRI}user/${username}`,
    username,
    displayName: username,
    level,
    enabled,
    credentialVersion: 0,
    createdAt: '2026-10-31T00:00:00.000Z',
    createdBy: SYSTEM_ACTOR,
  });

  it('lets the bootstrap admin adopt the ownerless models while an enabled admin, else the first enabled admin', () => {
    const admin = someone('admin', 'admin', true);
    const second = someone('second', 'admin', true);
    const disabledAdmin = someone('third', 'admin', false);
    expect(adoptingOwner(admin, [second])).toBe(admin);
    expect(adoptingOwner(someone('admin', 'admin', false), [disabledAdmin, second])).toBe(second);
    expect(adoptingOwner(someone('admin', 'user', true), [second])).toBe(second);
    expect(adoptingOwner(undefined, [someone('user', 'user', true)])).toBeUndefined();
  });

  it('stops on a configuration that can never succeed, and retries only a storage that is not ready', async () => {
    await expect(
      bootstrapAccess({ ...options(), passwordFile: join(dir, 'missing') }),
    ).rejects.toBeInstanceOf(BootstrapConfigurationError);
    writeFileSync(join(dir, 'empty'), '\n');
    await expect(
      bootstrapAccess({ ...options(), passwordFile: join(dir, 'empty') }),
    ).rejects.toBeInstanceOf(BootstrapConfigurationError);
    // The reset needs users first; without a file it is a configuration error, not a retry.
    await bootstrapAccess(options());
    await expect(
      bootstrapAccess({ ...options(), reset: true, passwordFile: undefined }),
    ).rejects.toBeInstanceOf(BootstrapConfigurationError);
    expect(shouldRetryBootstrap(new BootstrapConfigurationError('wrong'))).toBe(false);
    expect(shouldRetryBootstrap(new Error('HealthyData is not ready'))).toBe(true);
  }, 60_000);
});

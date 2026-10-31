// The access data at start (ADR-0016): the registry, the first admin from the password file, the
// file ignored once users exist, and the break-glass reset.

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  adoptingOwner,
  BOOTSTRAP_ADMIN_USERNAME,
  BootstrapConfigurationError,
  bootstrapAccess,
  shouldRetryBootstrap,
} from '../src/access/bootstrap.ts';
import { verifyPassword } from '../src/access/password.ts';
import { createAccessStore, type AccessStore, type User } from '../src/access/store.ts';
import { createHealthyDataClient } from '../src/healthydata/client.ts';
import { createModelStore } from '../src/models/model-store.ts';
import { memoryCertificate, memoryHealthyData } from './memory-healthydata.ts';
import { APP_API_CLIENT, BASE_IRI, SYSTEM_ACTOR } from './operations-app.ts';

let dir: string;
let store: AccessStore;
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
  const healthyData = memoryHealthyData([], { clients: [APP_API_CLIENT] });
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
  reset: false,
  mustChangePassword: true,
  log,
});

describe('the bootstrap of the access data', () => {
  it('creates the registry and the first admin, who must change the password', async () => {
    await bootstrapAccess(options());
    const admin = await store.userByUsername(BOOTSTRAP_ADMIN_USERNAME);
    expect(admin).toMatchObject({ level: 'admin', enabled: true, createdBy: SYSTEM_ACTOR });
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
    const admin = await store.userByUsername(BOOTSTRAP_ADMIN_USERNAME);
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
    const admin = defined(await store.userByUsername(BOOTSTRAP_ADMIN_USERNAME));
    await store.setPassword(admin.id, 'scrypt$131072$8$1$bG9zdA$bG9zdA', false, admin.iri);
    await store.setEnabled(admin.id, false, admin.iri);
    writeFileSync(join(dir, 'password'), 'the reset password\n');
    await bootstrapAccess({ ...options(), reset: true });
    const reset = defined(await store.userByUsername(BOOTSTRAP_ADMIN_USERNAME));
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

  it('lets an enabled admin named admin adopt the ownerless models, else the first enabled admin', () => {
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

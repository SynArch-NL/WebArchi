// The transactional writes of users and grants of one app-api wait for each other (#234): the
// queue runs them one at a time and in order, refuses a write whose turn does not come in time and
// a write inside another's turn, writes that come in at once all succeed through the stores as the
// server makes them (`createAccessData`), and a write that still loses every attempt to another
// instance answers a conflict the user can read, without an IRI or ID. Over HealthyData in memory.

import { readFileSync } from 'node:fs';

import { loadArchimateFile } from '@webarchi/archimate-io';
import { modelIri, modelToTriples } from '@webarchi/model-rdf';
import { describe, expect, it } from 'vitest';

import { createAccessData } from '../src/access/access-data.ts';
import type { GrantStore } from '../src/access/grants.ts';
import { createWriteQueue } from '../src/access/registry.ts';
import type { AccessStore } from '../src/access/store.ts';
import { createHealthyDataClient } from '../src/healthydata/client.ts';
import { createModelStore } from '../src/models/model-store.ts';
import {
  memoryCertificate,
  memoryHealthyData,
  type MemoryHealthyData,
  type MemoryHealthyDataOptions,
} from '@webarchi/healthydata-client/testing';
import { APP_API_CLIENT, BASE_IRI } from './operations-app.ts';

const ARCHISURANCE = new URL(
  '../../../packages/semantic-install/assets/generated/Archisurance.archimate',
  import.meta.url,
);
const SYSTEM = `${BASE_IRI}actor/system`;
const NOW = new Date('2026-11-27T12:00:00.000Z');
const M1 = modelIri(BASE_IRI, 'm1');

/** An app-api's access and grant stores over one HealthyData, made as the server makes them. */
function appApiOver(
  healthyData: MemoryHealthyData,
  idPrefix: string,
  maxWaitMs?: number,
): { access: AccessStore; grants: GrantStore } {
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
  const newId = () => `${idPrefix}-d9cb-469f-a165-7086772895${String(++ids).padStart(2, '0')}`;
  return createAccessData({
    client,
    store,
    baseIri: BASE_IRI,
    now: () => NOW,
    newId,
    ...(maxWaitMs === undefined ? {} : { queue: { maxWaitMs } }),
  });
}

function healthyDataWithModel(options: MemoryHealthyDataOptions = {}): MemoryHealthyData {
  const model = loadArchimateFile(new Uint8Array(readFileSync(ARCHISURANCE))).model;
  return memoryHealthyData(modelToTriples(model, { baseIri: BASE_IRI, modelId: 'm1' }), {
    clients: [APP_API_CLIENT],
    ...options,
  });
}

const user = (name: string) =>
  ({
    email: `${name}@example.org`,
    displayName: name,
    level: 'user',
    passwordHash: 'scrypt$131072$8$1$c2FsdA$aGFzaA',
    mustChangePassword: false,
  }) as const;

/** An IRI, a URN, or a UUID: what a message to the user must not hold. */
const INTERNAL = /https?:\/\/|urn:|[0-9a-f]{8}-[0-9a-f]{4}-/i;

describe('the write queue of the access data (#234)', () => {
  it('runs one write at a time, in the order they came in, and goes on after a failure', async () => {
    const queue = createWriteQueue();
    const log: string[] = [];
    let running = 0;
    const work =
      (name: string, fails = false) =>
      async () => {
        running += 1;
        expect(running).toBe(1);
        log.push(`${name} starts`);
        await new Promise((resolve) => setTimeout(resolve, 5));
        log.push(`${name} ends`);
        running -= 1;
        if (fails) {
          throw new Error(`${name} failed`);
        }
        return name;
      };
    const results = await Promise.allSettled([
      queue.run(work('one')),
      queue.run(work('two', true)),
      queue.run(work('three')),
    ]);
    expect(results.map((result) => result.status)).toEqual(['fulfilled', 'rejected', 'fulfilled']);
    expect(results[2]).toMatchObject({ value: 'three' });
    expect(log).toEqual([
      'one starts',
      'one ends',
      'two starts',
      'two ends',
      'three starts',
      'three ends',
    ]);
  });

  it('refuses a write whose turn does not come in time, and never runs it', async () => {
    const queue = createWriteQueue({ maxWaitMs: 20 });
    let ranLate = false;
    const slow = queue.run(async () => {
      await new Promise((resolve) => setTimeout(resolve, 80));
      return 'slow';
    });
    const late = queue.run(() => {
      ranLate = true;
      return Promise.resolve('late');
    });
    await expect(late).rejects.toMatchObject({ code: 'ConflictingChange' });
    await expect(slow).resolves.toBe('slow');
    await expect(queue.run(() => Promise.resolve('next'))).resolves.toBe('next');
    expect(ranLate).toBe(false);
  });

  it('calls its hook after every write with whether it failed, whose own failure changes nothing', async () => {
    const heard: boolean[] = [];
    const queue = createWriteQueue({
      afterEach: (failed) => {
        heard.push(failed);
        throw new Error('the hook failed');
      },
    });
    await expect(queue.run(() => Promise.resolve('stored'))).resolves.toBe('stored');
    await expect(queue.run(() => Promise.reject(new Error('refused')))).rejects.toThrow('refused');
    expect(heard).toEqual([false, true]);
  });

  it('refuses a write that another starts inside its turn, at once, and goes on', async () => {
    const queue = createWriteQueue();
    const outer = queue.run(() => queue.run(() => Promise.resolve('inner')));
    await expect(outer).rejects.toThrow(
      'A write of users and grants started another inside its turn',
    );
    await expect(queue.run(() => Promise.resolve('next'))).resolves.toBe('next');
  });

  it('lets ten writes of users and grants that come in at once all succeed', async () => {
    const healthyData = healthyDataWithModel();
    const { access, grants } = appApiOver(healthyData, '0f8fad5b');
    await access.ensureRegistry(SYSTEM);
    const existing = [];
    for (const name of ['ann', 'bob', 'cas', 'dee']) {
      existing.push(await access.createUser(user(name), SYSTEM));
    }
    const writes: Promise<unknown>[] = [
      ...['eva', 'fem', 'gus'].map((name) => access.createUser(user(name), SYSTEM)),
      ...existing
        .slice(0, 3)
        .map((each) => access.setPassword(each.id, 'scrypt$131072$8$1$c2FsdA$bmV3', false, SYSTEM)),
      ...existing.map((each) =>
        grants.setGrant({ model: M1, user: each.iri, role: 'editor' }, SYSTEM),
      ),
    ];
    expect(writes).toHaveLength(10);
    const results = await Promise.allSettled(writes);
    expect(results.filter((result) => result.status === 'rejected')).toEqual([]);
    expect(await access.listUsers()).toHaveLength(7);
    expect(await grants.grantsOfModel(M1)).toHaveLength(4);
  });
});

describe('the conflict of a write that waits too long for its turn (#234)', () => {
  it('answers the conflict in the user’s terms without running the write', async () => {
    const slow = { on: false };
    const healthyData = healthyDataWithModel({
      beforeDryRun: async () => {
        if (slow.on) {
          await new Promise((resolve) => setTimeout(resolve, 100));
        }
      },
    });
    const { access } = appApiOver(healthyData, '0f8fad5b', 30);
    await access.ensureRegistry(SYSTEM);
    const ann = await access.createUser(user('ann'), SYSTEM);
    slow.on = true;
    const first = access.updateUser(ann.id, { displayName: 'Ann' }, SYSTEM);
    const second = await access.updateUser(ann.id, { displayName: 'Anne' }, SYSTEM).then(
      () => new Error('the change went through'),
      (error: unknown) => error as Error,
    );
    expect(second).toMatchObject({
      code: 'ConflictingChange',
      message: 'Another change of the user came in between; try again',
    });
    await expect(first).resolves.toMatchObject({ displayName: 'Ann' });
    slow.on = false;
    expect((await access.userById(ann.id))?.displayName).toBe('Ann');
  });
});

describe('the conflict of a write that loses every attempt (#234)', () => {
  /**
   * An app-api whose every dry run of a write of users and grants meets a write of another
   * instance in between, which replaces the registry; that instance's own dry runs go through.
   */
  async function losingEveryAttempt(): Promise<{
    access: AccessStore;
    grants: GrantStore;
    target: { id: string; iri: string };
  }> {
    const other: { access: AccessStore | undefined; writing: boolean; count: number } = {
      access: undefined,
      writing: false,
      count: 0,
    };
    const healthyData = healthyDataWithModel({
      beforeDryRun: async () => {
        if (other.access === undefined || other.writing) {
          return;
        }
        other.writing = true;
        try {
          other.count += 1;
          await other.access.updateUser(
            competitor.id,
            { displayName: `Other ${String(other.count)}` },
            SYSTEM,
          );
        } finally {
          other.writing = false;
        }
      },
    });
    const { access, grants } = appApiOver(healthyData, '0f8fad5b');
    await access.ensureRegistry(SYSTEM);
    const target = await access.createUser(user('ann'), SYSTEM);
    const competitor = await access.createUser(user('bob'), SYSTEM);
    other.access = appApiOver(healthyData, '7c9e6679').access;
    return { access, grants, target };
  }

  it('names the user in the user’s terms and asks to try again', async () => {
    const { access, target } = await losingEveryAttempt();
    const failure = await access.updateUser(target.id, { displayName: 'Ann' }, SYSTEM).then(
      () => new Error('the change went through'),
      (error: unknown) => error as Error,
    );
    expect(failure).toMatchObject({
      code: 'ConflictingChange',
      message: 'Another change of the user came in between; try again',
    });
    expect(failure.message).not.toMatch(INTERNAL);
  });

  it('names the access to the model in the user’s terms and asks to try again', async () => {
    const { grants, target } = await losingEveryAttempt();
    const failure = await grants
      .setGrant({ model: M1, user: target.iri, role: 'reader' }, SYSTEM)
      .then(
        () => new Error('the grant went through'),
        (error: unknown) => error as Error,
      );
    expect(failure).toMatchObject({
      code: 'ConflictingChange',
      message: 'Another change of the access to the model came in between; try again',
    });
    expect(failure.message).not.toMatch(INTERNAL);
  });
});

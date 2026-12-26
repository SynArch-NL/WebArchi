// The access data of one app-api (ADR-0016): its access store and its grant store over one
// HealthyData, sharing one queue of transactional writes (registry.ts, #234), so that a write of
// users and grants never meets another of the same app-api at the registry; and the roles of users
// on models, kept for a few seconds and forgotten after every one of those writes (lookup-cache.ts,
// #245). After one that failed, the authentication keeps no user for a while either (#256). The
// server makes them here, and so do the tests.

import type { Role } from '@webarchi/core';

import type { HealthyDataClient } from '../healthydata/client.ts';
import type { ModelChange, ModelChanges } from '../models/changes.ts';
import type { ModelStore } from '../models/model-store.ts';
import { createGrantStore, type GrantStore } from './grants.ts';
import { createLookupCache, type LookupCache } from './lookup-cache.ts';
import { createWriteQueue, type WriteQueue } from './registry.ts';
import { createAccessStore, type AccessStore } from './store.ts';

export interface AccessDataOptions {
  readonly client: HealthyDataClient;
  readonly store: Pick<ModelStore, 'change'>;
  readonly baseIri: string;
  /** The changes the grant store announces to the event streams of open models. */
  readonly changes?: Pick<ModelChanges, 'publish'>;
  readonly now?: () => Date;
  readonly newId?: () => string;
  /** The queue's options, for tests. */
  readonly queue?: { readonly maxWaitMs?: number };
  /**
   * How long no role is kept after a write of users and grants that failed, and from the start of
   * a model's deletion: HealthyData may commit such a write until its time limit has passed. The
   * server gives its write limit to HealthyData; `UNKNOWN_OUTCOME_HOLD_MS` by default.
   */
  readonly unknownOutcomeHoldMs?: number;
  /** The clock of the kept roles, in milliseconds; the process's monotonic one by default. */
  readonly rolesNow?: () => number;
}

/** How long a role is kept: 5 s, within the 5 to 10 s of decision 4, the shortest wait. */
export const ROLE_KEPT_MS = 5_000;

/** The time limit of a write to HealthyData by default (`HEALTHYDATA_WRITE_TIMEOUT_MS`). */
export const UNKNOWN_OUTCOME_HOLD_MS = 120_000;

export interface AccessData {
  readonly access: AccessStore;
  readonly grants: GrantStore;
  /** The queue that the two share. */
  readonly writeQueue: WriteQueue;
  /** The users' roles on models, by the user's IRI and the model's. */
  readonly roles: LookupCache<readonly [user: string, model: string], Role | undefined>;
  /** What the authorization asks: the kept roles, and whether a model exists. */
  readonly authority: Pick<GrantStore, 'roleOf' | 'modelExists'>;
  /** The triples of a model's grants, which its deletion takes along. */
  readonly relatedTripleIds: (modelIri: string) => Promise<string[]>;
  /**
   * Runs a model's or a template's deletion, which takes its grants along outside the queue of
   * writes: no role is kept while it runs, and none until the write's time limit has passed after
   * it failed, as HealthyData may still commit it.
   */
  readonly whileDeleting: <T>(work: () => Promise<T>) => Promise<T>;
  /**
   * The changes of the models, for the editor and the templates to announce: a deleted model's
   * grants went with it, outside the queue of writes, so its announcement forgets the kept roles
   * first (#245).
   */
  readonly changes: Pick<ModelChanges, 'publish'>;
  /**
   * Calls `listener` after every write of users and grants that failed, with how long HealthyData
   * may still commit it: the authentication keeps no user for that time (#256).
   */
  readonly onFailedWrite: (listener: (holdMs: number) => void) => void;
}

export function createAccessData(options: AccessDataOptions): AccessData {
  const holdMs = options.unknownOutcomeHoldMs ?? UNKNOWN_OUTCOME_HOLD_MS;
  // The roles first: the queue's hook below uses them, and they ask the grants only at a request.
  const roles: AccessData['roles'] = createLookupCache({
    lookup: (user, model) => grants.roleOf(user, model),
    keptMs: ROLE_KEPT_MS,
    ...(options.rolesNow === undefined ? {} : { now: options.rolesNow }),
  });
  const failedWriteListeners: ((holdMs: number) => void)[] = [];
  // Every write of users and grants forgets the kept roles; one that failed may still be stored,
  // so its listeners keep nothing for a while either.
  const writeQueue = createWriteQueue({
    ...options.queue,
    afterEach: (failed) => {
      if (failed) {
        roles.hold(holdMs);
        for (const listener of failedWriteListeners) {
          listener(holdMs);
        }
      } else {
        roles.forgetAll();
      }
    },
  });
  const shared = {
    client: options.client,
    store: options.store,
    baseIri: options.baseIri,
    ...(options.now === undefined ? {} : { now: options.now }),
    ...(options.newId === undefined ? {} : { newId: options.newId }),
    writeQueue,
  };
  const grants = createGrantStore({
    ...shared,
    ...(options.changes === undefined ? {} : { changes: options.changes }),
  });
  const changes = {
    publish(change: ModelChange) {
      if (change.kind === 'deleted') {
        roles.forgetAll();
      }
      options.changes?.publish(change);
    },
  };
  return {
    access: createAccessStore(shared),
    grants,
    writeQueue,
    roles,
    authority: {
      roleOf: async (user, model) => (await roles.get(user, model)).value,
      modelExists: (model) => grants.modelExists(model),
    },
    relatedTripleIds: (modelIri) => grants.tripleIdsOfModel(modelIri),
    whileDeleting: (work) => roles.holdWhile(work, holdMs),
    changes,
    onFailedWrite: (listener) => {
      failedWriteListeners.push(listener);
    },
  };
}

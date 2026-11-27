// The access data of one app-api (ADR-0016): its access store and its grant store over one
// HealthyData, sharing one queue of transactional writes (registry.ts, #234), so that a write of
// users and grants never meets another of the same app-api at the registry; and the roles of users
// on models, kept for a few seconds and forgotten after every one of those writes (role-cache.ts,
// #245). The server makes them here, and so do the tests.

import type { HealthyDataClient } from '../healthydata/client.ts';
import type { ModelChange, ModelChanges } from '../models/changes.ts';
import type { ModelStore } from '../models/model-store.ts';
import { createGrantStore, type GrantStore } from './grants.ts';
import { createWriteQueue, type WriteQueue } from './registry.ts';
import { createRoleCache, type RoleCache } from './role-cache.ts';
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
}

export interface AccessData {
  readonly access: AccessStore;
  readonly grants: GrantStore;
  /** The queue that the two share. */
  readonly writeQueue: WriteQueue;
  /** The users' roles on models, which the authorization asks. */
  readonly roles: RoleCache;
  /**
   * The changes of the models, for the editor and the templates to announce: a deleted model's
   * grants went with it, outside the queue of writes, so its announcement forgets the kept roles
   * first (#245).
   */
  readonly changes: Pick<ModelChanges, 'publish'>;
}

export function createAccessData(options: AccessDataOptions): AccessData {
  // Every write of users and grants, whether it succeeded or failed, forgets the kept roles.
  const writeQueue = createWriteQueue({
    ...options.queue,
    afterEach: () => {
      roles.forget();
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
  const roles = createRoleCache({ lookup: (user, model) => grants.roleOf(user, model) });
  const changes = {
    publish(change: ModelChange) {
      if (change.kind === 'deleted') {
        roles.forget();
      }
      options.changes?.publish(change);
    },
  };
  return { access: createAccessStore(shared), grants, writeQueue, roles, changes };
}

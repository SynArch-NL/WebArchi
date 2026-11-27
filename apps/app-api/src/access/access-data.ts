// The access data of one app-api (ADR-0016): its access store and its grant store over one
// HealthyData, sharing one queue of transactional writes (registry.ts, #234), so that a write of
// users and grants never meets another of the same app-api at the registry. The server makes them
// here, and so do the tests of the two together.

import type { HealthyDataClient } from '../healthydata/client.ts';
import type { ModelChanges } from '../models/changes.ts';
import type { ModelStore } from '../models/model-store.ts';
import { createGrantStore, type GrantStore } from './grants.ts';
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
}

export interface AccessData {
  readonly access: AccessStore;
  readonly grants: GrantStore;
  /** The queue that the two share. */
  readonly writeQueue: WriteQueue;
}

export function createAccessData(options: AccessDataOptions): AccessData {
  const writeQueue = createWriteQueue(options.queue);
  const shared = {
    client: options.client,
    store: options.store,
    baseIri: options.baseIri,
    ...(options.now === undefined ? {} : { now: options.now }),
    ...(options.newId === undefined ? {} : { newId: options.newId }),
    writeQueue,
  };
  return {
    access: createAccessStore(shared),
    grants: createGrantStore({
      ...shared,
      ...(options.changes === undefined ? {} : { changes: options.changes }),
    }),
    writeQueue,
  };
}

// The access registry (ADR-0016; docs/end-user-authentication-plan.md, section 2.3): one resource
// `<base>access/registry` whose triples every transactional write of users or grants reads by ID,
// deletes, and inserts anew in the same build as its uniqueness read. A competitor that committed
// in between has replaced them, HealthyData answers 409, and the write is built again from a new
// read, which then sees the competitor's result. That is what keeps an e-mail address and a grant
// per user and model unique, which no shape can. Created at start, so no write ever meets it empty.
//
// Within one app-api, the writes under the registry also wait for each other (#234): one at a time,
// in the order they came in (`createWriteQueue`). Without that, writes that came in at once met each
// other at the registry, and a write could lose all its attempts (`CHANGE_ATTEMPTS`) to the others.
// Queued, a write meets only the writes of another instance, which the 409 above keeps detecting.
// A write that waits too long for its turn is refused before it starts, and the user may try again:
// it never runs after its request has gone. A write that starts another inside its own turn would
// wait for itself; the queue refuses it at once.

import { AsyncLocalStorage } from 'node:async_hooks';

import { ACC_TERMS, RDF_TERMS, registryIri } from '@webarchi/core';
import { XSD_DATE_TIME, iri, literal, type RdfTriple } from '@webarchi/model-rdf';

import type { HealthyDataClient, TripleChange } from '../healthydata/client.ts';
import {
  ModelStoreError,
  toTripleInput,
  type ChangeResult,
  type ModelStore,
} from '../models/model-store.ts';
import { AccessError } from './access-error.ts';

/**
 * How long a write waits for its turn at most: well within the 180 s in which the web's proxy waits
 * for an answer (`apps/web/nginx.conf`), so a write never starts after its request has gone.
 */
export const WRITE_QUEUE_MAX_WAIT_MS = 30_000;

/** The transactional writes of users and grants of one app-api, one at a time, in order. */
export interface WriteQueue {
  /**
   * Runs `work` once every write queued before it has ended, whether it succeeded or failed. Throws
   * {@link ModelStoreError} `ConflictingChange` without running it when its turn has not come
   * within the queue's longest wait, and an error at once when called inside another write's turn.
   */
  run<T>(work: () => Promise<T>): Promise<T>;
}

/** One queue per app-api, shared by its access store and its grant store (`createAccessData`). */
export interface WriteQueueOptions {
  readonly maxWaitMs?: number;
  /**
   * Called after every write that ran, with whether it failed: a failed write's outcome may not be
   * known, and it may be stored later. The kept roles are forgotten there (lookup-cache.ts, #245). A
   * failure of the hook itself changes nothing of the write's own outcome.
   */
  readonly afterEach?: (failed: boolean) => void;
}

export function createWriteQueue(options: WriteQueueOptions = {}): WriteQueue {
  const maxWaitMs = options.maxWaitMs ?? WRITE_QUEUE_MAX_WAIT_MS;
  const turn = new AsyncLocalStorage<true>();
  let last: Promise<void> = Promise.resolve();
  return {
    run<T>(work: () => Promise<T>): Promise<T> {
      if (turn.getStore() === true) {
        return Promise.reject(
          new Error('A write of users and grants started another inside its turn'),
        );
      }
      return new Promise<T>((resolve, reject) => {
        let state: 'waiting' | 'running' | 'given up' = 'waiting';
        const timer = setTimeout(() => {
          if (state === 'waiting') {
            state = 'given up';
            reject(
              new ModelStoreError(
                'ConflictingChange',
                `Other changes of users and grants took more than ${String(maxWaitMs)} ms`,
              ),
            );
          }
        }, maxWaitMs);
        timer.unref();
        last = last.then(async () => {
          clearTimeout(timer);
          if (state === 'given up') {
            return;
          }
          state = 'running';
          let outcome: { readonly value: T } | { readonly error: unknown };
          try {
            outcome = { value: await turn.run(true, work) };
          } catch (error: unknown) {
            outcome = { error };
          }
          try {
            options.afterEach?.('error' in outcome);
          } catch {
            // The hook's failure is its own; the write ended as it did.
          }
          if ('error' in outcome) {
            const { error } = outcome;
            reject(error instanceof Error ? error : new Error(String(error)));
          } else {
            resolve(outcome.value);
          }
        });
      });
    },
  };
}

export interface Registry {
  readonly iri: string;
  /** The change that replaces the registry's stored triples: the lock of a transactional write. */
  lock(actor: string): Promise<TripleChange>;
  /**
   * Writes a transactional change whose `build` takes the lock: queued behind this app-api's
   * earlier writes of users and grants, then through the store's attempts ({@link ModelStore}).
   * Every write that takes the lock goes through here.
   */
  change(build: (attempt: number) => Promise<TripleChange | undefined>): Promise<ChangeResult>;
  /** Creates the registry when it is missing. */
  ensure(actor: string): Promise<void>;
}

export function registryTriples(registry: string, actor: string, at: string): RdfTriple[] {
  return [
    { subject: registry, predicate: RDF_TERMS.type, object: iri(ACC_TERMS.registryClass) },
    { subject: registry, predicate: ACC_TERMS.lastChangedAt, object: literal(at, XSD_DATE_TIME) },
    { subject: registry, predicate: ACC_TERMS.lastChangedBy, object: iri(actor) },
  ];
}

export function createRegistry(options: {
  readonly client: Pick<HealthyDataClient, 'triplesOfSubject'>;
  readonly store: Pick<ModelStore, 'change'>;
  readonly baseIri: string;
  readonly now: () => Date;
  /** The app-api's queue; a queue of its own when none is given, as in tests of one store. */
  readonly queue?: WriteQueue | undefined;
}): Registry {
  const registry = registryIri(options.baseIri);
  const queue = options.queue ?? createWriteQueue();
  const change: Registry['change'] = (build) => queue.run(() => options.store.change(build));
  return {
    iri: registry,
    async lock(actor) {
      const stored = await options.client.triplesOfSubject(registry);
      if (stored.length === 0) {
        throw new AccessError(
          'StorageUnavailable',
          'The access registry is missing; the app-api creates it at start',
        );
      }
      return {
        deleteTripleIds: stored.map((triple) => triple.id),
        insert: registryTriples(registry, actor, options.now().toISOString()).map(toTripleInput),
      };
    },
    change,
    async ensure(actor) {
      await change(async () => {
        const stored = await options.client.triplesOfSubject(registry);
        if (stored.length > 0) {
          return undefined;
        }
        return {
          deleteTripleIds: [],
          insert: registryTriples(registry, actor, options.now().toISOString()).map(toTripleInput),
        };
      });
    },
  };
}

/** One change from several, for a write under the registry's lock. */
export function mergeChanges(...changes: readonly TripleChange[]): TripleChange {
  return {
    deleteTripleIds: changes.flatMap((change) => change.deleteTripleIds),
    insert: changes.flatMap((change) => change.insert),
  };
}

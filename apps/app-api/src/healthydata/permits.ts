// How many HealthyData calls one request has open at the same time (development agreements §2,
// ADR-0011): a read, an edit, and the image of a view each share one set of permits among all
// their calls, so that a request over many objects asks HealthyData for them a few at a time
// instead of all at once.

import { AsyncLocalStorage } from 'node:async_hooks';

import type { HealthyDataClient } from './client.ts';

/** At most this many HealthyData calls of one read or one edit run at the same time. */
export const CALLS_AT_ONCE = 12;

/** Permits for the calls of one request: a call waits while all are taken. */
export class Permits {
  #free: number;
  /**
   * The calls that wait, in the order they came, from `#next` on: a request may make a hundred
   * thousand calls wait at once, and taking each from the front of an array of that length would
   * cost time with the square of their number.
   */
  #waiting: (() => void)[] = [];
  #next = 0;

  constructor(count: number = CALLS_AT_ONCE) {
    this.#free = count;
  }

  async run<T>(task: () => Promise<T>): Promise<T> {
    if (this.#free > 0) {
      this.#free--;
    } else {
      await new Promise<void>((resolve) => {
        this.#waiting.push(resolve);
      });
    }
    try {
      return await task();
    } finally {
      const next = this.#waiting[this.#next];
      if (next === undefined) {
        this.#free++;
        this.#waiting = [];
        this.#next = 0;
      } else {
        this.#next++;
        next();
      }
    }
  }
}

/** The calls of the read or the edit that runs: the permits they share, and whether it ended. */
interface Calls {
  readonly permits: Permits;
  ended: boolean;
}

const runningCalls = new AsyncLocalStorage<Calls>();

/** What a call that waited is answered once its request has ended; nobody waits for it any more. */
const REQUEST_ENDED = new Error('The read or edit of this call has ended');

/**
 * Runs a read or an edit with permits of its own, which every call shares that it makes through a
 * client of {@link withinPermits}. A call that still waits when the read or the edit has answered,
 * as after the refusal of one object among thousands, is not started any more.
 */
export async function withPermits<T>(run: () => Promise<T>): Promise<T> {
  const calls: Calls = { permits: new Permits(), ended: false };
  try {
    return await runningCalls.run(calls, run);
  } finally {
    calls.ended = true;
  }
}

/**
 * A client whose reads take a permit each of the read or the edit that runs ({@link withPermits},
 * issue #294); outside one, the client as it is given.
 *
 * It wraps the client that calls Trilibre, once, and everything else is built over it: the
 * overlay of a compound (`models/overlay.ts`) and the queries of a model (`models/model-queries.ts`)
 * take no permit of their own. So a call holds its permit for its own answer alone and never waits
 * for another call while it holds one; with a second set of permits around those, as many of them
 * as there are permits would each wait for a call that waits for them.
 */
export function withinPermits(client: HealthyDataClient): HealthyDataClient {
  const read = <T>(call: () => Promise<T>): Promise<T> => {
    const calls = runningCalls.getStore();
    return calls === undefined
      ? call()
      : calls.permits.run(() => (calls.ended ? Promise.reject(REQUEST_ENDED) : call()));
  };
  return {
    probeHealth: () => client.probeHealth(),
    capabilities: () => client.capabilities(),
    triplesWithPredicate: (predicate) => read(() => client.triplesWithPredicate(predicate)),
    triplesOfSubject: (subject) => read(() => client.triplesOfSubject(subject)),
    subjectGraphsOfType: (type) => read(() => client.subjectGraphsOfType(type)),
    subjectGraphsWith: (predicate, objectIri) =>
      read(() => client.subjectGraphsWith(predicate, objectIri)),
    subjectGraphsMatching: (patterns, searchOptions) =>
      read(() => client.subjectGraphsMatching(patterns, searchOptions)),
    insertAll: (items, insertOptions) => client.insertAll(items, insertOptions),
    dryRun: (change) => client.dryRun(change),
    commit: (change, stateHash) => client.commit(change, stateHash),
  };
}

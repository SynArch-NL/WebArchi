/**
 * The check that a read of several calls saw one state of a model (ADR-0011, ADR-0014), for the
 * read models and for the read of a whole model.
 *
 * Every edit replaces the model's last change, the semantic installation replaces a demo model, and
 * a delete removes a model: equal triples of the model resource, by their IDs, before and after the
 * calls mean that no write came in between.
 */

import { HealthyDataError, type StoredTriple } from '../healthydata/client.ts';

/** A read of a model that a write interrupted is repeated once (ADR-0014). */
export const READ_ATTEMPTS = 2;

/** The calls of the check of a read: the model's own triples before and after it. */
export const READ_CHECK_CALLS = 2;

/** The state of a model: the IDs of its own triples, which every write of the model changes. */
export function stateOf(own: readonly StoredTriple[]): string {
  return own
    .map((triple) => triple.id)
    .sort()
    .join(' ');
}

/** What a read of one state gives. */
export interface OneState<T> {
  readonly value: T;
  /** The model's own triples as the read, or its repeat, began: the value is of that state or a later one. */
  readonly from: readonly StoredTriple[];
  /** The model's own triples after the read. */
  readonly own: readonly StoredTriple[];
  /** Whether they are those from before it: a write came in between at every attempt otherwise. */
  readonly settled: boolean;
}

/**
 * Runs a read between two reads of the model's own triples, of which `before` is the first, and
 * once more when they differ; the second answer stands.
 *
 * A read that fails on what it read is checked too: it may have seen half of a write, such as a
 * relationship without the end that the write removed between two calls. A failure of the storage
 * is thrown on at once, without the check and without a repeat (#315). It says nothing of the
 * state: every call of a read asks Trilibre by a filter, which answers what is there and, for
 * what a write removed, nothing, so no write makes a call fail. The check would ask a storage that
 * just failed, wait for a second timeout, and throw its own failure in place of the first.
 */
export async function readOneState<T>(
  before: readonly StoredTriple[],
  readOwn: () => Promise<readonly StoredTriple[]>,
  run: () => Promise<T>,
): Promise<OneState<T>> {
  let from = before;
  for (let attempt = 1; ; attempt++) {
    const result = await run().then(
      (value) => ({ ok: true as const, value }),
      (error: unknown) => {
        if (error instanceof HealthyDataError) {
          throw error;
        }
        return { ok: false as const, error };
      },
    );
    const own = await readOwn();
    const settled = stateOf(own) === stateOf(from);
    if (settled || attempt === READ_ATTEMPTS) {
      if (!result.ok) {
        throw result.error;
      }
      return { value: result.value, from, own, settled };
    }
    from = own;
  }
}

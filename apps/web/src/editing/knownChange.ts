// The last change of the open model that the tab knows: what it and every change before it changed, the
// tab has read, or has read again (ADR-0019, #586). While the event stream is open, it tells of the
// changes of the other tabs. So the `hello` with which it opens again is compared with this one: another
// last change there means that changes were missed, and everything is read again.
//
// The model's last change also reaches the tab in ways that say nothing of the changes before it: with
// every read of the model alone, as at a refusal of the stream, on a return to the window, or by a panel,
// and with the answer of an own edit that was made while the stream was away. None of these makes a
// change known. Only this does:
// - the stream tells of it (`told`);
// - it is the tab's own, answered while the stream that the edit named is still open (`own`), as that
//   stream told of those before it. But when the stream tells of the user's access, the own edits since it
//   told of a change are not known any more (`accessTold`): it held changes back while it checked that
//   access, and it dropped them if it ends now;
// - it is compared, and everything is read again when it is another one than the one known (`opened` for
//   a `hello`, `answered` for the few answers about the model that are compared too).
//
// An own edit that is answered after a read of the model failed, and before an answer that came after that
// failure is compared, leaves all of this in doubt (#607). The storage is in trouble then, and may have
// stored a change without an answer for the app-api, which no stream tells. From that edit on only a
// comparison makes a change known.

import type { QueryClient } from '@tanstack/react-query';
import type { LastChange } from '@webarchi/app-api-client';

import { sameChange, streamOf } from '../api/modelEvents.ts';
import { modelQuery } from '../api/queries.ts';

export class KnownChange {
  /** Null for a model that was never changed, and nothing while the tab knows nothing of the model. */
  private last: LastChange | null | undefined;
  /** The one known before the own edits since. */
  private beforeOwn: LastChange | null | undefined;
  /** Whether an own edit was answered after a read of the model failed, and nothing was compared since. */
  private inDoubt = false;
  /** How many reads of the model had failed before the last answer that was compared. */
  private failuresCompared = 0;
  private readonly openStream: () => string | undefined;
  private readonly failedReads: () => number;

  /**
   * `openStream` gives the ID of the tab's stream of the model, while it is open, and `failedReads` how
   * many reads of the model have failed.
   */
  constructor(openStream: () => string | undefined, failedReads: () => number) {
    this.openStream = openStream;
    this.failedReads = failedReads;
  }

  /**
   * The stream opened, with the model's last change. Whether changes may have been missed: the caller has
   * everything read again then, so this one is known either way.
   */
  opened(last: LastChange | null): boolean {
    const missed = this.differs(last);
    this.knows(last);
    return missed;
  }

  /**
   * An answer about the model, with its last change, after so many failed reads of it; as `opened`. But one
   * that finds the change known has nothing read, so it says nothing of what came before an own edit.
   */
  answered(last: LastChange | null, failedReads: number): boolean {
    this.failuresCompared = failedReads;
    return (this.last === undefined || this.differs(last)) && this.opened(last);
  }

  /** The stream told of a change of another tab, which the caller has read again. */
  told(last: LastChange): void {
    if (!this.inDoubt) {
      this.knows(last);
    }
  }

  /** The stream told of the user's access, after which it may end without what it held back. */
  accessTold(): void {
    this.last = this.beforeOwn;
  }

  /**
   * An own edit was answered, which named `stream` when it was sent. When that one is not open any more, a
   * change of someone else may have come before the edit, which the next `hello` is to find.
   */
  own(last: LastChange | undefined, stream: string | undefined): void {
    if (last === undefined) {
      return;
    }
    this.inDoubt ||= this.failedReads() !== this.failuresCompared;
    if (!this.inDoubt && stream !== undefined && stream === this.openStream()) {
      this.last = last;
    }
  }

  private knows(last: LastChange | null): void {
    this.last = last;
    this.beforeOwn = last;
    this.inDoubt = false;
  }

  private differs(last: LastChange | null): boolean {
    return this.last !== undefined && !sameChange(this.last, last);
  }
}

/** By the query of the model's read. */
const kept = new WeakMap<object, KnownChange>();

/**
 * The last change known of a model, for as long as the client keeps what it read of the model. So also
 * while the model is closed and no stream tells of its changes: what was read before shows when the model
 * opens again.
 */
export function knownChangeOf(client: QueryClient, modelId: string): KnownChange {
  const query = client
    .getQueryCache()
    .build(client, client.defaultQueryOptions(modelQuery(modelId)));
  const known =
    kept.get(query) ??
    new KnownChange(
      () => streamOf(modelId),
      () => query.state.errorUpdateCount,
    );
  kept.set(query, known);
  return known;
}

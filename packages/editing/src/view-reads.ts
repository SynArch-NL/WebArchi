// What a view shows while its own edits are under way (performance plan, phase B; ADR-0008). The
// engine keeps the scene of a gesture until the view is read again, and the editor sends the edit.
// A read of the view that began before a later edit was stored would take that edit off the
// screen: the object jumps back, and a drag that starts from the old place is lost. So a read is
// shown only when no edit of the view is under way, from the end of its gesture through its
// preparation, the queue, and the write, and when the read began after the last answer. A read
// that came too early is dropped; the editor reads the view again once the edits are done.
//
// An edit ends in one of four ways. Stored or unchanged: the app-api answered. Refused: the app-api
// answered with a code that says the edit was not made, whatever its status; the edits of the
// view that wait behind it were made on a scene that holds the refused one, so they are dropped,
// and the engine goes back to the scene the refused gesture started from. Not known: no answer, an
// answer without a code of the contract, or `StorageUnavailable`, which also covers a commit that
// HealthyData stored while its answer was lost; the edit may be stored, so nothing goes back, the
// waiting edits are dropped all the same, and the view takes no change until a read that began
// after that moment is shown. A read that fails then is asked for again; a view that the edit
// itself deleted (its read answers 404) ends the recovery. The refusals are a list that this
// package holds: what is not on it counts as not known, so that a new answer is never taken for a
// refusal by mistake.

import { AppApiError } from '@webarchi/app-api-client';

import { DroppedEdit } from './command-stack.ts';

/** How an edit of the view ended. */
export type EditOutcome = 'stored' | 'unchanged' | 'refused' | 'unknown' | 'dropped';

/** What the editor does with a read that arrived. */
export type ReadDecision = 'show' | 'drop';

/** What the editor does with a read that failed. */
export type FailedReadDecision = 'retry' | 'gone' | 'none';

/**
 * The codes of the app-api's answers that say that an edit was not made, whatever their status:
 * the codes of the operations contract but `StorageUnavailable`, and what the app-api answers
 * before it carries an operation out (no session, no access, a request that fails its schema or
 * is too large). An answer with any other code, or without one, may follow a stored commit.
 */
export const REFUSAL_CODES: ReadonlySet<string> = new Set([
  // The operations contract (apps/app-api/src/routes/operations.ts).
  'ModelNotFound',
  'ObjectNotFound',
  'FixedFolder',
  'InvalidText',
  'InvalidObject',
  'WrongFolder',
  'UnknownType',
  'InvalidIndex',
  'IntoOwnSubtree',
  'NestingTooDeep',
  'WrongContainer',
  'InvalidRelationship',
  'InvalidConnection',
  'NotApplicable',
  'UnknownViewpoint',
  'LayoutTimeout',
  'LayoutOutOfMemory',
  'LayoutTooDeep',
  'LayoutBusy',
  'InvalidFormat',
  'UnsupportedImage',
  'ImageInUse',
  'InvalidName',
  'ProfileInUse',
  'InvalidFile',
  'FileReadTimeout',
  'FileReadOutOfMemory',
  'FileReadBusy',
  'ImportConflict',
  'ModelCheckFailed',
  'ImageTooLarge',
  'MetamodelUnavailable',
  'ObjectExists',
  'ValidationFailed',
  'ConflictingChange',
  'ModelAboveCapacity',
  'RequestTooLarge',
  'StorageRejected',
  'StoredModelInvalid',
  'DatasetFull',
  'ValidationTimeout',
  'WritesDisabled',
  // Before the operation runs (apps/app-api/src/app.ts, access/).
  'Unauthenticated',
  'Forbidden',
  'CrossOrigin',
  'PasswordChangeRequired',
  'InvalidRequest',
  'RequestBodyTooLarge',
  'UnsupportedMediaType',
  'NotFound',
  'UndeclaredRoute',
]);

/**
 * The refusals that pass (#487): the app-api answers them with 503 when a process it needs is busy,
 * slow, or not reachable now, and the same operation may succeed when it is sent again. A refused
 * undo or redo with one of them stays in the history. The other refusals with 503 do not pass for
 * the same operation (a layout or a file that needs more memory or stack than its process has),
 * and `StorageUnavailable` may follow a stored commit, so it is no refusal at all.
 */
export const PASSING_CODES: ReadonlySet<string> = new Set([
  'LayoutTimeout',
  'LayoutBusy',
  'FileReadTimeout',
  'FileReadBusy',
  'MetamodelUnavailable',
  'ValidationTimeout',
  'WritesDisabled',
]);

/**
 * The refusals that pass once (#487): a timeout may meet the same request every time, as the
 * reading of a model far above the capacity budget or the validation of a dataset beyond the
 * storage's limit does, so a command refused with one twice in a row leaves the history.
 */
export const PASSING_ONCE_CODES: ReadonlySet<string> = new Set([
  'LayoutTimeout',
  'FileReadTimeout',
  'ValidationTimeout',
]);

/** The code of a refusal that passes, so that the same request may succeed, or nothing. */
function passingCode(error: unknown): string | undefined {
  return error instanceof AppApiError &&
    error.status === 503 &&
    error.code !== undefined &&
    PASSING_CODES.has(error.code)
    ? error.code
    : undefined;
}

/**
 * What the history does with an undo or redo that failed with this error (#487): it keeps one that
 * passes, keeps one that passes once for one more try, and drops the rest.
 */
export function historyKeeps(error: unknown): 'keep' | 'once' | 'drop' {
  const code = passingCode(error);
  if (code === undefined) {
    return 'drop';
  }
  return PASSING_ONCE_CODES.has(code) ? 'once' : 'keep';
}

/** How an edit that did not succeed ended: refused, dropped behind another, or not known. */
export function outcomeOf(error: unknown): Extract<EditOutcome, 'refused' | 'unknown' | 'dropped'> {
  if (error instanceof DroppedEdit) {
    return 'dropped';
  }
  if (error instanceof AppApiError && error.code !== undefined && REFUSAL_CODES.has(error.code)) {
    return 'refused';
  }
  return 'unknown';
}

/**
 * Edits, and when the last of them was answered, which a read has to show. The times are one order of
 * events: numbers that grow from one event to the next, from a counter or a clock, so that a read that
 * began before an answer has the smaller one; with a clock whose resolution could give both the same
 * number, the caller counts instead.
 */
export class EditsMade {
  private readonly now: () => number;
  /** The edits under way: from the end of the gesture until the answer. */
  private pending = 0;
  /** When the last edit that may have changed the model was answered. */
  private lastAnswerAt = Number.NEGATIVE_INFINITY;

  constructor(now: () => number = () => performance.now()) {
    this.now = now;
  }

  /** An edit starts: its gesture ended with a change, or an action asked for it. */
  editStarted(): void {
    this.pending += 1;
  }

  /**
   * An edit ended. `answeredAt` is when its answer came, in the order of events, before the reads that
   * the answer set off began; without it, now. A dropped edit never reached the app-api.
   */
  editEnded(outcome: EditOutcome, answeredAt?: number): void {
    this.pending = Math.max(0, this.pending - 1);
    if (outcome !== 'dropped') {
      this.lastAnswerAt = Math.max(this.lastAnswerAt, answeredAt ?? this.now());
    }
  }

  /** The number of edits under way. */
  edits(): number {
    return this.pending;
  }

  /** When the last of them was answered. */
  answeredLast(): number {
    return this.lastAnswerAt;
  }
}

/**
 * The reads of one view against its own edits, and against the Undos and Redos of the model, which every
 * open view shares (`steps`). The editor tells it when an edit of the view starts and how it ended, and
 * asks what to do with a read, by the time the read began.
 */
export class ViewReads {
  private readonly own: EditsMade;
  private readonly steps: EditsMade;
  /** Set at an outcome that is not known, until a read from after it is shown or the view is gone. */
  private blockedSince: number | undefined;
  /** Whether a read was dropped since the last one shown. */
  private missed = false;

  constructor(now?: () => number, steps: EditsMade = new EditsMade(now)) {
    this.own = new EditsMade(now);
    this.steps = steps;
  }

  /** An edit of the view starts (`EditsMade.editStarted`). */
  editStarted(): void {
    this.own.editStarted();
  }

  /** An edit of the view ended (`EditsMade.editEnded`). */
  editEnded(outcome: EditOutcome, answeredAt?: number): void {
    this.own.editEnded(outcome, answeredAt);
    if (outcome === 'unknown') {
      this.block();
    }
  }

  /** The view takes no change until it shows a read that began after what was answered so far. */
  block(): void {
    this.blockedSince = this.answeredLast();
  }

  private answeredLast(): number {
    return Math.max(this.own.answeredLast(), this.steps.answeredLast());
  }

  /** The number of edits of the view under way, with the Undos and Redos. */
  edits(): number {
    return this.own.edits() + this.steps.edits();
  }

  /**
   * Whether a read of the view that began at `startedAt` shows all that its edits left: none is under
   * way, and it began after the last answer. A read whose start is not known counts as begun now.
   */
  shows(startedAt: number | undefined): boolean {
    return this.edits() === 0 && (startedAt === undefined || startedAt >= this.answeredLast());
  }

  /**
   * A read of the view arrived, begun at `startedAt`: shown when it shows all that the edits left
   * (`shows`); dropped otherwise, as a newer read follows.
   */
  readArrived(startedAt: number | undefined): ReadDecision {
    if (!this.shows(startedAt)) {
      this.missed = true;
      return 'drop';
    }
    this.missed = false;
    this.blockedSince = undefined;
    return 'show';
  }

  /**
   * A read of the view failed with this status, or without one for no answer. While the view
   * waits for a fresh read: a `404` ends the wait, the view is gone; a `401` or `403` is not
   * asked again, as the session or the access is what the workbench has to deal with; anything
   * else is asked again. So it is with `opens`: the view has no read to start from yet.
   */
  readFailed(status: number | undefined, opens = false): FailedReadDecision {
    if (this.blockedSince === undefined) {
      return opens && status !== 404 && status !== 401 && status !== 403 ? 'retry' : 'none';
    }
    if (status === 404) {
      this.blockedSince = undefined;
      return 'gone';
    }
    if (status === 401 || status === 403) {
      return 'none';
    }
    return 'retry';
  }

  /** Whether the view takes no change: after an outcome that is not known, until a fresh read. */
  isBlocked(): boolean {
    return this.blockedSince !== undefined;
  }

  /**
   * Whether the view must be read again: a read was dropped while edits were under way, and the
   * edits are done, so no read may follow by itself (an edit that changed nothing asks for none).
   */
  needsRead(): boolean {
    return this.edits() === 0 && this.missed;
  }
}

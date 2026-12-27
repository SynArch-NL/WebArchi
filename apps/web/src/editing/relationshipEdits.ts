// Which edits in the command stack can change a relationship of the model (ADR-0014, #609). A gesture that
// goes by the relationships of some concepts, such as a nesting for which ARM may ask its question, waits
// for these alone. An edit counts from when the stack gets it until it ended, and so does an Undo or a Redo
// of it, as the inverse of an edit changes a relationship when the edit did. One that still waits in a view
// does not count here: the view knows of those itself (`PlaceInOrder.earlier`).
//
// A relationship that is deleted, or gets other ends, takes its connections along in every view, which
// shows that only after its next read. So a gesture that connects by the relationships as they are then
// reads the view too (#603). A new relationship changes no connection that a view has.

import type { Operation } from '@webarchi/app-api-client';
import {
  changesOneOf,
  relationshipsChangedBy,
  type EditKey,
  type RelatedConcepts,
} from '@webarchi/editing';

import { nextEventSequence } from '../api/queries.ts';

export class RelationshipEdits {
  /** What each of them that the stack has can change, and each of their Undos and Redos. */
  private readonly inStack = new Set<{ readonly changed: RelatedConcepts }>();
  /** The same of every edit that the stack got, for its Undos and Redos. */
  private readonly edits = new WeakMap<EditKey, RelatedConcepts>();
  /** When a relationship was deleted or got other ends last, or may have, in the order of events. */
  private lastAt = Number.NEGATIVE_INFINITY;

  /** The stack got an edit, which ends as `made` does. */
  run(edit: EditKey, operation: Operation, made: Promise<unknown>): void {
    const changed = relationshipsChangedBy(operation);
    if (changed.length > 0) {
      this.edits.set(edit, changed);
      this.count(changed, made);
    }
  }

  /** The stack got an Undo or a Redo that is expected to be of this edit; of none without one. */
  step(edit: EditKey | undefined, made: Promise<unknown>): void {
    const changed = edit === undefined ? undefined : this.edits.get(edit);
    if (changed !== undefined) {
      this.count(changed, made);
    }
  }

  /** Whether the stack has one that can change a relationship of these concepts and has not ended. */
  underWay(conceptIds: readonly (string | undefined)[]): boolean {
    return [...this.inStack].some(({ changed }) => changesOneOf(changed, conceptIds));
  }

  /** An operation was stored, or may be; told before the reads that follow begin. */
  stored(operation: Operation): void {
    if (relationshipsChangedBy(operation) === 'any') {
      this.changed();
    }
  }

  /** Another tab changed a relationship, or may have. */
  changed(): void {
    this.lastAt = nextEventSequence();
  }

  /**
   * Whether a view may have other connections of the relationships than its read, which began at `began`
   * in the order of events; one whose start is not known is older than every change.
   */
  changedSince(began: number | undefined): boolean {
    return (
      [...this.inStack].some(({ changed }) => changed === 'any') ||
      this.lastAt > (began ?? Number.NEGATIVE_INFINITY)
    );
  }

  private count(changed: RelatedConcepts, made: Promise<unknown>): void {
    const counted = { changed };
    this.inStack.add(counted);
    const ended = () => {
      this.inStack.delete(counted);
    };
    made.then(ended, ended);
  }
}

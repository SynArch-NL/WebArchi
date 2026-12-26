// The objects that come into an open view by another way than the view's own edits (ADR-0014, #506):
// an Undo or a Redo, which run in the command stack, an import into the model, and another tab's
// change. A view shows them only once it has read itself again, so a gesture that depends on every
// child of a container (Order ▸, Delete from View (keep children)) asks here whether the view as shown
// may lack some. The view itself counts the objects of its own edits, from when they are asked for
// (`viewEdits.ts`, #476).
//
// Which view the objects come into is not told: an operation names their container, and an event of
// the model's stream only the types of its parts. So they count for every open view, which costs such
// a gesture in another view one read more until that view has read itself again.

import { nextEventSequence } from '../api/queries.ts';

export class AddedObjects {
  /** The Undos and Redos asked for and not answered yet. */
  private steps = 0;
  /** When objects were added last, or may have been, in the order of events. */
  private lastAt = Number.NEGATIVE_INFINITY;

  /**
   * Counts an Undo or a Redo from when it is asked for until it is answered, whatever it does: which
   * edit it is of is known only in its turn in the command stack.
   */
  async during<T>(step: Promise<T>): Promise<T> {
    this.steps += 1;
    try {
      return await step;
    } finally {
      this.steps -= 1;
    }
  }

  /** Objects were added, or may have been; told before the reads that follow begin. */
  added(): void {
    this.lastAt = nextEventSequence();
  }

  /**
   * Whether a view may lack objects when the read that it shows began at `began`, in the order of
   * events; one whose start is not known lacks whatever was added.
   */
  missingFrom(began: number | undefined): boolean {
    return this.steps > 0 || this.lastAt > (began ?? Number.NEGATIVE_INFINITY);
  }
}

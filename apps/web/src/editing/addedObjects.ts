// The objects that come into a container of an open view by another way than the view's own edits
// (ADR-0014, #506): new objects, and objects of the view that are nested in another container. The ways
// are an Undo or a Redo, which run in the command stack, an import into the model, an edit that adds
// objects and that the view handed over before it was closed and opened again (its nestings do not
// count then, #587), and another tab's change. A view shows them
// only once it has read itself again, so a gesture that depends on every child of a container (Order ▸,
// Delete from View (keep children)) asks here whether the containers as shown may lack some. The view
// itself counts the new objects of its own edits, from when they are asked for (`viewEdits.ts`, #476),
// and shows its own nestings at once.
//
// Which view the objects come into is not told: an operation names their container, and an event of
// the model's stream only the types of its parts. So they count for every open view, which costs such
// a gesture in another view one read more until that view has read itself again.

import { nextEventSequence } from '../api/queries.ts';

export class AddedObjects {
  /** The Undos, Redos, and edits that add objects, asked for and not ended yet. */
  private underWay = 0;
  /** When objects came last, or may have come, in the order of events. */
  private lastAt = Number.NEGATIVE_INFINITY;

  /**
   * Counts an Undo or a Redo from when it is asked for until it is answered, refused, or dropped,
   * whatever it does, as which edit it is of is known only in its turn in the command stack; and in
   * the same way an edit that adds objects, from when the stack gets it.
   */
  async during<T>(made: Promise<T>): Promise<T> {
    this.underWay += 1;
    try {
      return await made;
    } finally {
      this.underWay -= 1;
    }
  }

  /** Objects came, or may have come; told before the reads that follow begin. */
  added(): void {
    this.lastAt = nextEventSequence();
  }

  /**
   * Whether the containers of a view may lack objects when the read that it shows began at `began`, in
   * the order of events; one whose start is not known lacks whatever came.
   */
  missingFrom(began: number | undefined): boolean {
    return this.underWay > 0 || this.lastAt > (began ?? Number.NEGATIVE_INFINITY);
  }
}

// Whether the children of the containers of an open view may be others than the view shows, by another
// way than the view's own edits (ADR-0014, #506, #585): new objects, objects of the view that are nested
// in another container, and, after an Undo or a Redo, also objects that left, moved, or changed. The
// ways are an Undo or a Redo, which run in the command stack, an import into the model or another edit
// that adds objects, and another tab's change that brings objects. A gesture that depends on every
// child of a container (Order ▸, Delete from View (keep children)), and a nesting or a drop from the
// model tree, which add the connections that the view lacks (#603), ask here whether they have to read
// the view themselves. The view itself counts the new objects of its own edits, from when they are asked for
// (`viewEdits.ts`, #476), and shows its own nestings at once. An edit that still reads before it adds
// objects, such as a paste that waits for its copy, is counted in `EditingContext.tsx` until the stack gets it.
//
// An Undo or a Redo counts until the view has read itself, whatever it does, although the view shows at
// once what it leaves (#566): these gestures write the place of every child, so they are not made on
// what the web worked out, but on what is stored.
//
// Which view the objects are in is not told: an operation names their container, and an event of the
// model's stream only the types of its parts. So they count for every open view, which costs such a
// gesture in another view one read more until that view has read itself again.

import { nextEventSequence } from '../api/queries.ts';

export class AddedObjects {
  /** The Undos, Redos, and edits that add objects, asked for and not ended yet. */
  private underWay = 0;
  /** When the children of a container changed last, or may have, in the order of events. */
  private lastAt = Number.NEGATIVE_INFINITY;

  /**
   * Counts an Undo or a Redo from when it is asked for until it is answered, refused, or dropped,
   * whatever it does, as what it changes is known only in its turn in the command stack; and in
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

  /** The children of a container changed, or may have; told before the reads that follow begin. */
  changed(): void {
    this.lastAt = nextEventSequence();
  }

  /**
   * Whether they may be others than those of a view whose read, which it shows, began at `began`, in
   * the order of events; one whose start is not known is older than every change.
   */
  changedSince(began: number | undefined): boolean {
    return this.underWay > 0 || this.lastAt > (began ?? Number.NEGATIVE_INFINITY);
  }
}

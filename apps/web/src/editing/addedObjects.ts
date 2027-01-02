// Whether the children of the containers of an open view may be others than the view shows, by another
// way than the view's own edits (ADR-0014, #506, #585): new objects, objects of the view that are nested
// in another container, and, after an Undo or a Redo, also objects that left, moved, or changed. The
// ways are an Undo or a Redo, which run in the command stack, an import into the model or another edit
// that adds objects, and another tab's change that brings objects. A gesture that depends on every
// child of a container (Order ▸, Delete from View (keep children)), and a nesting or a drop from the
// model tree, which add the connections that the view lacks (#603), ask here whether they have to read
// the view themselves. The view itself counts the new objects of its own edits, from when they are asked for
// (`viewEdits.ts`, #476), and shows its own nestings at once.
//
// An Undo or a Redo counts until the view has read itself, whatever it does, although the view shows at
// once what it leaves (#566): these gestures write the place of every child, so they are not made on
// what the web worked out, but on what is stored.
//
// Which view the objects are in is not told: an operation names their container, and an event of the
// model's stream only the types of its parts. So they count for every open view, which costs such a
// gesture in another view one read more until that view has read itself again. An edit that was made before
// the model was closed and opened again counts here too, also a nesting or a connection (#423): no view
// shows it at once any more.

import { nextEventSequence } from '../api/queries.ts';
import { noEdits, type LastEdits } from './openEditing.ts';

export class AddedObjects {
  /**
   * What is in the line of the command stack, in its order, and whether it counts: an Undo or a Redo
   * whatever it does, as what it changes is known only in its turn, and an edit that adds objects, also
   * while it still reads, as a paste that waits for its copy does.
   */
  private readonly line = new Map<object, boolean>();
  /** When the children of a container changed last, or may have, which the editings of the model share. */
  private readonly last: Pick<LastEdits, 'childrenAt'>;

  constructor(last: Pick<LastEdits, 'childrenAt'> = noEdits()) {
    this.last = last;
  }

  /** An edit or a step has its place in the line (`Placed`), or it is known now that it counts. */
  placed(asked: object, counts: boolean): void {
    this.line.set(asked, counts);
  }

  /** It left the line: it is over, or stepped aside. */
  left(asked: object): void {
    this.line.delete(asked);
  }

  /** The children of a container changed, or may have; told before the reads that follow begin. */
  changed(): void {
    this.last.childrenAt = nextEventSequence();
  }

  /**
   * Whether they may be others than those of a view whose read, which it shows, began at `began`, in
   * the order of events; one whose start is not known is older than every change. For the edit
   * `asked`, what comes after it in the line does not count.
   */
  changedSince(began: number | undefined, asked?: object): boolean {
    const line = [...this.line];
    const at = line.findIndex(([each]) => each === asked);
    return (
      line.slice(0, at < 0 ? undefined : at).some(([, counts]) => counts) ||
      this.last.childrenAt > (began ?? Number.NEGATIVE_INFINITY)
    );
  }
}

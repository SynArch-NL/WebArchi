// The edits that can change a relationship of the model and have not ended (ADR-0014, #609): those that the
// command stack has, and those that wait in the order of a view before that. A gesture that goes by the
// relationships of some concepts, such as a nesting for which ARM may ask its question, waits for these
// alone. An Undo or a Redo does not count here: which edit it is of is known only in its turn, so every
// one counts (`ViewEdits.afterSteps`).

import { changesOneOf, type ChangedRelationships } from '@webarchi/editing';

/** The concepts whose relationships a gesture goes by, as `changesOneOf` takes them. */
export type GoesBy = readonly [conceptIds: readonly string[], others?: readonly string[]];

export class RelationshipEdits {
  private readonly edits = new Set<{
    readonly changed: ChangedRelationships;
    readonly ended: Promise<void>;
  }>();

  /** An edit is there that can change these, until the answer is called. */
  add(changed: ChangedRelationships): () => void {
    let end: () => void = () => undefined;
    const edit = { changed, ended: new Promise<void>((resolve) => (end = resolve)) };
    this.edits.add(edit);
    return () => {
      this.edits.delete(edit);
      end();
    };
  }

  /** Of the edits that there are now, waits for those that can change one that a gesture goes by. */
  now(): (...by: GoesBy) => Promise<void> {
    const edits = [...this.edits];
    return async (...by) => {
      const changing = edits.filter(({ changed }) => changesOneOf(changed, ...by));
      await Promise.all(changing.map(({ ended }) => ended));
    };
  }
}

// The edits of the model that a view that opens waits for (ADR-0014, #587, #599): what is under way or waits,
// wherever it was made, and when the last of it was answered. A view that opens shows a read that has all of
// that, so it needs to know none of the edits. An open view goes by its own edits and the Undos and Redos
// (`ViewReads`). A sign-out waits for them too, of every model of the page (`api/changesUnderWay.ts`, #612).
// The last answer is the model's and not this editing's, as it may come to one that has ended (#423).

import { noEdits, type LastEdits } from './openEditing.ts';

export class ModelEdits {
  private readonly edits = new Set<{ readonly counts: () => boolean }>();
  private readonly followers = new Set<() => void>();
  private readonly count: () => () => void;
  /** When the last edit was answered, in the order of events that the reads of views share. */
  private readonly last: Pick<LastEdits, 'answeredAt'>;

  /**
   * `count` counts an edit for a sign-out, until its answer is called; `last` is what the editings of the
   * model share.
   */
  constructor(count: () => () => void, last: Pick<LastEdits, 'answeredAt'> = noEdits()) {
    this.count = count;
    this.last = last;
  }

  /**
   * An edit is asked for: until the answer is called, once, views that open wait for it while `counts` says
   * so. They do not wait for one that has stepped aside, as its view asks a question out of sight (#573):
   * nothing of it is stored, and it may wait for as long as the user works elsewhere.
   */
  began(counts: () => boolean): () => void {
    const edit = { counts };
    this.edits.add(edit);
    const over = this.count();
    return () => {
      if (this.edits.delete(edit)) {
        over();
        this.look();
      }
    };
  }

  /** An edit, an Undo, or a Redo was answered, whatever the answer, before the reads that it sets off began. */
  answered(at: number): void {
    this.last.answeredAt = at;
  }

  /** Whether there is no edit that a view that opens waits for. */
  atRest(): boolean {
    return [...this.edits].every(({ counts }) => !counts());
  }

  /**
   * Whether a read of a view that began at `began` shows all that the edits left. A read whose start is
   * not known counts as begun now.
   */
  shownBy(began: number | undefined): boolean {
    return this.atRest() && (began === undefined || began > this.last.answeredAt);
  }

  /** Calls `follower` each time that no edit is waited for any more; the answer ends that. */
  follow(follower: () => void): () => void {
    this.followers.add(follower);
    return () => {
      this.followers.delete(follower);
    };
  }

  /** Tells the views that open, when no edit is waited for: also as a view begins to ask out of sight. */
  look(): void {
    if (this.atRest()) {
      this.followers.forEach((follower) => {
        follower();
      });
    }
  }
}

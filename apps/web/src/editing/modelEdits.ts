// The edits of the model that a view that opens waits for (ADR-0014, #587, #599): what is under way or waits,
// wherever it was made, and when the last of it was answered. A view that opens shows a read that has all of
// that, so it needs to know none of the edits. An open view goes by its own edits and the Undos and Redos
// (`ViewReads`). A sign-out waits for them too, of every model of the page (`api/changesUnderWay.ts`, #612).

/** An edit that views that open wait for (`ModelEdits.began`). */
export interface AwaitedEdit {
  /** It is handed over, and waits behind no view any more. */
  readonly waitsNoMore: () => void;
  /** It is answered, refused, or dropped: no view waits for it. */
  readonly end: () => void;
}

export class ModelEdits {
  private readonly edits = new Set<{ behind: readonly object[] }>();
  /** When the last edit was answered, in the order of events that the reads of views share. */
  private lastAnswerAt = Number.NEGATIVE_INFINITY;
  private readonly followers = new Set<() => void>();
  private readonly asksUnseen: (view: object) => boolean;
  private readonly count: () => () => void;

  /**
   * `asksUnseen` tells whether a view, by its order, asks a question that the user does not see (#573), and
   * `count` counts an edit for a sign-out, until its answer is called.
   */
  constructor(asksUnseen: (view: object) => boolean, count: () => () => void) {
    this.asksUnseen = asksUnseen;
    this.count = count;
  }

  /**
   * An edit is asked for: views that open wait for it until it ends. While it still waits in the order of
   * a view (`behind`) that asks a question out of sight, they do not: nothing of it is stored, and it may
   * wait for as long as the user works elsewhere.
   */
  began(behind: Iterable<object> = []): AwaitedEdit {
    const edit: { behind: readonly object[] } = { behind: [...behind] };
    this.edits.add(edit);
    const over = this.count();
    return {
      waitsNoMore: () => {
        edit.behind = [];
      },
      end: () => {
        if (this.edits.delete(edit)) {
          over();
          this.look();
        }
      },
    };
  }

  /** An edit, an Undo, or a Redo was answered, whatever the answer, before the reads that it sets off began. */
  answered(at: number): void {
    this.lastAnswerAt = at;
  }

  /** Whether there is no edit that a view that opens waits for. */
  atRest(): boolean {
    return [...this.edits].every(({ behind }) => behind.some(this.asksUnseen));
  }

  /**
   * Whether a read of a view that began at `began` shows all that the edits left. A read whose start is
   * not known counts as begun now.
   */
  shownBy(began: number | undefined): boolean {
    return this.atRest() && (began === undefined || began > this.lastAnswerAt);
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

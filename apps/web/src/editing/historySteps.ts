// The Undos and Redos of the open model as its open views follow them (ADR-0014, issue #566). An Undo
// or a Redo runs in the command stack, outside the views' own edits, but a view shows what it leaves
// at once, as it shows its own edits, so that a gesture right after it is built on what is stored then.
// So each open view hears of it when it is asked for, when it is handed over to the stack, with the
// edit that it is expected to apply to, when its turn comes, with the edit that it does apply to, and
// when it ended. What a view shows of an edit is kept with the edit (`ShownEdits`), for the steps of it
// that follow, for as long as the history has the edit.
//
// From when a step is handed over to the stack, it counts for the reads of every view, open or not
// (`MadeOfView`), so that a view that opens meanwhile starts from what the step left (#599). While it waits
// for its turn before that, nothing of it is stored: a view that opens shows itself, and follows it too.

import type { Operation } from '@webarchi/app-api-client';
import type { EditKey, EditOutcome, MadeOfView } from '@webarchi/editing';

import type { ShownChange } from '../views/sceneChange.ts';

/** What the view that made an edit shows of it at once (#448). */
export interface ShownEdit {
  /**
   * The connections that it shows with their new ends: a gesture on them after the edit is built on
   * those ends, so it is moved on over it (`OwnVersions`).
   */
  readonly connections?: readonly string[];
  /** What the edit changed on the scene, for an Undo or a Redo of it (#566). */
  readonly change?: ShownChange;
}

/** What the views showed of the edits, by the key that the command stack tells each edit by. */
export class ShownEdits {
  private readonly shown = new WeakMap<EditKey, ShownEdit>();

  of(edit: EditKey): ShownEdit | undefined {
    return this.shown.get(edit);
  }

  /**
   * Keeps what a view shows of an edit, and nothing else that it hands over with that, such as the
   * scene from before the edit: this lives as long as the edit is in the history.
   */
  keep(edit: EditKey, { connections, change }: ShownEdit): void {
    this.shown.set(edit, {
      ...(connections === undefined ? {} : { connections }),
      ...(change === undefined ? {} : { change }),
    });
  }
}

/** An Undo or a Redo of an edit. */
export interface HistoryStep {
  readonly step: 'undo' | 'redo';
  /** The edit that it undoes or makes again. */
  readonly edit: EditKey;
  /** The operation that it sends, when that is known: not while a step of the edit is under way. */
  readonly sends: Operation | undefined;
  /** What the edit's view showed of the edit at once, or of its last step, if it did. */
  readonly change: ShownChange | undefined;
  /** Keeps what a view shows of the step, for the next step of the edit. */
  readonly keep: (change: ShownChange) => void;
}

/** An Undo or a Redo that was asked for, as one open view follows it. */
export interface StepOnView {
  /**
   * It is handed over to the command stack, and is expected to be this step when what waits before it
   * is made; nothing is left to undo or redo then without one.
   */
  readonly expect: (step: HistoryStep | undefined) => void;
  /** Its turn came: it is this step, and is sent once this is done. */
  readonly begin: (step: HistoryStep) => Promise<void>;
  /** The components that the view shows as the step leaves them. */
  readonly shown: () => readonly string[];
  /**
   * It ended, answered at `answeredAt` in the order of events that the reads share, or was not sent
   * (`dropped`). Only the first call counts.
   */
  readonly end: (outcome: EditOutcome, answeredAt?: number, error?: unknown) => void;
}

/** An open view, which follows the Undos and Redos of its model. */
export interface HistoryView {
  /** The group of the view's edits in the command stack. */
  readonly group: string;
  /**
   * An Undo or a Redo is asked for now. `dropWaiting` drops the view's edits that wait in the command
   * stack, for a view that finds that they were made on a scene that never came.
   */
  readonly follow: (dropWaiting: () => void) => StepOnView;
}

export class HistorySteps {
  private readonly views = new Set<HistoryView>();
  private readonly drop: (group: string) => void;
  /** What counts for the reads of every view (`MadeOfView`). */
  private readonly reads: MadeOfView;
  /** How a view that opens follows each step that has not ended. */
  private readonly joins = new Set<(view: HistoryView) => void>();
  /** The step whose turn it is in the command stack, for the answer to it. */
  private current: StepOnView | undefined;

  /**
   * `drop` drops the edits of a group that wait in the command stack; `reads` is what the reads of
   * every view share.
   */
  constructor(drop: (group: string) => void, reads: MadeOfView) {
    this.drop = drop;
    this.reads = reads;
  }

  /**
   * A view is open, and follows every step asked for from now on, and those that have not ended; the
   * answer ends that for the steps asked for after it.
   */
  open(view: HistoryView): () => void {
    this.views.add(view);
    for (const join of this.joins) {
      join(view);
    }
    return () => {
      this.views.delete(view);
    };
  }

  /** An Undo or a Redo is asked for: every open view follows it, as one. */
  asked(): StepOnView {
    const steps: StepOnView[] = [];
    const join = (view: HistoryView) => {
      steps.push(
        view.follow(() => {
          this.drop(view.group);
        }),
      );
    };
    this.views.forEach(join);
    this.joins.add(join);
    let handedOver = false;
    let ended = false;
    const asked: StepOnView = {
      expect: (step) => {
        handedOver = true;
        this.reads.editStarted();
        steps.forEach((each) => {
          each.expect(step);
        });
      },
      begin: async (step) => {
        await Promise.all(steps.map((each) => each.begin(step)));
        this.current = asked;
      },
      shown: () => steps.flatMap((each) => each.shown()),
      end: (outcome, answeredAt, error) => {
        if (ended) {
          return;
        }
        ended = true;
        this.joins.delete(join);
        if (handedOver) {
          // A step that may have been stored is stored for the reads: only the view that showed it is
          // to take no change when that is not known. A refused one left what was read before it.
          const mayBeStored = outcome === 'stored' || outcome === 'unknown';
          this.reads.editEnded(mayBeStored ? 'stored' : 'dropped', answeredAt);
        }
        steps.forEach((each) => {
          each.end(outcome, answeredAt, error);
        });
      },
    };
    return asked;
  }

  /** The step that is sent now. */
  underWay(): StepOnView | undefined {
    return this.current;
  }
}

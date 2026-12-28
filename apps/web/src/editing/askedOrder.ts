// The order in which the edits, the Undos, and the Redos of the open model are asked for (ADR-0014, issues
// #510 and #566). Archi's command stack, one per model, holds them in that order. Here an edit of a view
// may wait in the view before it is handed over to the command stack, such as a drag behind a deletion
// under way, while a format in the Properties or an edit of another view reaches the stack at once. So the
// stack does not know yet of every edit that was asked for, and an Undo that always went to it at once
// would undo an older edit than the last one. This keeps when each was asked for, in the open views and
// outside them, and what still waits. So it tells where an Undo or a Redo has to wait: wherever something
// still waits that was asked for since the edit that it would apply to if it went now. An edit from before
// that one does not hold it up: the Undo of a format goes at once, although a drag from before the format
// still waits.

import type { EditKey } from '@webarchi/editing';

/**
 * The turn of an Undo, a Redo, or an edit in the order of a view in which something waits (#510): `come`
 * resolves once what was asked for before it is handed over to the command stack, and never
 * rejects; what is asked for after it waits until `end`, once it is handed over itself.
 */
export interface Turn {
  readonly come: Promise<void>;
  readonly end: () => void;
}

/** The orders of views in which something waits, each with how a turn is taken in it. */
export type ViewOrders = ReadonlyMap<object, () => Turn>;

/** A turn in each of these orders at once; nothing when there are none. */
export function turnIn(orders: ViewOrders): Turn | undefined {
  if (orders.size === 0) {
    return undefined;
  }
  const turns = [...orders.values()].map((take) => take());
  return {
    come: Promise.all(turns.map((turn) => turn.come)).then(() => undefined),
    end: () => {
      for (const turn of turns) {
        turn.end();
      }
    },
  };
}

/** An edit that was asked for, by which the command stack knows it too (`EditKey`). */
export interface AskedEdit {
  /** It is handed over to the command stack, or dropped before that. */
  readonly waitsNoMore: () => void;
}

export class AskedOrder {
  /** How many edits, Undos, and Redos were asked for: the place of the last one among them. */
  private last = 0;
  /** What waits, by its place, with the orders in which it does. */
  private readonly waiting = new Map<number, ViewOrders>();
  /** The places of the Undos and the Redos that wait. */
  private readonly waitingSteps = new Set<number>();
  /** The place of each edit. */
  private readonly askedAt = new WeakMap<EditKey, number>();
  /** The place of the Undo that undid an edit last. */
  private readonly undoneAt = new WeakMap<EditKey, number>();

  /**
   * An edit is asked for, which waits in these orders; it goes at once when there are none. `gone` is
   * called once it waits no more.
   */
  edit(waitsIn: ViewOrders, gone?: () => void): AskedEdit {
    const at = this.ask(waitsIn);
    const edit: AskedEdit = {
      waitsNoMore: () => {
        this.waiting.delete(at);
        gone?.();
      },
    };
    this.askedAt.set(edit, at);
    return edit;
  }

  /**
   * An Undo or a Redo is asked for. `next` tells the edit that one would apply to if the command stack
   * got it now, if any (`CommandStack.next`). What this gives tells where the step has to take a turn
   * before it is handed over to the command stack; it is handed over once that is nowhere. It is asked
   * again when the turn has come, as the edit that the step waited for may not have been made.
   */
  step(
    step: 'undo' | 'redo',
    next: (step: 'undo' | 'redo') => EditKey | undefined,
  ): () => ViewOrders {
    const at = this.ask(new Map());
    return () => {
      const edit = next(step);
      // With nothing to redo, a Redo comes after the last edit. Without any edit, the step would be of one
      // from before all that waits.
      const [times, of] =
        step === 'redo' && edit !== undefined
          ? [this.undoneAt, edit]
          : [this.askedAt, edit ?? next('undo')];
      const since = (of === undefined ? undefined : times.get(of)) ?? 0;
      this.waiting.delete(at);
      const behind = new Map(
        [...this.waiting].flatMap(([other, waitsIn]) =>
          other > since && other < at ? [...waitsIn] : [],
        ),
      );
      if (behind.size > 0) {
        this.waiting.set(at, behind);
        this.waitingSteps.add(at);
        return behind;
      }
      this.waitingSteps.delete(at);
      if (step === 'undo' && edit !== undefined) {
        this.undoneAt.set(edit, at);
      }
      return behind;
    };
  }

  /** The orders of views in which an Undo or a Redo waits now. */
  stepsWaitIn(): ReadonlySet<object> {
    return new Set(
      [...this.waitingSteps].flatMap((at) => [...(this.waiting.get(at)?.keys() ?? [])]),
    );
  }

  private ask(waitsIn: ViewOrders): number {
    this.last += 1;
    if (waitsIn.size > 0) {
      this.waiting.set(this.last, waitsIn);
    }
    return this.last;
  }
}

// The order in which the edits, the Undos, and the Redos are asked for (`askedOrder.ts`, #510, #566): where
// an Undo or a Redo waits before the command stack gets it. The rule is held in random sequences over two
// views and the edits outside them; what the workbench does with it is in `afterUndo.test.tsx` and
// `views.test.tsx`.

import { describe, expect, it } from 'vitest';

import {
  AskedOrder,
  type AskedEdit,
  type Turn,
  type ViewOrders,
} from '../src/editing/askedOrder.ts';

/** The order of a view, by its name: how a turn is taken in it is the workbench's. */
interface View {
  readonly name: 'A' | 'B';
}
const A: View = { name: 'A' };
const B: View = { name: 'B' };
const noTurn = (): Turn => {
  throw new Error('No turn is taken here');
};
const inViews = (...views: readonly View[]): ViewOrders =>
  new Map(views.map((view) => [view, noTurn] as const));

/** The command stack, as far as the order needs it: every edit and step that it gets is made at once. */
class Stack {
  readonly undos: AskedEdit[] = [];
  readonly redos: AskedEdit[] = [];
  readonly next = (step: 'undo' | 'redo') => (step === 'undo' ? this.undos : this.redos).at(-1);
  run(edit: AskedEdit) {
    edit.waitsNoMore();
    this.undos.push(edit);
    this.redos.length = 0;
  }
  /** Undoes the last edit, or makes the last one undone again; gives it. */
  step(step: 'undo' | 'redo'): AskedEdit | undefined {
    const [from, to] = step === 'undo' ? [this.undos, this.redos] : [this.redos, this.undos];
    const edit = from.pop();
    if (edit !== undefined) {
      to.push(edit);
    }
    return edit;
  }
}

describe('where an Undo or a Redo waits (#566)', () => {
  const start = () => {
    const [order, stack] = [new AskedOrder(), new Stack()];
    const made = () => {
      const edit = order.edit(inViews());
      stack.run(edit);
      return edit;
    };
    const ask = (step: 'undo' | 'redo') => order.step(step, stack.next);
    /** The views in which a step has to wait; it is made when there are none. */
    const goes = (step: 'undo' | 'redo', waitsIn: () => ViewOrders) => {
      const views = [...waitsIn().keys()].map((view) => (view as View).name).sort();
      return views.length > 0 ? views : stack.step(step);
    };
    return { order, stack, made, ask, goes };
  };

  it('is nowhere when nothing waits', () => {
    const { made, ask, goes } = start();
    expect(goes('undo', ask('undo'))).toBeUndefined();
    const edit = made();
    expect(goes('undo', ask('undo'))).toBe(edit);
    expect(goes('redo', ask('redo'))).toBe(edit);
  });

  it('is behind the last edit that is not undone yet, and not for an edit before it that waits', () => {
    const { order, stack, made, ask, goes } = start();
    const first = made();
    const waiting = order.edit(inViews(A));
    // A format, which goes at once.
    const format = made();
    expect(goes('undo', ask('undo'))).toBe(format);
    expect(goes('redo', ask('redo'))).toBe(format);
    // With nothing left to make again, a Redo waits for no edit from before the format either.
    expect(goes('redo', ask('redo'))).toBeUndefined();
    expect(goes('undo', ask('undo'))).toBe(format);
    // The next one is of the edit that waits, and the one after that of the edit before it.
    const [second, third] = [ask('undo'), ask('undo')];
    expect(goes('undo', second)).toEqual(['A']);
    expect(goes('undo', third)).toEqual(['A']);
    stack.run(waiting);
    // The third keeps its place behind the second.
    expect(goes('undo', third)).toEqual(['A']);
    expect(goes('undo', second)).toBe(waiting);
    expect(goes('undo', third)).toBe(first);
  });

  it('is behind an edit that was asked for since the Undo that a Redo would make again', () => {
    const { order, stack, made, ask, goes } = start();
    const first = made();
    expect(goes('undo', ask('undo'))).toBe(first);
    const waiting = order.edit(inViews(B));
    const redo = ask('redo');
    expect(goes('redo', redo)).toEqual(['B']);
    stack.run(waiting);
    expect(goes('redo', redo)).toBeUndefined();
  });

  it('is behind an edit before it when the one that it waited for is not made', () => {
    const { order, stack, made, ask, goes } = start();
    made();
    const before = order.edit(inViews(A));
    const last = order.edit(inViews(B));
    const undo = ask('undo');
    expect(goes('undo', undo)).toEqual(['A', 'B']);
    last.waitsNoMore();
    expect(goes('undo', undo)).toEqual(['A']);
    stack.run(before);
    expect(goes('undo', undo)).toBe(before);
  });

  it('tells in which views one waits now, and not where an edit alone waits (#573)', () => {
    const { order, stack, made, ask, goes } = start();
    made();
    const waiting = order.edit(inViews(A));
    order.edit(inViews(B)).waitsNoMore();
    expect([...order.stepsWaitIn()]).toEqual([]);
    const undo = ask('undo');
    expect(goes('undo', undo)).toEqual(['A']);
    expect([...order.stepsWaitIn()]).toEqual([A]);
    // An edit after it does not hold it up.
    order.edit(inViews(B));
    expect([...order.stepsWaitIn()]).toEqual([A]);
    stack.run(waiting);
    expect(goes('undo', undo)).toBe(waiting);
    expect([...order.stepsWaitIn()]).toEqual([]);
  });

  /** What waits in the orders of views, until its turn comes in each of them. */
  interface Waiting {
    readonly at: number;
    readonly views: readonly View[];
    readonly isEdit: boolean;
    readonly go: () => void;
  }
  const random = (seed: number) => {
    let state = seed;
    return () => {
      state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
      return state / 2_147_483_648;
    };
  };

  it('lets no Undo or Redo overtake an edit asked for since the one that it applies to, in any sequence', () => {
    let [waited, atOnce, dropped] = [0, 0, 0];
    for (let seed = 1; seed <= 3000; seed += 1) {
      const next = random(seed);
      const [order, stack] = [new AskedOrder(), new Stack()];
      const queues = new Map<View, Waiting[]>([
        [A, []],
        [B, []],
      ]);
      /** The views in which a turn was taken, behind which an edit outside the views waits too. */
      const turnsIn = new Set<View>();
      /** When each edit was asked for, and when it was undone last. */
      const askedAt = new Map<AskedEdit, number>();
      const undoneAt = new Map<AskedEdit, number>();
      const said: string[] = [];
      const sequence = () => `seed ${String(seed)}: ${said.join('; ')}`;
      let at = 0;
      const waitIn = (item: Waiting) => {
        for (const view of item.views) {
          queues.get(view)?.push(item);
        }
      };
      const waitingNow = () => [...queues.values()].flat();

      const askEdit = (views: readonly View[]) => {
        at += 1;
        const place = at;
        const edit = order.edit(inViews(...views));
        askedAt.set(edit, place);
        said.push(`edit ${String(place)} in ${views.map(({ name }) => name).join('')}`);
        const go = () => {
          if (next() < 0.2) {
            dropped += 1;
            edit.waitsNoMore();
            said.push(`edit ${String(place)} is not made`);
          } else {
            stack.run(edit);
            said.push(`edit ${String(place)} is made`);
          }
        };
        if (views.length === 0) {
          go();
        } else {
          waitIn({ at, views, isEdit: true, go });
        }
      };
      const askStep = (which: 'undo' | 'redo') => {
        at += 1;
        const place = at;
        said.push(`${which} ${String(place)}`);
        const waitsIn = order.step(which, stack.next);
        /** What it applies to now, by when that was asked for, or undone. */
        const since = () => {
          const edit = stack.next(which);
          return edit === undefined
            ? undefined
            : ((which === 'undo' ? askedAt : undoneAt).get(edit) ?? 0);
        };
        const go = () => {
          const views = [...waitsIn().keys()] as View[];
          if (views.length > 0) {
            waited += 1;
            for (const view of views) {
              turnsIn.add(view);
            }
            waitIn({ at: place, views, isEdit: false, go });
            return;
          }
          // An Undo with nothing to undo would be of an edit that waits.
          const from = since() ?? (which === 'undo' ? 0 : Infinity);
          const edit = stack.step(which);
          said.push(`${which} ${String(place)} is of ${String(edit && askedAt.get(edit))}`);
          const overtaken = waitingNow().filter((each) => each.at > from && each.at < place);
          expect(overtaken, sequence()).toEqual([]);
          if (edit !== undefined && which === 'undo') {
            undoneAt.set(edit, place);
          }
        };
        // It goes at once when all that waits was asked for before that.
        const [from, waiting, before] = [since(), waitingNow(), waited];
        go();
        if (from !== undefined && waiting.every((each) => each.at < from)) {
          atOnce += waiting.length > 0 ? 1 : 0;
          expect(waited, sequence()).toBe(before);
        }
      };
      /** The turn of what waits first in a view, if it is the first in each of its views. */
      const advance = (view: View) => {
        const [first] = queues.get(view) ?? [];
        if (first?.views.some((each) => queues.get(each)?.[0] !== first) ?? true) {
          return;
        }
        for (const each of first?.views ?? []) {
          queues.get(each)?.shift();
          if (queues.get(each)?.length === 0) {
            turnsIn.delete(each);
          }
        }
        first?.go();
      };

      for (let count = 0; count < 24; count += 1) {
        const which = next();
        if (which < 0.3) {
          askEdit([next() < 0.7 ? A : B]);
        } else if (which < 0.4) {
          askEdit([...turnsIn]);
        } else if (which < 0.65) {
          askStep('undo');
        } else if (which < 0.75) {
          askStep('redo');
        } else {
          advance(next() < 0.5 ? A : B);
        }
      }
      for (let left = 0; left < 400 && waitingNow().length > 0; left += 1) {
        advance(left % 2 === 0 ? A : B);
      }
      expect(waitingNow().length, sequence()).toBe(0);
    }
    // The sequences reach each of the cases.
    expect(Math.min(waited, atOnce, dropped)).toBeGreaterThan(100);
  });
});

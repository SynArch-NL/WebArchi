// The command stack of a model (development agreements §9: random command sequences with undo).
// The app-api is a fake here: a store of values with a version per key, whose operations answer
// their inverse and refuse an outdated version with a conflict, as the operations route does
// (ADR-0014).

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  CommandStack,
  DroppedEdit,
  HistoryStepFailed,
  type StackState,
} from '../src/command-stack.ts';

interface SetOperation {
  readonly key: string;
  readonly value: string;
  readonly expected: string;
}

interface SetResult {
  readonly changed: boolean;
  readonly inverse: SetOperation;
}

class Conflict extends Error {}

/**
 * A store of values with a version per key, as the app-api keeps a version per object: a hash of
 * its content, so that a value that returns gets its earlier version back.
 */
class FakeStore {
  readonly values = new Map<string, string>();
  calls = 0;

  version(key: string): string {
    return `v:${this.values.get(key) ?? ''}`;
  }

  readonly apply = (operation: SetOperation): Promise<SetResult> => {
    this.calls += 1;
    const { key, value, expected } = operation;
    if (expected !== this.version(key)) {
      return Promise.reject(new Conflict(`${key} changed`));
    }
    const previous = this.values.get(key) ?? '';
    if (previous === value) {
      return Promise.resolve({ changed: false, inverse: { key, value, expected } });
    }
    this.write(key, value);
    return Promise.resolve({
      changed: true,
      inverse: { key, value: previous, expected: this.version(key) },
    });
  };

  /** A change by someone else, without the stack knowing. */
  write(key: string, value: string): void {
    this.values.set(key, value);
  }

  snapshot(): Record<string, string> {
    return Object.fromEntries([...this.values].filter(([, value]) => value !== ''));
  }
}

/** A key per name, the same object for the same name. */
function keysOf(): (name: string) => object {
  const keys = new Map<string, object>();
  return (name) => {
    const key = keys.get(name) ?? { name };
    keys.set(name, key);
    return key;
  };
}

const set = (store: FakeStore, key: string, value: string): SetOperation => ({
  key,
  value,
  expected: store.version(key),
});

describe('the command stack', () => {
  it('keeps an edit under its label, undoes and redoes it with the inverses', async () => {
    const store = new FakeStore();
    const stack = new CommandStack(store.apply);
    await stack.run('Rename', set(store, 'a', 'one'));
    expect(stack.getState()).toMatchObject({ undo: 'Rename', redo: undefined, undoDepth: 1 });
    await stack.undo();
    expect(store.snapshot()).toEqual({});
    expect(stack.getState()).toMatchObject({ undo: undefined, redo: 'Rename', redoDepth: 1 });
    await stack.redo();
    expect(store.snapshot()).toEqual({ a: 'one' });
    expect(stack.getState()).toMatchObject({ undo: 'Rename', redo: undefined });
  });

  it('keeps no edit that changed nothing, and a new edit empties the redo history', async () => {
    const store = new FakeStore();
    const stack = new CommandStack(store.apply);
    await stack.run('Rename', set(store, 'a', ''));
    expect(stack.getState().undoDepth).toBe(0);
    await stack.run('Rename', set(store, 'a', 'one'));
    await stack.run('Change Documentation', set(store, 'b', 'two'));
    await stack.undo();
    expect(stack.getState().redo).toBe('Change Documentation');
    await stack.run('Rename', set(store, 'a', 'three'));
    expect(stack.getState()).toMatchObject({ undoDepth: 2, redoDepth: 0, redo: undefined });
  });

  it('keeps nothing of a refused edit, and passes on its error', async () => {
    const store = new FakeStore();
    const stack = new CommandStack(store.apply);
    await expect(
      stack.run('Rename', { key: 'a', value: 'x', expected: 'v:old' }),
    ).rejects.toBeInstanceOf(Conflict);
    expect(stack.getState()).toMatchObject({ undoDepth: 0, busy: false });
  });

  it('drops an undo that the app-api refuses, and goes on with the edits before it', async () => {
    const store = new FakeStore();
    const stack = new CommandStack(store.apply);
    await stack.run('Rename', set(store, 'a', 'one'));
    await stack.run('Change Documentation', set(store, 'b', 'two'));
    // Someone else changes b.
    store.write('b', 'theirs');
    const failure = await stack.undo().catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(HistoryStepFailed);
    expect(failure).toMatchObject({ step: 'undo', label: 'Change Documentation' });
    expect((failure as HistoryStepFailed).cause).toBeInstanceOf(Conflict);
    expect((failure as HistoryStepFailed).kept).toBe(false);
    expect(stack.getState()).toMatchObject({ undo: 'Rename', undoDepth: 1, redoDepth: 0 });
    await stack.undo();
    expect(store.snapshot()).toEqual({ b: 'theirs' });
  });

  it('keeps an undo or redo whose refusal passes at its place, and sends it again (#487)', async () => {
    const store = new FakeStore();
    class Busy extends Error {}
    let busy = 0;
    const stack = new CommandStack(
      (operation: SetOperation) => {
        if (busy > 0) {
          busy -= 1;
          store.calls += 1;
          return Promise.reject(new Busy('busy'));
        }
        return store.apply(operation);
      },
      (error) => (error instanceof Busy ? 'keep' : 'drop'),
    );
    await stack.run('Rename', set(store, 'a', 'one'));
    await stack.run('Change Documentation', set(store, 'b', 'two'));
    busy = 1;
    const failure = await stack.undo().catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(HistoryStepFailed);
    expect(failure).toMatchObject({ step: 'undo', label: 'Change Documentation', kept: true });
    expect(stack.getState()).toMatchObject({
      undo: 'Change Documentation',
      undoDepth: 2,
      redoDepth: 0,
      busy: false,
    });
    await stack.undo();
    expect(store.snapshot()).toEqual({ a: 'one' });
    expect(stack.getState()).toMatchObject({ undo: 'Rename', redo: 'Change Documentation' });
    busy = 1;
    await expect(stack.redo()).rejects.toMatchObject({ step: 'redo', kept: true });
    expect(stack.getState()).toMatchObject({ redo: 'Change Documentation', redoDepth: 1 });
    await stack.redo();
    expect(store.snapshot()).toEqual({ a: 'one', b: 'two' });
    // A change by someone else meanwhile meets the retry as a refusal that does not pass.
    busy = 1;
    await expect(stack.undo()).rejects.toMatchObject({ kept: true });
    store.write('b', 'theirs');
    await expect(stack.undo()).rejects.toMatchObject({ kept: false });
    expect(stack.getState()).toMatchObject({ undo: 'Rename', undoDepth: 1 });
  });

  it('keeps an undo whose refusal passes once for one more try only, so the history below stays reachable (#487)', async () => {
    const store = new FakeStore();
    class Slow extends Error {}
    let slow = 0;
    const stack = new CommandStack(
      (operation: SetOperation) => {
        if (slow > 0) {
          slow -= 1;
          store.calls += 1;
          return Promise.reject(new Slow('slow'));
        }
        return store.apply(operation);
      },
      (error) => (error instanceof Slow ? 'once' : 'drop'),
    );
    await stack.run('Rename', set(store, 'a', 'one'));
    await stack.run('Change Documentation', set(store, 'b', 'two'));
    // Kept once, then undone; the redo that follows has its own try.
    slow = 1;
    await expect(stack.undo()).rejects.toMatchObject({ kept: true });
    await stack.undo();
    expect(store.snapshot()).toEqual({ a: 'one' });
    slow = 1;
    await expect(stack.redo()).rejects.toMatchObject({ step: 'redo', kept: true });
    await stack.redo();
    expect(store.snapshot()).toEqual({ a: 'one', b: 'two' });
    // A timeout that meets every try: kept once, then off the history, and Rename is reached.
    slow = 2;
    await expect(stack.undo()).rejects.toMatchObject({ kept: true });
    expect(stack.getState()).toMatchObject({ undo: 'Change Documentation', undoDepth: 2 });
    const failure = await stack.undo().catch((error: unknown) => error);
    expect(failure).toMatchObject({ step: 'undo', label: 'Change Documentation', kept: false });
    expect((failure as HistoryStepFailed).cause).toBeInstanceOf(Slow);
    expect(stack.getState()).toMatchObject({ undo: 'Rename', undoDepth: 1, redoDepth: 0 });
    await stack.undo();
    expect(store.snapshot()).toEqual({ b: 'two' });
  });

  it('drops a command only at two `once` refusals in a row, as a `keep` refusal between them starts over (#487)', async () => {
    const store = new FakeStore();
    class Slow extends Error {}
    class Busy extends Error {}
    const refusals: Error[] = [];
    const stack = new CommandStack(
      (operation: SetOperation) => {
        const refusal = refusals.shift();
        if (refusal !== undefined) {
          return Promise.reject(refusal);
        }
        return store.apply(operation);
      },
      (error) => (error instanceof Slow ? 'once' : error instanceof Busy ? 'keep' : 'drop'),
    );
    await stack.run('Rename', set(store, 'a', 'one'));
    refusals.push(new Slow('slow'), new Busy('busy'), new Slow('slow'));
    await expect(stack.undo()).rejects.toMatchObject({ kept: true });
    await expect(stack.undo()).rejects.toMatchObject({ kept: true });
    await expect(stack.undo()).rejects.toMatchObject({ kept: true });
    await stack.undo();
    expect(store.snapshot()).toEqual({});
  });

  it('runs edits one after another, so that an undo right after an edit undoes it', async () => {
    const store = new FakeStore();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const stack = new CommandStack(async (operation: SetOperation) => {
      await gate;
      return store.apply(operation);
    });
    const states: StackState[] = [];
    stack.subscribe(() => states.push(stack.getState()));
    const edit = stack.run('Rename', set(store, 'a', 'one'));
    const undo = stack.undo();
    expect(stack.getState().busy).toBe(true);
    release();
    await edit;
    await undo;
    expect(store.snapshot()).toEqual({});
    expect(stack.getState()).toMatchObject({ busy: false, redo: 'Rename' });
    expect(states.at(-1)?.busy).toBe(false);
  });

  it('counts what was asked of it at once, whatever becomes of it (#305)', async () => {
    const store = new FakeStore();
    const stack = new CommandStack<SetOperation, SetResult>(store.apply);
    expect(stack.asked()).toBe(0);
    const made = stack.run('Set', set(store, 'a', '1'));
    const refused = stack.run('Set', { key: 'a', value: '2', expected: 'outdated' });
    const undone = stack.undo();
    const nothing = stack.redo();
    expect(stack.asked()).toBe(4);
    await expect(refused).rejects.toBeInstanceOf(Conflict);
    await Promise.all([made, undone, nothing]);
    expect(stack.asked()).toBe(4);
  });

  it('answers nothing to an undo or redo without history', async () => {
    const store = new FakeStore();
    const stack = new CommandStack(store.apply);
    expect(await stack.undo()).toBeUndefined();
    expect(await stack.redo()).toBeUndefined();
    expect(store.calls).toBe(0);
  });

  it('keeps random sequences of edits, undos, and redos consistent with what was applied', async () => {
    type Step =
      | { readonly kind: 'edit'; readonly key: string; readonly value: string }
      | { readonly kind: 'undo' }
      | { readonly kind: 'redo' }
      | { readonly kind: 'theirs'; readonly key: string; readonly value: string };
    const key = fc.constantFrom('a', 'b', 'c');
    const value = fc.constantFrom('', 'x', 'y', 'z');
    const step: fc.Arbitrary<Step> = fc.oneof(
      fc.record({ kind: fc.constant('edit' as const), key, value }),
      fc.constant({ kind: 'undo' as const }),
      fc.constant({ kind: 'redo' as const }),
      fc.record({ kind: fc.constant('theirs' as const), key, value }),
    );
    await fc.assert(
      fc.asyncProperty(fc.array(step, { maxLength: 40 }), async (steps) => {
        const store = new FakeStore();
        const stack = new CommandStack(store.apply);
        // The model of the history: per kept command, the key it set and the value before and
        // after it, so that the state the stack can restore is known.
        const done: { key: string; before: string; after: string }[] = [];
        const undone: { key: string; before: string; after: string }[] = [];
        const touchedByOthers = new Set<string>();
        for (const each of steps) {
          if (each.kind === 'theirs') {
            store.write(each.key, each.value);
            touchedByOthers.add(each.key);
          } else if (each.kind === 'edit') {
            const before = store.values.get(each.key) ?? '';
            await stack.run('Edit', set(store, each.key, each.value));
            if (before !== each.value) {
              done.push({ key: each.key, before, after: each.value });
              undone.length = 0;
            }
          } else {
            const [from, to] = each.kind === 'undo' ? [done, undone] : [undone, done];
            const entry = from.pop();
            const outcome = await (each.kind === 'undo' ? stack.undo() : stack.redo()).then(
              (result) => ({ ok: true as const, result }),
              (error: unknown) => ({ ok: false as const, error }),
            );
            if (entry === undefined) {
              expect(outcome).toEqual({ ok: true, result: undefined });
            } else if (outcome.ok) {
              to.push(entry);
              const expected = each.kind === 'undo' ? entry.before : entry.after;
              expect(store.values.get(entry.key) ?? '').toBe(expected);
            } else {
              // Only a change by someone else makes the app-api refuse; the command is gone.
              expect(outcome.error).toBeInstanceOf(HistoryStepFailed);
              expect(touchedByOthers.has(entry.key)).toBe(true);
              const expected = each.kind === 'undo' ? entry.after : entry.before;
              expect(store.values.get(entry.key) ?? '').not.toBe(expected);
            }
          }
          expect(stack.getState()).toMatchObject({
            undoDepth: done.length,
            redoDepth: undone.length,
            busy: false,
          });
        }
        // Without changes by others, undoing everything restores the start.
        if (touchedByOthers.size === 0) {
          while (stack.getState().undoDepth > 0) {
            await stack.undo();
          }
          expect(store.snapshot()).toEqual({});
        }
      }),
      { numRuns: 300 },
    );
  });
});

describe('what an undo or redo applies to (#566)', () => {
  /** What tells each edit apart, by its operation: a key of its own, which the stack hands back. */
  const keyOf = keysOf();
  /** An executor that holds every operation until `go`, and answers it as `answer` says. */
  const held = (answer: (operation: string) => boolean | Error = () => true) => {
    const waiting: (() => void)[] = [];
    const stack = new CommandStack<string, { changed: boolean; inverse: string }>(
      async (operation) => {
        await new Promise<void>((resolve) => waiting.push(resolve));
        const answered = answer(operation);
        if (answered instanceof Error) {
          throw answered;
        }
        return { changed: answered, inverse: `not ${operation}` };
      },
    );
    const go = async () => {
      while (waiting.length > 0 || stack.getState().busy) {
        waiting.shift()?.();
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    };
    const run = (operation: string, group?: string) =>
      stack.run(`Edit ${operation}`, operation, undefined, group, keyOf(operation));
    return { stack, go, run };
  };

  it('is known when it is asked for, from what the history holds and what waits before it', async () => {
    const { stack, go, run } = held();
    expect(stack.next('undo')).toBeUndefined();
    void run('a');
    void run('b');
    // Neither is answered: what an undo of B sends is not known yet.
    expect(stack.next('undo')).toEqual({ edit: keyOf('b') });
    void stack.undo();
    expect(stack.next('undo')).toEqual({ edit: keyOf('a') });
    expect(stack.next('redo')).toEqual({ edit: keyOf('b') });
    await go();
    expect(stack.next('undo')).toMatchObject({ edit: keyOf('a'), reverse: 'not a' });
    expect(stack.next('redo')).toMatchObject({ edit: keyOf('b'), reverse: 'not not b' });
    void stack.redo();
    expect(stack.next('undo')).toEqual({ edit: keyOf('b') });
    expect(stack.next('redo')).toBeUndefined();
    void stack.undo();
    void run('c');
    // A new edit empties what there is to redo.
    expect(stack.next('redo')).toBeUndefined();
    expect(stack.next('undo')).toEqual({ edit: keyOf('c') });
    await go();
    expect(stack.next('undo')).toMatchObject({ edit: keyOf('c') });
  });

  it('is known while an undo or a redo is under way, and leaves out what was dropped', async () => {
    const { stack, go, run } = held();
    void run('a');
    void run('b');
    await go();
    void stack.undo();
    await Promise.resolve();
    await Promise.resolve();
    expect(stack.next('undo')).toMatchObject({ edit: keyOf('a') });
    expect(stack.next('redo')).toEqual({ edit: keyOf('b') });
    const dropped = run('c', 'view:1').catch((error: unknown) => error);
    expect(stack.next('undo')).toEqual({ edit: keyOf('c') });
    stack.drop('view:1');
    expect(stack.next('undo')).toMatchObject({ edit: keyOf('a') });
    expect(stack.next('redo')).toEqual({ edit: keyOf('b') });
    await go();
    expect(await dropped).toBeInstanceOf(DroppedEdit);
  });

  it('is told in its turn, before it is sent, when an edit before it was not made', async () => {
    const { stack, go, run } = held((operation) =>
      operation === 'b' ? new Error('refused') : operation !== 'c',
    );
    void run('a');
    void run('b').catch(() => undefined);
    const told: unknown[] = [];
    expect(stack.next('undo')).toEqual({ edit: keyOf('b') });
    const undone = stack.undo((entry) => {
      told.push(entry);
      return Promise.resolve();
    });
    await go();
    await undone;
    expect(told).toMatchObject([{ edit: keyOf('a'), reverse: 'not a' }]);
    // An edit that changes nothing is not kept either.
    void stack.redo();
    void run('c');
    expect(stack.next('undo')).toEqual({ edit: keyOf('c') });
    await go();
    expect(stack.next('undo')).toMatchObject({ edit: keyOf('a') });
    // With nothing to undo, nothing is told.
    void stack.undo();
    const nothing = stack.undo((entry) => {
      told.push(entry);
      return Promise.resolve();
    });
    await go();
    expect(await nothing).toBeUndefined();
    expect(told).toHaveLength(1);
  });

  it('is told apart by its key alone: of two edits with the same operation each has its own', async () => {
    const { stack, go } = held();
    // One is made for an edit without a key, another one for each.
    void stack.run('Edit', 'a');
    const first = stack.next('undo')?.edit;
    void stack.run('Edit', 'a');
    const second = stack.next('undo')?.edit;
    expect(first).toBeDefined();
    expect(second).not.toBe(first);
    await go();
    void stack.undo();
    expect(stack.next('undo')?.edit).toBe(first);
    expect(stack.next('redo')?.edit).toBe(second);
    await go();
    expect(stack.next('undo')?.edit).toBe(first);
    expect(stack.next('redo')?.edit).toBe(second);
  });

  it('the history holds no operation that was sent, such as the bytes of an image', async () => {
    const bytes = 'the bytes of an image';
    const stack = new CommandStack<string, { changed: boolean; inverse: string }>(() =>
      Promise.resolve({ changed: true, inverse: 'its path' }),
    );
    const kept: unknown[] = [];
    const turn = (entry: unknown) => {
      kept.push(entry);
      return Promise.resolve();
    };
    await stack.run('Add Image', bytes);
    kept.push(stack.next('undo'));
    await stack.undo(turn);
    kept.push(stack.next('redo'));
    await stack.redo(turn);
    expect(kept).toHaveLength(4);
    for (const entry of kept) {
      expect(JSON.stringify(entry)).not.toContain(bytes);
    }
  });

  it('is the same when it is asked for and in its turn, in every sequence of steps that are made', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.constantFrom('run', 'undo', 'redo', 'wait'), { maxLength: 25 }),
        async (sequence) => {
          const { stack, go, run } = held();
          const expected: unknown[] = [];
          const told: unknown[] = [];
          const turn = (entry: { readonly edit: object }) => {
            told.push(entry.edit);
            return Promise.resolve();
          };
          for (const [index, step] of sequence.entries()) {
            if (step === 'run') {
              void run(`e${String(index)}`);
            } else if (step === 'wait') {
              await go();
            } else {
              const next = stack.next(step);
              if (next !== undefined) {
                expected.push(next.edit);
              }
              void (step === 'undo' ? stack.undo(turn) : stack.redo(turn));
            }
          }
          await go();
          expect(told).toEqual(expected);
        },
      ),
      { numRuns: 60 },
    );
  });
});

describe('dropping the edits of a group that wait', () => {
  it('drops the waiting edits of the group, not the one under way nor those of another group', async () => {
    const store = new FakeStore();
    let release: () => void = () => undefined;
    const slow = new Promise<void>((resolve) => {
      release = resolve;
    });
    const stack = new CommandStack<SetOperation, SetResult>(async (operation) => {
      await slow;
      return store.apply(operation);
    });
    const first = stack.run('first', { key: 'a', value: '1', expected: 'v:' }, undefined, 'view');
    // The first edit is under way once its turn came.
    await Promise.resolve();
    const second = stack.run(
      'second',
      { key: 'a', value: '2', expected: 'v:1' },
      undefined,
      'view',
    );
    const other = stack.run('other', { key: 'b', value: '1', expected: 'v:' }, undefined, 'tree');
    const secondOutcome = second.then(
      () => 'done',
      (error: unknown) => error,
    );
    expect(stack.drop('view')).toBe(1);
    expect(stack.drop('view')).toBe(0);
    release();
    await expect(first).resolves.toMatchObject({ changed: true });
    await expect(secondOutcome).resolves.toBeInstanceOf(DroppedEdit);
    await expect(other).resolves.toMatchObject({ changed: true });
    expect(store.calls).toBe(2);
    expect(stack.getState()).toMatchObject({ undoDepth: 2, busy: false });
  });

  it('a dropped edit does not reach the app-api and leaves no history', async () => {
    const store = new FakeStore();
    const stack = new CommandStack<SetOperation, SetResult>(store.apply);
    const edit = stack.run('edit', { key: 'a', value: '1', expected: 'v:' }, undefined, 'view');
    const outcome = edit.then(
      () => 'done',
      (error: unknown) => error,
    );
    expect(stack.drop('view')).toBe(1);
    await expect(outcome).resolves.toBeInstanceOf(DroppedEdit);
    expect(store.calls).toBe(0);
    expect(stack.getState()).toMatchObject({ undoDepth: 0, busy: false });
  });
});

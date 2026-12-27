// The hooks of the command stack and what it hands to its executor (issue #325): the screen
// selects and opens what an undo or redo brings back through the hooks, and the executor drops
// the waiting edits of a group and reads again by the step and the group it is given. Neither had
// a test in this package. The executor here records its arguments and answers an inverse that
// names the operation it reverses.

import { describe, expect, it } from 'vitest';

import { CommandStack, HistoryStepFailed, type Step } from '../src/command-stack.ts';

interface Result {
  readonly changed: boolean;
  readonly inverse: string;
  /** The operation that this answer is to. */
  readonly of: string;
}

/** An executor that records its calls; the inverse of `x` is `undo(x)`. */
function recording() {
  const calls: (readonly [operation: string, step: Step, group: string | undefined])[] = [];
  const execute = (operation: string, step: Step, group: string | undefined): Promise<Result> => {
    calls.push([operation, step, group]);
    return Promise.resolve({ changed: true, inverse: `undo(${operation})`, of: operation });
  };
  return { calls, execute };
}

describe('what the command stack hands to its executor', () => {
  it('hands a new edit over as a run, with its operation and its group', async () => {
    const { calls, execute } = recording();
    const stack = new CommandStack<string, Result>(execute);
    await stack.run('Move', 'move', undefined, 'view-1');
    await stack.run('Rename', 'rename');
    expect(calls).toEqual([
      ['move', 'run', 'view-1'],
      ['rename', 'run', undefined],
    ]);
  });

  it('hands an undo and a redo over as such, without a group, each with the inverse answered last', async () => {
    const { calls, execute } = recording();
    const stack = new CommandStack<string, Result>(execute);
    await stack.run('Move', 'move', undefined, 'view-1');
    await stack.undo();
    await stack.redo();
    await stack.undo();
    expect(calls).toEqual([
      ['move', 'run', 'view-1'],
      ['undo(move)', 'undo', undefined],
      ['undo(undo(move))', 'redo', undefined],
      ['undo(undo(undo(move)))', 'undo', undefined],
    ]);
  });

  it('answers the result of the executor to the edit, the undo, and the redo', async () => {
    const { execute } = recording();
    const stack = new CommandStack<string, Result>(execute);
    expect(await stack.run('Move', 'move')).toEqual({
      changed: true,
      inverse: 'undo(move)',
      of: 'move',
    });
    expect(await stack.undo()).toEqual({
      changed: true,
      inverse: 'undo(undo(move))',
      of: 'undo(move)',
    });
    expect(await stack.redo()).toEqual({
      changed: true,
      inverse: 'undo(undo(undo(move)))',
      of: 'undo(undo(move))',
    });
  });
});

describe('the key of an edit (#566)', () => {
  it('goes with the edit and every step of it, and one is made for an edit without', async () => {
    const keys: object[] = [];
    const stack = new CommandStack<string, Result>((operation, _step, _group, edit) => {
      keys.push(edit);
      return Promise.resolve({ changed: true, inverse: `undo(${operation})`, of: operation });
    });
    const own = {};
    await stack.run('Move', 'move', undefined, 'view-1', own);
    await stack.undo();
    await stack.redo();
    await stack.run('Rename', 'rename');
    await stack.undo();
    expect(keys.map((key) => key === own)).toEqual([true, true, true, false, false]);
    expect(keys[4]).toBe(keys[3]);
  });
});

describe('the hooks of a command', () => {
  /** Hooks that record which was called, with the operation that the result answers. */
  function hooks(log: string[], name = '') {
    return {
      undone: (result: Result) => log.push(`${name}undone ${result.of}`),
      redone: (result: Result) => log.push(`${name}redone ${result.of}`),
    };
  }

  it('calls no hook for the edit itself', async () => {
    const log: string[] = [];
    const stack = new CommandStack<string, Result>(recording().execute);
    await stack.run('Create', 'create', hooks(log));
    expect(log).toEqual([]);
  });

  it('calls the hook of the undo after an undo and that of the redo after a redo, with the result of that step', async () => {
    const log: string[] = [];
    const stack = new CommandStack<string, Result>(recording().execute);
    await stack.run('Create', 'create', hooks(log));
    await stack.undo();
    expect(log).toEqual(['undone undo(create)']);
    await stack.redo();
    expect(log).toEqual(['undone undo(create)', 'redone undo(undo(create))']);
  });

  it('keeps the hooks of a command through every undo and redo', async () => {
    const log: string[] = [];
    const stack = new CommandStack<string, Result>(recording().execute);
    await stack.run('Create', 'create', hooks(log));
    await stack.undo();
    await stack.redo();
    await stack.undo();
    await stack.redo();
    expect(log).toEqual([
      'undone undo(create)',
      'redone undo(undo(create))',
      'undone undo(undo(undo(create)))',
      'redone undo(undo(undo(undo(create))))',
    ]);
  });

  it('calls the hooks of the command that the step applies to, not those of another', async () => {
    const log: string[] = [];
    const stack = new CommandStack<string, Result>(recording().execute);
    await stack.run('Create', 'first', hooks(log, 'first '));
    await stack.run('Rename', 'second');
    await stack.run('Create', 'third', hooks(log, 'third '));
    await stack.undo();
    await stack.undo();
    await stack.undo();
    await stack.redo();
    expect(log).toEqual([
      'third undone undo(third)',
      'first undone undo(first)',
      'first redone undo(undo(first))',
    ]);
  });

  it('calls only the hook that a command has', async () => {
    const log: string[] = [];
    const stack = new CommandStack<string, Result>(recording().execute);
    await stack.run('Create', 'create', { redone: (result) => log.push(`redone ${result.of}`) });
    await expect(stack.undo()).resolves.toMatchObject({ of: 'undo(create)' });
    expect(log).toEqual([]);
    await stack.redo();
    expect(log).toEqual(['redone undo(undo(create))']);
  });

  it('keeps the step when its hook fails: what the screen does afterwards does not take it back', async () => {
    const stack = new CommandStack<string, Result>(recording().execute);
    await stack.run('Create', 'create', {
      undone: () => {
        throw new Error('the screen failed');
      },
      redone: () => {
        throw new Error('the screen failed');
      },
    });
    await expect(stack.undo()).resolves.toMatchObject({ of: 'undo(create)' });
    expect(stack.getState()).toMatchObject({ undoDepth: 0, redo: 'Create', redoDepth: 1 });
    await expect(stack.redo()).resolves.toMatchObject({ of: 'undo(undo(create))' });
    expect(stack.getState()).toMatchObject({ undo: 'Create', undoDepth: 1, redoDepth: 0 });
  });

  it('calls no hook for a step that the executor refuses', async () => {
    const log: string[] = [];
    let refuse = false;
    const { execute } = recording();
    const stack = new CommandStack<string, Result>((operation, step, group) =>
      refuse ? Promise.reject(new Error('refused')) : execute(operation, step, group),
    );
    await stack.run('Create', 'create', hooks(log));
    refuse = true;
    await expect(stack.undo()).rejects.toBeInstanceOf(HistoryStepFailed);
    expect(log).toEqual([]);
    expect(stack.getState()).toMatchObject({ undoDepth: 0, redoDepth: 0 });
  });
});

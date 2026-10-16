// The command stack of a model in the browser (development agreements §7, ADR-0014): every edit is
// one operation of the app-api, and its undo is the inverse that the app-api answered, sent as a
// new operation, not a rollback. Rebuilt after the behaviour of Archi's command stack, one per
// model (EditorModelManager.createNewCommandStack, GEF's CommandStack, which is EPL and whose code
// is not used):
// - an edit that changes nothing is not kept (`canExecute` is false for an unchanged value);
// - a new edit empties the redo history;
// - Undo and Redo name the command they apply ("Undo Rename"), and there is no limit (Archi never
//   sets one).
// Unlike Archi's, this stack meets other users: an undo or redo that the app-api refuses, such as
// for an object that someone else changed since, leaves the history, because the state it would
// restore no longer fits. The edits of one stack run one after another, in the order they come,
// so that an undo right after an edit applies to that edit.

/** What the app-api answers to an operation, as far as the stack needs it. */
export interface Applied<Operation> {
  /** Whether the operation changed anything; an edit that did not is not kept. */
  readonly changed: boolean;
  /** The operation that undoes it, expecting the versions it produced. */
  readonly inverse: Operation;
}

/** What sends an operation: a new edit, or the undo or redo of one in the history. */
export type Step = 'run' | 'undo' | 'redo';

/** Sends an operation to the app-api. */
export type Executor<Operation, Result extends Applied<Operation>> = (
  operation: Operation,
  step: Step,
) => Promise<Result>;

/**
 * What the screen does after a command is undone or redone, as Archi's commands select and open
 * what they bring back (NewElementCommand.redo selects the element; NewDiagramCommand.undo closes
 * the editor of the view).
 */
export interface CommandHooks<Result> {
  readonly undone?: (result: Result) => void;
  readonly redone?: (result: Result) => void;
}

/** A command in the history: its label, the operation that reverses it, and its hooks. */
interface Entry<Operation, Result> {
  readonly label: string;
  readonly reverse: Operation;
  readonly hooks: CommandHooks<Result> | undefined;
}

/** What the controls of the stack show. */
export interface StackState {
  /** The label of the command that Undo applies to, if any. */
  readonly undo: string | undefined;
  /** The label of the command that Redo applies to, if any. */
  readonly redo: string | undefined;
  readonly undoDepth: number;
  readonly redoDepth: number;
  /** Whether an edit, undo, or redo is under way or waiting. */
  readonly busy: boolean;
}

/** An undo or redo that the app-api refused: the command left the history. */
export class HistoryStepFailed extends Error {
  override readonly name = 'HistoryStepFailed';
  readonly step: 'undo' | 'redo';
  readonly label: string;
  override readonly cause: unknown;

  constructor(step: 'undo' | 'redo', label: string, cause: unknown) {
    super(`${step === 'undo' ? 'Undo' : 'Redo'} ${label} failed`);
    this.step = step;
    this.label = label;
    this.cause = cause;
  }
}

const EMPTY: StackState = {
  undo: undefined,
  redo: undefined,
  undoDepth: 0,
  redoDepth: 0,
  busy: false,
};

export class CommandStack<Operation, Result extends Applied<Operation> = Applied<Operation>> {
  private readonly execute: Executor<Operation, Result>;
  private readonly undos: Entry<Operation, Result>[] = [];
  private readonly redos: Entry<Operation, Result>[] = [];
  private readonly listeners = new Set<() => void>();
  private pending = 0;
  private tail: Promise<unknown> = Promise.resolve();
  private state: StackState = EMPTY;

  constructor(execute: Executor<Operation, Result>) {
    this.execute = execute;
  }

  /** The state for the controls; a new object only when something changed. */
  readonly getState = (): StackState => this.state;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /**
   * Applies an edit and keeps it under its label. Rejects with the app-api's error when the edit
   * is refused; nothing is kept then.
   */
  run(label: string, operation: Operation, hooks?: CommandHooks<Result>): Promise<Result> {
    return this.queue(async () => {
      const result = await this.execute(operation, 'run');
      if (result.changed) {
        this.undos.push({ label, reverse: result.inverse, hooks });
        this.redos.length = 0;
      }
      return result;
    });
  }

  /**
   * Undoes the last edit. Resolves to nothing when there is none; rejects with
   * `HistoryStepFailed` when the app-api refuses the inverse, after which the edit has left the
   * history.
   */
  undo(): Promise<Result | undefined> {
    return this.queue(() => this.step(this.undos, this.redos, 'undo'));
  }

  /** Redoes the last undone edit, as `undo` undoes. */
  redo(): Promise<Result | undefined> {
    return this.queue(() => this.step(this.redos, this.undos, 'redo'));
  }

  /** Forgets the history, as Archi does when a model closes. */
  clear(): void {
    this.undos.length = 0;
    this.redos.length = 0;
    this.publish();
  }

  private async step(
    from: Entry<Operation, Result>[],
    to: Entry<Operation, Result>[],
    step: 'undo' | 'redo',
  ): Promise<Result | undefined> {
    const entry = from.pop();
    if (entry === undefined) {
      return undefined;
    }
    let result: Result;
    try {
      result = await this.execute(entry.reverse, step);
    } catch (error: unknown) {
      throw new HistoryStepFailed(step, entry.label, error);
    }
    to.push({ label: entry.label, reverse: result.inverse, hooks: entry.hooks });
    const hook = step === 'undo' ? entry.hooks?.undone : entry.hooks?.redone;
    try {
      hook?.(result);
    } catch {
      // What the screen does afterwards does not take back the step.
    }
    return result;
  }

  /** Waits until the edits handed over so far are done, whatever their outcome. */
  settled(): Promise<void> {
    return this.tail.then(() => undefined);
  }

  /** Runs a task after the ones before it, and publishes the state around it. */
  private queue<T>(task: () => Promise<T>): Promise<T> {
    this.pending += 1;
    this.publish();
    const run = this.tail.then(task);
    this.tail = run.catch(() => undefined);
    return run.finally(() => {
      this.pending -= 1;
      this.publish();
    });
  }

  private publish(): void {
    const next: StackState = {
      undo: this.undos.at(-1)?.label,
      redo: this.redos.at(-1)?.label,
      undoDepth: this.undos.length,
      redoDepth: this.redos.length,
      busy: this.pending > 0,
    };
    const current = this.state;
    if (
      next.undo === current.undo &&
      next.redo === current.redo &&
      next.undoDepth === current.undoDepth &&
      next.redoDepth === current.redoDepth &&
      next.busy === current.busy
    ) {
      return;
    }
    this.state = next;
    for (const listener of this.listeners) {
      listener();
    }
  }
}

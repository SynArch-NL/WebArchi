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
// restore no longer fits. A refusal that passes, such as a busy reading process (`keeps`, #487),
// keeps the command at its place, to be tried again: the steps run one after another, so nothing
// came above it meanwhile, and a change by someone else meanwhile meets the retry as a refusal
// that does not pass. A refusal that passes once, such as a timeout, which may meet the same
// request every time, keeps it for one more try only, so that it never locks the history below. The
// edits of one stack run one after another, in the order they come, so that an undo right after an
// edit applies to that edit. What an undo or redo will apply to is known when it is asked for, as far
// as what waits before it is made (`next`), so that a view can show at once what it leaves; in its
// turn it tells what it does apply to (#566). An edit may name a group, such as the
// view it was made in: when an edit of a group is refused, the edits of that group that still wait
// were made on a state that never existed, and the owner drops them (`drop`); each of them then
// rejects with `DroppedEdit` instead of reaching the app-api (performance plan, phase B).

/** What the app-api answers to an operation, as far as the stack needs it. */
export interface Applied<Operation> {
  /** Whether the operation changed anything; an edit that did not is not kept. */
  readonly changed: boolean;
  /** The operation that undoes it, expecting the versions it produced. */
  readonly inverse: Operation;
}

/** What sends an operation: a new edit, or the undo or redo of one in the history. */
export type Step = 'run' | 'undo' | 'redo';

/**
 * Tells an edit apart from every other one, by its identity alone (#566): the same object at each
 * step of its command. Who hands the edit over may make it, to keep beside it what the steps need.
 * The history keeps this and not the operation, which holds the bytes of an image or a whole file.
 */
export type EditKey = object;

/**
 * Sends an operation to the app-api. A new edit comes as it was `Asked` for, such as what makes the
 * operation when its turn comes (`EditInTurn`, #570). `group` is the group of a new edit, so that the
 * executor can drop the edits of the group that wait when this one fails, before the next one starts.
 * `edit` is the edit that the operation is, or is a step of.
 */
export type Executor<Operation, Result extends Applied<Operation>, Asked = Operation> = (
  operation: Operation | Asked,
  step: Step,
  group: string | undefined,
  edit: EditKey,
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

/**
 * What an undo or redo applies to (#566): the edit, and what the step sends; nothing for that while it
 * is not known, as the edit or the step of it before this one is under way.
 */
export interface HistoryEntry<Operation> {
  readonly edit: EditKey;
  readonly reverse?: Operation;
}

/** What an undo or redo waits for in its turn, before it is sent: it tells what it applies to. */
export type StepTurn<Operation> = (entry: HistoryEntry<Operation>) => Promise<void>;

/**
 * A command in the history: its label, the edit that it is, the operation that reverses it, and its
 * hooks; `retried` when its last step was refused with a refusal that passes once (#487).
 */
interface Entry<Operation, Result> extends HistoryEntry<Operation> {
  readonly label: string;
  readonly reverse: Operation;
  readonly hooks: CommandHooks<Result> | undefined;
  readonly retried?: boolean;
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

/**
 * What an undo or redo that failed with this error does with its command (#487): `keep` keeps it in
 * the history, to be tried again, as a refusal by a busy process does; `once` keeps it only when
 * its last try did not meet a `once` refusal too, as a timeout, which may meet the same request
 * every time, does; `drop` takes it off the history.
 */
export type KeepsStep = (error: unknown) => 'keep' | 'once' | 'drop';

/**
 * An undo or redo that the app-api refused: the command left the history, or, when `kept`, stays
 * where it was, to be tried again.
 */
export class HistoryStepFailed extends Error {
  override readonly name = 'HistoryStepFailed';
  readonly step: 'undo' | 'redo';
  readonly label: string;
  override readonly cause: unknown;
  /** Whether the command stays in the history, because the refusal passes (#487). */
  readonly kept: boolean;

  constructor(step: 'undo' | 'redo', label: string, cause: unknown, kept = false) {
    super(`${step === 'undo' ? 'Undo' : 'Redo'} ${label} failed`);
    this.step = step;
    this.label = label;
    this.cause = cause;
    this.kept = kept;
  }
}

/** An edit that was dropped while it waited, because an edit of its group before it was refused. */
export class DroppedEdit extends Error {
  override readonly name = 'DroppedEdit';
  readonly label: string;

  constructor(label: string) {
    super(`${label} was dropped: an edit before it was not made`);
    this.label = label;
  }
}

/** What a task of the stack does to the history: a new edit, or a step of one that is in it. */
type Does = { readonly step: 'run'; readonly edit: EditKey } | { readonly step: 'undo' | 'redo' };

/** An edit that waits its turn, with the group it belongs to. */
interface Waiting {
  readonly label: string;
  readonly group: string | undefined;
  readonly does: Does;
  dropped: boolean;
}

const EMPTY: StackState = {
  undo: undefined,
  redo: undefined,
  undoDepth: 0,
  redoDepth: 0,
  busy: false,
};

export class CommandStack<
  Operation,
  Result extends Applied<Operation> = Applied<Operation>,
  Asked = Operation,
> {
  private readonly execute: Executor<Operation, Result, Asked>;
  private readonly keeps: KeepsStep;
  private readonly undos: Entry<Operation, Result>[] = [];
  private readonly redos: Entry<Operation, Result>[] = [];
  private readonly listeners = new Set<() => void>();
  private readonly waiting: Waiting[] = [];
  /** What is under way, with its edit, which the history lacks until it is answered. */
  private underWay: { readonly step: Step; readonly edit: EditKey } | undefined;
  private pending = 0;
  private handed = 0;
  private tail: Promise<unknown> = Promise.resolve();
  private state: StackState = EMPTY;

  /** `keeps` says which failures of an undo or redo pass; without it, none does. */
  constructor(execute: Executor<Operation, Result, Asked>, keeps: KeepsStep = () => 'drop') {
    this.execute = execute;
    this.keeps = keeps;
  }

  /** The state for the controls; a new object only when something changed. */
  readonly getState = (): StackState => this.state;

  /**
   * How many edits, undos, and redos were handed over so far, whatever became of them: as long as it
   * stays the same, nothing was asked of the stack since.
   */
  readonly asked = (): number => this.handed;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /**
   * Applies an edit and keeps it under its label. Rejects with the app-api's error when the edit
   * is refused, or with `DroppedEdit` when `drop` took it out while it waited; nothing is kept
   * then. `group` names what the edit belongs to, for `drop`, and `edit` is what the steps of it tell
   * it by.
   */
  run(
    label: string,
    operation: Asked,
    hooks?: CommandHooks<Result>,
    group?: string,
    edit: EditKey = {},
  ): Promise<Result> {
    return this.queue(
      async () => {
        this.underWay = { step: 'run', edit };
        let result: Result;
        try {
          result = await this.execute(operation, 'run', group, edit);
        } finally {
          this.underWay = undefined;
        }
        if (result.changed) {
          this.undos.push({ label, edit, reverse: result.inverse, hooks });
          this.redos.length = 0;
        }
        return result;
      },
      { label, group, does: { step: 'run', edit } },
    );
  }

  /**
   * What an undo or redo asked for now will apply to, when everything before it is made as it was asked
   * for (#566): the edits and steps that wait are done in their order on what the history holds. One of
   * them that is refused, dropped, or changes nothing makes it another; `undo` and `redo` tell in their
   * turn what they apply to.
   */
  next(step: 'undo' | 'redo'): HistoryEntry<Operation> | undefined {
    const undos: HistoryEntry<Operation>[] = [...this.undos];
    const redos: HistoryEntry<Operation>[] = [...this.redos];
    /** A step gives its command another inverse, which its answer tells. */
    const goesTo = (to: HistoryEntry<Operation>[], entry: HistoryEntry<Operation> | undefined) => {
      if (entry !== undefined) {
        to.push({ edit: entry.edit });
      }
    };
    const ran = (edit: EditKey) => {
      undos.push({ edit });
      redos.length = 0;
    };
    // The command of a step that is under way has left the list that it was in already.
    if (this.underWay?.step === 'run') {
      ran(this.underWay.edit);
    } else if (this.underWay !== undefined) {
      goesTo(this.underWay.step === 'undo' ? redos : undos, this.underWay);
    }
    for (const { does, dropped } of this.waiting) {
      if (dropped) {
        continue;
      }
      if (does.step === 'run') {
        ran(does.edit);
      } else if (does.step === 'undo') {
        goesTo(redos, undos.pop());
      } else {
        goesTo(undos, redos.pop());
      }
    }
    return (step === 'undo' ? undos : redos).at(-1);
  }

  /**
   * Drops the edits of a group that still wait their turn: each rejects with `DroppedEdit` when
   * its turn comes, without reaching the app-api. The edit under way is not affected. Answers how
   * many were dropped.
   */
  drop(group: string): number {
    let dropped = 0;
    for (const entry of this.waiting) {
      if (entry.group === group && !entry.dropped) {
        entry.dropped = true;
        dropped += 1;
      }
    }
    return dropped;
  }

  /**
   * Undoes the last edit. Resolves to nothing when there is none; rejects with
   * `HistoryStepFailed` when the app-api refuses the inverse, after which the edit has left the
   * history, unless the refusal passes (`keeps`): then it stays where it was. `turn` is told in its
   * turn what it applies to, and it is sent once that is done; not when there is nothing to undo.
   */
  undo(turn?: StepTurn<Operation>): Promise<Result | undefined> {
    return this.queue(() => this.step(this.undos, this.redos, 'undo', turn), {
      label: 'undo',
      group: undefined,
      does: { step: 'undo' },
    });
  }

  /** Redoes the last undone edit, as `undo` undoes. */
  redo(turn?: StepTurn<Operation>): Promise<Result | undefined> {
    return this.queue(() => this.step(this.redos, this.undos, 'redo', turn), {
      label: 'redo',
      group: undefined,
      does: { step: 'redo' },
    });
  }

  private async step(
    from: Entry<Operation, Result>[],
    to: Entry<Operation, Result>[],
    step: 'undo' | 'redo',
    turn: StepTurn<Operation> | undefined,
  ): Promise<Result | undefined> {
    const entry = from.pop();
    if (entry === undefined) {
      return undefined;
    }
    this.underWay = { step, edit: entry.edit };
    let result: Result;
    try {
      await turn?.(entry);
      result = await this.execute(entry.reverse, step, undefined, entry.edit);
    } catch (error: unknown) {
      this.underWay = undefined;
      const keeps = this.keeps(error);
      const kept = keeps === 'keep' || (keeps === 'once' && entry.retried !== true);
      if (kept) {
        // Only two `once` refusals in a row drop it: a `keep` refusal between them starts over.
        from.push({ ...entry, retried: keeps === 'once' });
      }
      throw new HistoryStepFailed(step, entry.label, error, kept);
    }
    this.underWay = undefined;
    to.push({
      label: entry.label,
      edit: entry.edit,
      reverse: result.inverse,
      hooks: entry.hooks,
    });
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
  private queue<T>(
    task: () => Promise<T>,
    { label, group, does }: Omit<Waiting, 'dropped'>,
  ): Promise<T> {
    const entry: Waiting = { label, group, does, dropped: false };
    this.waiting.push(entry);
    this.pending += 1;
    this.handed += 1;
    this.publish();
    const run = this.tail.then(() => {
      const index = this.waiting.indexOf(entry);
      if (index >= 0) {
        this.waiting.splice(index, 1);
      }
      if (entry.dropped) {
        throw new DroppedEdit(label);
      }
      return task();
    });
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

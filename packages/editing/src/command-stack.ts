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
// request every time, keeps it for one more try only, so that it never locks the history below.
//
// Unlike Archi's, this stack also waits, so it holds one line (#567): every edit, undo, and redo has its
// place in it from when it is asked for. They are done one after another in that order, and nothing
// overtakes. An edit that is not known yet when it is asked for, as it reads or asks first, takes its
// place with `ask`: what comes after it waits until it is handed over (`run`) and answered, or gives its
// place up. Whoever holds a place waits only for what is before it, so two never wait for each other.
// Only a group that waits for an answer that may take long steps aside, with its own later edits (`aside`).
// An undo or redo is bound, when it is asked for, to the edit that is last then in the history and the
// line together (`next`), so that a view can show at once what it leaves (#566). When that edit was not
// made, changed nothing, or lost its answer, the step does nothing: it is never of another edit than the
// user meant.
//
// An edit may name a group, such as the view it was made in: when an edit of a group is refused, the
// edits of that group that still wait were made on a state that never existed, and the owner drops them
// (`drop`); each of them then rejects with `DroppedEdit` instead of reaching the app-api (performance
// plan, phase B).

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

/**
 * What an undo or redo is told in its turn, right before it is sent: what it applies to, or nothing when
 * there is nothing to do, as its edit was not made or changed nothing, or the one before it was refused.
 * It answers nothing to wait for: a step waits for the places before its own, and for nothing else.
 */
export type StepTurn<Operation> = (entry: HistoryEntry<Operation> | undefined) => void;

/** What an undo or redo is told once all that was asked for before it is handed over: the same. */
export type StepDue<Operation> = StepTurn<Operation>;

/**
 * Called each time that what was asked for takes its place in the line: when it is asked for, and when it
 * comes back after it stepped aside (`CommandStack.aside`). What it answers is called when it leaves the
 * line, as it steps aside or is over. So what is aside counts for nothing that goes by this.
 */
export type Placed = () => () => void;

/** What was asked for: an edit, or a step of one; a step has none when there was nothing to undo or redo. */
export interface AskedFor {
  readonly step: Step;
  readonly edit: EditKey | undefined;
}

/** The place of an edit in the line, from when the user asked for it (`CommandStack.ask`). */
export interface Place {
  /** The edit, by which it is handed over (`CommandStack.run`). */
  readonly edit: EditKey;
  /**
   * Waits until all that was asked for before it, or what matches, is answered, gave its place up, or
   * stepped aside, whatever the outcome. Whoever holds a place waits by this, and not by `settled`.
   */
  readonly before: (matching?: (each: AskedFor) => boolean) => Promise<void>;
  /** Gives the place up, as the edit comes to nothing; it does nothing once the edit is handed over. */
  readonly end: () => void;
  /** Whether it stepped aside, so that nothing else waits for it (`CommandStack.aside`). */
  readonly aside: () => boolean;
}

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
  /** Whether an edit, undo, or redo is under way: not while the first one asked for is not handed over. */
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

/** What was asked for, in its place in a line until it is over. */
interface InLine extends AskedFor {
  /** The group that it belongs to. */
  readonly group: string | undefined;
  /** What was in the line when it came there, each with when that is over there. */
  before: readonly { readonly each: AskedFor; readonly over: Promise<void> }[];
  /** Once it is answered, gave its place up, or left this line for another. */
  over: Promise<void>;
  /** Lets what waits for it here go on. */
  pass: () => void;
  handedOver: boolean;
  /** Its turn came. */
  started: boolean;
  dropped: boolean;
  /** Tells a step what it is of, until all before it is handed over. */
  due?: (() => void) | undefined;
  readonly placed: Placed | undefined;
  /** What `placed` answered, while it is in the line. */
  left?: (() => void) | undefined;
}

const EMPTY: StackState = {
  undo: undefined,
  redo: undefined,
  undoDepth: 0,
  redoDepth: 0,
  busy: false,
};

const newInLine = (
  step: Step,
  edit: EditKey | undefined,
  group?: string,
  placed?: Placed,
): InLine => ({
  step,
  edit,
  group,
  placed,
  before: [],
  over: Promise.resolve(),
  pass: () => undefined,
  handedOver: false,
  started: false,
  dropped: false,
});

/** Puts it at the end of a line, behind all that is there; what waited for it where it was goes on. */
function join(line: InLine[], inLine: InLine): void {
  const { pass } = inLine;
  inLine.before = line.map((each) => ({ each, over: each.over }));
  inLine.over = new Promise((resolve) => {
    inLine.pass = resolve;
  });
  line.push(inLine);
  pass();
}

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
  /** What was asked for and is not over, in the order in which it was asked for. */
  private line: InLine[] = [];
  /** The lines of the groups that stepped aside (`aside`). */
  private readonly asides = new Map<string | undefined, InLine[]>();
  /** What is under way, with its edit, which the history lacks until it is answered. */
  private underWay: { readonly step: Step; readonly edit: EditKey } | undefined;
  private count = 0;
  private state: StackState = EMPTY;

  /** `keeps` says which failures of an undo or redo pass; without it, none does. */
  constructor(execute: Executor<Operation, Result, Asked>, keeps: KeepsStep = () => 'drop') {
    this.execute = execute;
    this.keeps = keeps;
  }

  /** The state for the controls; a new object only when something changed. */
  readonly getState = (): StackState => this.state;

  /**
   * How many edits, undos, and redos were asked for so far, whatever became of them: as long as it
   * stays the same, nothing was asked of the stack since.
   */
  readonly asked = (): number => this.count;

  /** Whether one of them is under way, or was handed over and waits, without what stepped aside. */
  readonly works = (): boolean => this.line.some(({ handedOver }) => handedOver);

  /** Whether an undo or redo waits until what was asked for before it is handed over (`StepDue`). */
  readonly stepWaits = (): boolean => this.line.some(({ due }) => due !== undefined);

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /**
   * An edit is asked for that is not known yet: it has its place in the line from now on, and what is
   * asked for after it waits for it. Whoever takes a place ends it, whatever comes of the edit. `group` is
   * what the edit belongs to, for `drop` and `aside`.
   */
  ask(edit: EditKey = {}, group?: string, placed?: Placed): Place {
    const inLine = this.enter('run', edit, group, placed);
    return {
      edit,
      before: (matching) => this.waitFor(inLine, matching),
      end: () => {
        if (!inLine.handedOver) {
          this.leave(inLine);
        }
      },
      aside: () => this.asides.get(group)?.includes(inLine) === true,
    };
  }

  /**
   * Applies an edit and keeps it under its label. Rejects with the app-api's error when the edit
   * is refused, or with `DroppedEdit` when `drop` took it out while it waited; nothing is kept
   * then. `edit` is what the steps of it tell it by. An edit that holds a place (`ask`) has its turn
   * there, and any other is asked for now, as one of `group`. `refused` hears of the failure while the edit
   * still has its place: whatever comes after it finds the refusal handled, and waits for nothing else.
   */
  run(
    label: string,
    operation: Asked,
    hooks?: CommandHooks<Result>,
    group?: string,
    edit: EditKey = {},
    refused?: (error: unknown) => void,
  ): Promise<Result> {
    const place = this.all().find((each) => each.edit === edit && !each.handedOver);
    const task = async () => {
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
    };
    return this.hand(place ?? this.enter('run', edit, group), label, task, refused);
  }

  /**
   * What an undo or redo asked for now applies to (#566): the edits and steps in the line are done in
   * their order on what the history holds. When the edit turns out not to be made, or to change nothing,
   * the step does nothing (#567). With `until`, it is of what was asked for before that.
   */
  next(step: 'undo' | 'redo', until?: AskedFor): HistoryEntry<Operation> | undefined {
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
    for (const each of this.line) {
      if (each === until) {
        break;
      }
      const { step: does, edit, dropped, started } = each;
      if (dropped || started || edit === undefined) {
        continue;
      }
      if (does === 'run') {
        ran(edit);
        continue;
      }
      const [from, to] = does === 'undo' ? [undos, redos] : [redos, undos];
      // The edit that it is bound to may have turned out not to be made since.
      if (from.at(-1)?.edit === edit) {
        goesTo(to, from.pop());
      }
    }
    return (step === 'undo' ? undos : redos).at(-1);
  }

  /**
   * Drops the edits of a group that were handed over and still wait their turn: each rejects with
   * `DroppedEdit` when its turn comes, without reaching the app-api. The edit under way is not
   * affected. Answers how many were dropped.
   */
  drop(group: string): number {
    let dropped = 0;
    for (const entry of this.all()) {
      if (entry.group === group && entry.handedOver && !entry.started && !entry.dropped) {
        entry.dropped = true;
        dropped += 1;
      }
    }
    return dropped;
  }

  /**
   * Undoes the edit asked for last that is not undone yet (`next`). Resolves to nothing when there is
   * none, or when its turn finds that edit not made or without a change; rejects with
   * `HistoryStepFailed` when the app-api refuses the inverse, after which the edit has left the
   * history, unless the refusal passes (`keeps`): then it stays where it was, and an undo of an older
   * edit asked for meanwhile does nothing. `turn` is told in its turn what it applies to, right before
   * it is sent; `due` hears of it before that, once all before it is handed over.
   */
  undo(
    turn?: StepTurn<Operation>,
    due?: StepDue<Operation>,
    placed?: Placed,
  ): Promise<Result | undefined> {
    return this.askStep('undo', turn, due, placed);
  }

  /** Redoes the last undone edit, as `undo` undoes. */
  redo(
    turn?: StepTurn<Operation>,
    due?: StepDue<Operation>,
    placed?: Placed,
  ): Promise<Result | undefined> {
    return this.askStep('redo', turn, due, placed);
  }

  /** Binds a step to the edit that it is of now, and hands it over. */
  private askStep(
    step: 'undo' | 'redo',
    turn: StepTurn<Operation> | undefined,
    due: StepDue<Operation> | undefined,
    placed: Placed | undefined,
  ): Promise<Result | undefined> {
    const edit = this.next(step)?.edit;
    const inLine = this.enter(step, edit, undefined, placed);
    inLine.due = () => {
      const entry = this.next(step, inLine);
      due?.(entry?.edit === edit ? entry : undefined);
    };
    return this.hand(inLine, step, () => this.step(step, edit, turn));
  }

  private async step(
    step: 'undo' | 'redo',
    edit: EditKey | undefined,
    turn: StepTurn<Operation> | undefined,
  ): Promise<Result | undefined> {
    const [from, to] = step === 'undo' ? [this.undos, this.redos] : [this.redos, this.undos];
    const entry = from.at(-1);
    if (entry === undefined || entry.edit !== edit) {
      turn?.(undefined);
      return undefined;
    }
    from.pop();
    this.underWay = { step, edit: entry.edit };
    let result: Result;
    try {
      turn?.(entry);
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

  /**
   * Waits until what was handed over so far, or what matches, is done, whatever the outcome, for what does
   * not wait by a place (`Place.before`), such as a dry run. What waits behind an edit that is not handed
   * over yet does not count, as that edit may be the one that this is for.
   */
  async settled(matching: (each: AskedFor) => boolean = () => true): Promise<void> {
    const first = this.line.findIndex(({ handedOver }) => !handedOver);
    const handedOver = this.line.slice(0, first < 0 ? undefined : first);
    await Promise.all(handedOver.filter(matching).map(({ over }) => over));
  }

  /** Waits until all that was asked for so far is answered, gave its place up, or stepped aside. */
  async allSettled(): Promise<void> {
    await Promise.all(this.line.map(({ over }) => over));
  }

  /**
   * Lets a group step aside, as edits of it (`asks`) wait for an answer that may take long: the first of
   * these, the group's later edits, and the undos and redos of all of them. To everything else they are
   * then as if they were not asked for yet: nothing waits for them, and what the group asks for meanwhile
   * waits behind them. What this answers asks for them again, in their order, at the end of the line.
   */
  aside(group: string, asks: readonly EditKey[]): () => void {
    const first = this.line.findIndex(
      ({ edit, handedOver }) => !handedOver && edit !== undefined && asks.includes(edit),
    );
    const later = first < 0 ? [] : this.line.slice(first);
    const edits = new Set(later.filter((each) => each.group === group).map(({ edit }) => edit));
    const gone = later.filter(({ edit }) => edits.has(edit));
    this.line = this.line.filter((each) => !gone.includes(each));
    const answer = newInLine('run', undefined);
    const aside: InLine[] = [];
    [answer, ...gone].forEach((each) => {
      join(aside, each);
      this.left(each);
    });
    this.asides.set(group, aside);
    this.changed();
    return () => {
      this.asides.delete(group);
      aside.slice(1).forEach((each) => {
        this.place(each);
      });
      answer.pass();
      this.changed();
    };
  }

  private all(): InLine[] {
    return [this.line, ...this.asides.values()].flat();
  }

  /** Gives what is asked for now its place, at the end of the line, or behind what its group has aside. */
  private enter(step: Step, edit: EditKey | undefined, group?: string, placed?: Placed): InLine {
    const inLine = newInLine(step, edit, group, placed);
    const aside = this.asides.get(group);
    if (aside === undefined) {
      this.place(inLine);
    } else {
      join(aside, inLine);
    }
    this.count += 1;
    return inLine;
  }

  /** Puts it at the end of the line, and says so (`Placed`). */
  private place(inLine: InLine): void {
    join(this.line, inLine);
    inLine.left = inLine.placed?.();
  }

  /** It left the line, if it was there. */
  private left(inLine: InLine): void {
    inLine.left?.();
    inLine.left = undefined;
  }

  /** It is over, or gives its place up. */
  private leave(inLine: InLine): void {
    for (const line of [this.line, ...this.asides.values()]) {
      const index = line.indexOf(inLine);
      if (index >= 0) {
        line.splice(index, 1);
      }
    }
    this.left(inLine);
    inLine.pass();
    this.changed();
  }

  /** Waits for what is before it, or what matches of it, also when these change lines together. */
  private async waitFor(
    inLine: InLine,
    matching: (each: AskedFor) => boolean = () => true,
  ): Promise<void> {
    let before: InLine['before'];
    do {
      ({ before } = inLine);
      for (const { each, over } of before) {
        if (matching(each)) {
          await over;
        }
      }
    } while (before !== inLine.before);
  }

  /**
   * Hands over what has its place: its task runs in its turn, and the state is published around it. A failure
   * is told before it leaves its place, so that what waits for the place finds that handled.
   */
  private async hand<T>(
    inLine: InLine,
    label: string,
    task: () => Promise<T>,
    refused?: (error: unknown) => void,
  ): Promise<T> {
    inLine.handedOver = true;
    try {
      this.changed();
      await this.waitFor(inLine);
      inLine.started = true;
      if (inLine.dropped) {
        throw new DroppedEdit(label);
      }
      return await task();
    } catch (error: unknown) {
      refused?.(error);
      throw error;
    } finally {
      this.leave(inLine);
    }
  }

  /** The line changed: the steps hear of it before which all is handed over now, and so do the controls. */
  private changed(): void {
    for (const each of [...this.line]) {
      if (!each.handedOver) {
        break;
      }
      const { due } = each;
      each.due = undefined;
      due?.();
    }
    this.publish();
  }

  private publish(): void {
    const next: StackState = {
      undo: this.undos.at(-1)?.label,
      redo: this.redos.at(-1)?.label,
      undoDepth: this.undos.length,
      redoDepth: this.redos.length,
      busy: this.line[0]?.handedOver === true,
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

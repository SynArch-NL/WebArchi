// The layout of a generated view (iteration 14): ELK's layered algorithm (elkjs, EPL-2.0 or
// GPL-3.0-or-later, used unmodified as a library; docs/technology-choices.md) places the objects along the
// relationships between them, left to right, with room between them, and the places are snapped
// to the grid of the view so that no two objects overlap. Archi's GenerateViewCommand places the
// selected elements in a column and the related ones in columns of nine, where a grouping overlaps
// its neighbours (the refinement of iteration 14 chose to improve on it).
//
// ELK lays out in a process of its own, one layout at a time, within a budget of time and of
// memory (issue #294).

import { fork, type ChildProcess } from 'node:child_process';
import type { Socket } from 'node:net';
import { fileURLToPath } from 'node:url';

import type { ElkNode } from 'elkjs/lib/elk-api.js';

export interface LayoutNode {
  readonly id: string;
  readonly width: number;
  readonly height: number;
}

export interface LayoutEdge {
  readonly id: string;
  readonly source: string;
  readonly target: string;
}

export interface Place {
  readonly x: number;
  readonly y: number;
}

/** The grid of a view, Archi's default (12), on which the places are snapped. */
export const LAYOUT_GRID = 12;
/** The room between two objects of a layer, and between two layers; whole grid steps. */
const NODE_SPACING = 3 * LAYOUT_GRID;
const LAYER_SPACING = 6 * LAYOUT_GRID;
/** The margin of the view: Archi's generated view starts at 20, 20. */
const MARGIN = 2 * LAYOUT_GRID;

/**
 * The time that the layout of one generated view may take, from the moment the layout process
 * begins it (issue #294). ELK's cost follows the shape of the graph more than its size, so no
 * number of objects bounds it: measured, a thousand objects around one take 0.5 s, a thousand
 * with a thousand relationships at random 0.5 s and with two thousand 4.7 s, and two hundred in
 * a chain with two hundred relationships that reach far along it 5.5 s (ADR-0014). A layout
 * beyond the budget is stopped and refused ({@link LayoutTimeout}).
 */
export const LAYOUT_BUDGET_MS = 5_000;

/**
 * The time that a layout may wait for its turn, from the moment it is asked for until the layout
 * process begins it: the layouts before it, and the start of a process. Twice the budget, so
 * that a layout behind one that runs out its budget is still made. A layout that waits longer is
 * refused as busy ({@link LayoutBusy}): it never ran, so its size is not what refused it.
 */
export const LAYOUT_WAIT_MS = 10_000;

/**
 * The memory that one layout may take, in MiB: the limit on the heap of the layout process
 * (`--max-old-space-size`). A layout takes memory as it takes time, by its shape (ADR-0014 has
 * the measurements). A layout beyond the limit ends its process and is refused
 * ({@link LayoutOutOfMemory}).
 */
export const LAYOUT_MEMORY_MB = 512;

/**
 * The time that a layout process may take to start, until it says that it has loaded ELK (0.2 s,
 * measured). As long as the budget, so that a layout whose process fails to start once is still
 * made within its wait, by the process that replaces it. A process that is not ready by then is
 * stopped, and replaced when a layout waits for it.
 */
export const LAYOUT_START_MS = 5_000;

/** The limits of one layout; the constants above unless a test sets others. */
export interface LayoutLimits {
  readonly budgetMs: number;
  readonly waitMs: number;
  readonly memoryMb: number;
  readonly startMs: number;
}

/** What a layout process is started with: the limit on its heap, and the bound on its start. */
type ProcessLimits = Pick<LayoutLimits, 'memoryMb' | 'startMs'>;

/** The layout of a view did not finish within its budget; the view is not generated. */
export class LayoutTimeout extends Error {
  override readonly name = 'LayoutTimeout';
  readonly budgetMs: number;

  constructor(budgetMs: number) {
    super(`The layout of the view did not finish within ${String(budgetMs)} ms`);
    this.budgetMs = budgetMs;
  }
}

/** The layout of a view took more memory than it may; the view is not generated. */
export class LayoutOutOfMemory extends Error {
  override readonly name = 'LayoutOutOfMemory';
  readonly memoryMb: number;

  constructor(memoryMb: number) {
    super(`The layout of the view took more than ${String(memoryMb)} MiB`);
    this.memoryMb = memoryMb;
  }
}

/**
 * The layout of a view ran out of the stack of the layout process: ELK follows the edges of the
 * graph by recursion, so a graph in which very many objects follow one another, each related to
 * the next, is deeper than the stack (on the default stack a chain of some thousands of objects:
 * about 6,300 are laid out where it was last measured; the number follows the engine's version
 * and is none of this code's). The view is not generated.
 */
export class LayoutTooDeep extends Error {
  override readonly name = 'LayoutTooDeep';

  constructor() {
    super('The layout of the view ran out of the stack of the layout process');
  }
}

/** The layout of a view was not begun in time, behind other layouts; the view is not generated. */
export class LayoutBusy extends Error {
  override readonly name = 'LayoutBusy';
  readonly waitMs: number;

  constructor(waitMs: number) {
    super(`The layout of the view was not begun within ${String(waitMs)} ms`);
    this.waitMs = waitMs;
  }
}

interface Job {
  readonly graph: ElkNode;
  readonly limits: LayoutLimits;
  readonly resolve: (laid: ElkNode) => void;
  readonly reject: (error: Error) => void;
  /** First the wait for the layout to begin, then its budget. */
  timer?: NodeJS.Timeout;
}

/**
 * ELK in a process of its own (layout-worker.ts), started at its first use, so that a start of
 * the app-api does not wait for it, and kept for the next layout. A layout blocks its thread for
 * as long as it takes, which on the thread of the requests stopped every request and event
 * stream. In its own process it can be stopped, and its memory has a limit: a thread of this
 * process that runs out of a limit of its own can end the whole process with it (measured,
 * ADR-0014), a process of its own only itself.
 *
 * One layout runs at a time, so that layouts take one processor at most; the others wait their
 * turn, in the order they were asked for. The layout whose turn it is begins once the process
 * has loaded ELK and says so, and its budget counts from there: neither the wait nor the start
 * of a process takes from it. A process that is stopped, with the layout that ran out its budget,
 * its memory, or its stack, is replaced at once, so that the next layout finds one that is
 * starting or ready. A process that does not say that it is ready within the bound on its start
 * is stopped too, and replaced when a layout waits for it.
 *
 * There is no share per caller: a caller who keeps asking for layouts that run out their budget
 * delays everyone else's by those layouts, and beyond the wait they are refused as busy.
 */
let worker: ChildProcess | undefined;
/** The memory limit that `worker` was started with. */
let workerMemoryMb = 0;
/** Whether `worker` has loaded ELK and takes a graph. */
let ready = false;
/** The layout whose turn it is, and whether the layout process has begun it. */
let turn: Job | undefined;
let begun = false;
const waiting: Job[] = [];
/** Whether the layout process is stopped when this one ends, which is arranged once. */
let stoppedAtExit = false;

type Answer =
  | { readonly ready: true }
  | { readonly laid: ElkNode }
  | { readonly tooDeep: true }
  | { readonly error: string };

/**
 * The layout process of this moment, if there is one: for a test, which looks at the end of a
 * process that was stopped, or stops one from outside.
 */
export function layoutProcess(): ChildProcess | undefined {
  return worker;
}

/** A layout process counts for whether this process may end only while it has a layout to do. */
function hold(held: ChildProcess, on: boolean): void {
  // The pipe of its error output is a socket, which the type of a child process does not say.
  const errors = held.stderr as Socket | null;
  if (on) {
    held.ref();
    held.channel?.ref();
    errors?.ref();
  } else {
    held.unref();
    held.channel?.unref();
    errors?.unref();
  }
}

/**
 * Whether a layout process ended for its memory: the engine says so when it aborts at the limit
 * of its heap ("JavaScript heap out of memory"), and a system that is out of memory kills
 * (SIGKILL, which is not this module's own: a process that it stops is no longer `worker`).
 */
const endedForMemory = (signal: NodeJS.Signals | null, errors: string) =>
  signal === 'SIGKILL' || /out of memory/i.test(errors);

/** The process with ELK, which says when it is ready and answers each graph with its layout. */
function startWorker(limits: ProcessLimits): ChildProcess {
  const { memoryMb } = limits;
  // The memory limit is the only option of the engine: none of this process's own is passed on.
  // What the process writes as errors is kept, its end only: the engine's report of a heap that
  // is full, which is no error of the app-api, or the reason of another failure.
  const started = fork(fileURLToPath(new URL('./layout-worker.ts', import.meta.url)), [], {
    execArgv: [`--max-old-space-size=${String(memoryMb)}`],
    stdio: ['ignore', 'inherit', 'pipe', 'ipc'],
  });
  let errors = '';
  started.stderr?.setEncoding('utf8').on('data', (text: string) => {
    errors = (errors + text).slice(-4000);
  });
  ready = false;
  workerMemoryMb = memoryMb;
  hold(started, false);
  // The bound on its start. Nothing else ends a process that hangs before it is ready: the wait
  // of a layout refuses that layout, and the budget begins only once the process is ready.
  const starting = setTimeout(() => {
    if (worker !== started || ready) {
      return;
    }
    worker = undefined;
    started.kill('SIGKILL');
    if (turn !== undefined) {
      // For the layout whose turn it is, which goes on waiting; without one, the next layout
      // starts a process, so that processes that do not start are not started in a circle.
      worker = startWorker(limits);
      hold(worker, true);
    }
  }, limits.startMs);
  // The bound alone does not keep this process from ending.
  starting.unref();
  if (!stoppedAtExit) {
    stoppedAtExit = true;
    // A layout that runs when this process ends would run on to its end otherwise.
    process.on('exit', () => {
      worker?.kill('SIGKILL');
    });
  }
  const ended = (error: Error, outOfMemory: boolean) => {
    if (worker !== started) {
      return;
    }
    worker = undefined;
    ready = false;
    // Only a layout that ran can have taken the memory.
    const tookMemory = outOfMemory && begun;
    if (tookMemory) {
      // The next layout finds a new process starting. A process that fails otherwise is started
      // again by the next layout only, not in a circle.
      worker = startWorker(limits);
    }
    finish((failed) => {
      failed.reject(tookMemory ? new LayoutOutOfMemory(memoryMb) : error);
    });
  };
  started.on('message', (answer: Answer) => {
    if (worker !== started) {
      return;
    }
    if ('ready' in answer) {
      clearTimeout(starting);
      ready = true;
      begin();
    } else if (begun) {
      if ('tooDeep' in answer) {
        // The engine was stopped by its stack wherever it was, so it is not given the next
        // graph: a new process, as after a layout that was stopped for its time.
        replaceWorker(limits);
      }
      finish((done) => {
        if ('laid' in answer) {
          done.resolve(answer.laid);
        } else if ('tooDeep' in answer) {
          done.reject(new LayoutTooDeep());
        } else {
          done.reject(new Error(answer.error));
        }
      });
    }
  });
  started.on('error', (error) => {
    clearTimeout(starting);
    ended(error, false);
  });
  // Its end, once its error output is read to the end.
  started.on('close', (code, signal) => {
    clearTimeout(starting);
    const outOfMemory = endedForMemory(signal, errors);
    if (!outOfMemory && errors !== '' && worker === started) {
      process.stderr.write(errors);
    }
    ended(
      new Error(`The layout process stopped (${signal ?? `exit code ${String(code)}`})`),
      outOfMemory,
    );
  });
  return started;
}

/** Stops the layout process and starts another, which the next layout finds starting or ready. */
function replaceWorker(limits: ProcessLimits): void {
  const stopped = worker;
  worker = startWorker(limits);
  stopped?.kill('SIGKILL');
}

/** Gives the turn to the layout that waited longest, if no layout has it. */
function next(): void {
  if (turn !== undefined) {
    return;
  }
  turn = waiting.shift();
  if (turn === undefined) {
    if (worker !== undefined) {
      hold(worker, false);
    }
    return;
  }
  if (worker !== undefined && workerMemoryMb !== turn.limits.memoryMb) {
    // Another limit than the process has, which only a test asks for: a process of its own.
    const other = worker;
    worker = undefined;
    other.kill('SIGKILL');
  }
  worker ??= startWorker(turn.limits);
  hold(worker, true);
  begin();
}

/** Begins the layout whose turn it is, once the process is ready: its budget counts from here. */
function begin(): void {
  const job = turn;
  if (job === undefined || begun || !ready || worker === undefined) {
    return;
  }
  begun = true;
  clearTimeout(job.timer);
  job.timer = setTimeout(() => {
    // A running layout cannot be interrupted: its process is stopped, and a new one started.
    replaceWorker(job.limits);
    finish((late) => {
      late.reject(new LayoutTimeout(job.limits.budgetMs));
    });
  }, job.limits.budgetMs);
  worker.send(job.graph);
}

/** Ends the layout whose turn it is, and gives the turn to the next one. */
function finish(settle: (job: Job) => void): void {
  const job = turn;
  turn = undefined;
  begun = false;
  if (job !== undefined) {
    clearTimeout(job.timer);
    settle(job);
  }
  next();
}

/** Lays a graph out in the layout process, in its turn and within the limits. */
function layoutInWorker(graph: ElkNode, limits: LayoutLimits): Promise<ElkNode> {
  return new Promise<ElkNode>((resolve, reject) => {
    const job: Job = { graph, limits, resolve, reject };
    job.timer = setTimeout(() => {
      // Not begun in time: it waits behind other layouts, or has the turn while the process
      // still starts. Once begun, this timer is the budget's.
      const index = waiting.indexOf(job);
      if (index >= 0) {
        waiting.splice(index, 1);
        reject(new LayoutBusy(limits.waitMs));
      } else if (turn === job) {
        finish((late) => {
          late.reject(new LayoutBusy(limits.waitMs));
        });
      }
    }, limits.waitMs);
    waiting.push(job);
    next();
  });
}

const snap = (value: number) => Math.round(value / LAYOUT_GRID) * LAYOUT_GRID;

/**
 * The places of the objects of a generated view, by ID: their top left, on the grid, with no two
 * objects overlapping. An edge between two objects that are both laid out guides the layers; any
 * other is left out. The same input gives the same places. A layout that does not finish within
 * its budget of time or memory is stopped ({@link LayoutTimeout}, {@link LayoutOutOfMemory}), one
 * that runs out of the stack is refused ({@link LayoutTooDeep}), and so is one that is not begun
 * in time behind other layouts ({@link LayoutBusy}).
 */
export async function layeredLayout(
  nodes: readonly LayoutNode[],
  edges: readonly LayoutEdge[],
  limits: Partial<LayoutLimits> = {},
): Promise<Map<string, Place>> {
  const ids = new Set(nodes.map((node) => node.id));
  const graph: ElkNode = {
    id: 'view',
    layoutOptions: {
      'elk.algorithm': 'layered',
      'elk.direction': 'RIGHT',
      'elk.spacing.nodeNode': String(NODE_SPACING),
      'elk.layered.spacing.nodeNodeBetweenLayers': String(LAYER_SPACING),
      'elk.spacing.componentComponent': String(LAYER_SPACING),
      'elk.padding': `[top=${String(MARGIN)},left=${String(MARGIN)},bottom=${String(MARGIN)},right=${String(MARGIN)}]`,
    },
    children: nodes.map((node) => ({ id: node.id, width: node.width, height: node.height })),
    edges: edges
      .filter((edge) => ids.has(edge.source) && ids.has(edge.target))
      .map((edge) => ({ id: edge.id, sources: [edge.source], targets: [edge.target] })),
  };
  const laid = await layoutInWorker(graph, {
    budgetMs: limits.budgetMs ?? LAYOUT_BUDGET_MS,
    waitMs: limits.waitMs ?? LAYOUT_WAIT_MS,
    memoryMb: limits.memoryMb ?? LAYOUT_MEMORY_MB,
    startMs: limits.startMs ?? LAYOUT_START_MS,
  });
  return new Map(
    (laid.children ?? []).map((child) => [
      child.id,
      { x: snap(child.x ?? 0), y: snap(child.y ?? 0) },
    ]),
  );
}

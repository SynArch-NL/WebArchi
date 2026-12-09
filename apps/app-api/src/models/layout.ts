// The layout of a generated view (iteration 14): ELK's layered algorithm (elkjs, EPL-2.0 or
// GPL-3.0-or-later, used unmodified as a library; docs/technology-choices.md) places the objects along the
// relationships between them, left to right, with room between them, and the places are snapped
// to the grid of the view so that no two objects overlap. Archi's GenerateViewCommand places the
// selected elements in a column and the related ones in columns of nine, where a grouping overlaps
// its neighbours (the refinement of iteration 14 chose to improve on it).
//
// ELK lays out in a process of its own, one layout at a time, within a budget of time and of
// memory (issue #294).

import type { ChildProcess } from 'node:child_process';

import type { ElkNode } from 'elkjs/lib/elk-api.js';

import { createWorkProcess, type WorkLimits } from '../work-process.ts';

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

/**
 * The most layouts that may wait for their turn beside the one that runs, as for the reading of an
 * uploaded file (issue #451); a layout asked for beyond them is refused at once as busy
 * ({@link LayoutBusy}). Each request that waits holds its graph and what it read of the model.
 * The contract bounds the selected elements, not those that the model relates to them: the view of
 * 9,000 objects with 16,000 connections of ADR-0014 is some 2.3 MB as JSON. A layout of a view of
 * some hundred objects takes milliseconds, so eight wait well within their wait; behind one that
 * runs out its budget, a burst of more than eight is refused at once rather than held open.
 */
export const LAYOUT_QUEUE_LENGTH = 8;

/** The limits of one layout; the constants above unless a test sets others. */
export type LayoutLimits = WorkLimits;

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

/**
 * The layout of a view was not begun, behind other layouts: it waited longer than it may
 * (`waitMs`), or as many layouts as may wait were waiting already when it was asked for
 * (`waiting`, issue #451). The view is not generated.
 */
export class LayoutBusy extends Error {
  override readonly name = 'LayoutBusy';
  readonly waitMs: number | undefined;
  readonly waiting: number | undefined;

  constructor(cause: { readonly waitMs: number } | { readonly waiting: number }) {
    super(
      'waitMs' in cause
        ? `The layout of the view was not begun within ${String(cause.waitMs)} ms`
        : `The layout of the view was not begun: ${String(cause.waiting)} other layouts wait`,
    );
    this.waitMs = 'waitMs' in cause ? cause.waitMs : undefined;
    this.waiting = 'waiting' in cause ? cause.waiting : undefined;
  }
}

/** The worker's answer to a graph (layout-worker.ts). */
type Answer = { readonly laid: ElkNode } | { readonly tooDeep: true } | { readonly error: string };

/**
 * ELK in a process of its own (layout-worker.ts, `work-process.ts`), started at its first use and
 * kept for the next layout, one layout at a time, with at most {@link LAYOUT_QUEUE_LENGTH} waiting
 * for their turn. A layout that runs out its budget or its memory
 * is stopped with its process; so is one that runs out of its stack, as the engine was stopped
 * wherever it was and is not given the next graph.
 */
const layouts = createWorkProcess<ElkNode, Answer, ElkNode>({
  name: 'layout',
  module: new URL('./layout-worker.ts', import.meta.url),
  serialization: 'json',
  outcome: (answer) => {
    if ('laid' in answer) {
      return { value: answer.laid };
    }
    if ('tooDeep' in answer) {
      return { error: new LayoutTooDeep(), replace: true };
    }
    return { error: new Error(answer.error) };
  },
  timeout: (limits) => new LayoutTimeout(limits.budgetMs),
  outOfMemory: (limits) => new LayoutOutOfMemory(limits.memoryMb),
  busy: (limits) => new LayoutBusy({ waitMs: limits.waitMs }),
  queue: { length: LAYOUT_QUEUE_LENGTH, full: (length) => new LayoutBusy({ waiting: length }) },
});

/**
 * The layout process of this moment, if there is one: for a test, which looks at the end of a
 * process that was stopped, or stops one from outside.
 */
export function layoutProcess(): ChildProcess | undefined {
  return layouts.process();
}

const snap = (value: number) => Math.round(value / LAYOUT_GRID) * LAYOUT_GRID;

/**
 * The places of the objects of a generated view, by ID: their top left, on the grid, with no two
 * objects overlapping. An edge between two objects that are both laid out guides the layers; any
 * other is left out. The same input gives the same places. A layout that does not finish within
 * its budget of time or memory is stopped ({@link LayoutTimeout}, {@link LayoutOutOfMemory}), one
 * that runs out of the stack is refused ({@link LayoutTooDeep}), and so is one that is not begun
 * in time behind other layouts, or that finds as many waiting as may ({@link LayoutBusy}).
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
  const laid = await layouts.run(graph, {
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

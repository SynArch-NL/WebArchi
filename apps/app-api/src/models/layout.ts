// The layout of a generated view (iteration 14): ELK's layered algorithm (elkjs, EPL-2.0 or
// GPL-3.0-or-later, used unmodified as a library; docs/technology-choices.md) places the objects along the
// relationships between them, left to right, with room between them, and the places are snapped
// to the grid of the view so that no two objects overlap. Archi's GenerateViewCommand places the
// selected elements in a column and the related ones in columns of nine, where a grouping overlaps
// its neighbours (the refinement of iteration 14 chose to improve on it).
//
// ELK lays out in a worker thread, within a budget of time (issue #294).

import { Worker } from 'node:worker_threads';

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
 * The time that the layout of one generated view may take, from the moment it is asked for, the
 * wait for a layout before it included (issue #294). ELK's cost follows the shape of the graph
 * more than its size, so no number of objects bounds it: measured, a thousand objects around one
 * take 0.5 s, a thousand with a thousand relationships at random 0.5 s and with two thousand
 * 4.7 s, and two hundred in a chain with two hundred relationships that reach far along it 5.5 s
 * (ADR-0014). A layout beyond the budget is stopped and refused.
 */
export const LAYOUT_BUDGET_MS = 5_000;

/** The layout of a view did not finish within its budget; the view is not generated. */
export class LayoutTimeout extends Error {
  override readonly name = 'LayoutTimeout';

  constructor(budgetMs: number) {
    super(`The layout of the view did not finish within ${String(budgetMs)} ms`);
  }
}

interface Job {
  readonly graph: ElkNode;
  readonly resolve: (laid: ElkNode) => void;
  readonly reject: (error: Error) => void;
}

/**
 * ELK in a worker thread (layout-worker.ts), started at its first use, so that a start of the
 * app-api does not wait for it, and kept for the next layout. A layout blocks its thread for as
 * long as it takes, which on the thread of the requests stopped every request and event stream;
 * in the worker it can also be stopped. One layout runs at a time, so that layouts take one
 * processor at most; the others wait their turn.
 */
let worker: Worker | undefined;
let running: Job | undefined;
const waiting: Job[] = [];

/** The worker with ELK, which answers each graph it is given with its layout. */
function startWorker(): Worker {
  const started = new Worker(new URL('./layout-worker.ts', import.meta.url));
  const ended = (error: Error) => {
    if (worker === started) {
      worker = undefined;
      finish((failed) => {
        failed.reject(error);
      });
    }
  };
  started.on('message', (answer: { readonly laid?: ElkNode; readonly error?: string }) => {
    if (worker === started) {
      finish((done) => {
        if (answer.laid === undefined) {
          done.reject(new Error(answer.error ?? 'ELK gave no layout'));
        } else {
          done.resolve(answer.laid);
        }
      });
    }
  });
  started.on('error', ended);
  started.on('exit', () => {
    ended(new Error('The layout worker stopped'));
  });
  return started;
}

function startNext(): void {
  if (running !== undefined) {
    return;
  }
  const job = waiting.shift();
  if (job === undefined) {
    // No layout to do: the worker waits for the next one, and does not keep the process from
    // ending.
    worker?.unref();
    return;
  }
  running = job;
  worker ??= startWorker();
  worker.ref();
  worker.postMessage(job.graph);
}

/** Ends the layout that runs, and starts the next one that waits. */
function finish(settle: (job: Job) => void): void {
  const job = running;
  running = undefined;
  if (job !== undefined) {
    settle(job);
  }
  startNext();
}

/** Lays a graph out in the worker, within the budget from now. */
function layoutInWorker(graph: ElkNode, budgetMs: number): Promise<ElkNode> {
  return new Promise<ElkNode>((resolve, reject) => {
    const timer = setTimeout(() => {
      const index = waiting.indexOf(job);
      if (index >= 0) {
        // It never started: the layouts before it took its time.
        waiting.splice(index, 1);
        reject(new LayoutTimeout(budgetMs));
      } else if (running === job) {
        // A running layout cannot be interrupted: its worker is stopped, and the next layout
        // starts a new one.
        const stopped = worker;
        worker = undefined;
        void stopped?.terminate();
        finish((late) => {
          late.reject(new LayoutTimeout(budgetMs));
        });
      }
    }, budgetMs);
    const job: Job = {
      graph,
      resolve: (laid) => {
        clearTimeout(timer);
        resolve(laid);
      },
      reject: (error) => {
        clearTimeout(timer);
        reject(error);
      },
    };
    waiting.push(job);
    startNext();
  });
}

const snap = (value: number) => Math.round(value / LAYOUT_GRID) * LAYOUT_GRID;

/**
 * The places of the objects of a generated view, by ID: their top left, on the grid, with no two
 * objects overlapping. An edge between two objects that are both laid out guides the layers; any
 * other is left out. The same input gives the same places. A layout that does not finish within
 * the budget, from now, is stopped: {@link LayoutTimeout}.
 */
export async function layeredLayout(
  nodes: readonly LayoutNode[],
  edges: readonly LayoutEdge[],
  budgetMs: number = LAYOUT_BUDGET_MS,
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
  const laid = await layoutInWorker(graph, budgetMs);
  return new Map(
    (laid.children ?? []).map((child) => [
      child.id,
      { x: snap(child.x ?? 0), y: snap(child.y ?? 0) },
    ]),
  );
}

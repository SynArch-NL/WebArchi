// The layout of a generated view (iteration 14): ELK's layered algorithm (elkjs, EPL-2.0 or
// GPL-3.0-or-later, used unmodified as a library; docs/technology-choices.md) places the objects along the
// relationships between them, left to right, with room between them, and the places are snapped
// to the grid of the view so that no two objects overlap. Archi's GenerateViewCommand places the
// selected elements in a column and the related ones in columns of nine, where a grouping overlaps
// its neighbours (the refinement of iteration 14 chose to improve on it).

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

interface Elk {
  layout(graph: ElkNode): Promise<ElkNode>;
}
let elk: Promise<Elk> | undefined;

/** ELK, loaded once at its first use, so that a start of the app-api does not wait for it. */
function elkOf(): Promise<Elk> {
  // A CommonJS module: Node's default export is its module.exports, which holds ELK as default.
  elk ??= import('elkjs/lib/elk.bundled.js').then(({ default: module }) => new module.default());
  return elk;
}

const snap = (value: number) => Math.round(value / LAYOUT_GRID) * LAYOUT_GRID;

/**
 * The places of the objects of a generated view, by ID: their top left, on the grid, with no two
 * objects overlapping. An edge between two objects that are both laid out guides the layers; any
 * other is left out. The same input gives the same places.
 */
export async function layeredLayout(
  nodes: readonly LayoutNode[],
  edges: readonly LayoutEdge[],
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
  const laid = await (await elkOf()).layout(graph);
  return new Map(
    (laid.children ?? []).map((child) => [
      child.id,
      { x: snap(child.x ?? 0), y: snap(child.y ?? 0) },
    ]),
  );
}

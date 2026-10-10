// The geometry of views, ported from Archi (MIT, archi-analysis.md §4.3):
//   com.archimatetool.editor/…/model/DiagramModelUtils.java   getAbsoluteBounds, getRelativeBounds,
//                                                              getAbsoluteBendpointPositions,
//                                                              createBendPointFromAbsolutePosition,
//                                                              outerBoundsContainsInnerBounds
//
// Archi computes with Java integers: a centre is `x + width / 2` with integer division, which
// truncates towards zero, and a bendpoint is the weighted sum in floating point, truncated towards
// zero with `(int)`. The same arithmetic here gives the same pixels, so that imported views look
// as they do in Archi.

/** Bounds of a diagram object: integers, relative to its parent unless said otherwise. */
export interface Bounds {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** A bendpoint as Archi stores it: offsets from the centres of the source and the target. */
export interface Bendpoint {
  readonly startX: number;
  readonly startY: number;
  readonly endX: number;
  readonly endY: number;
}

/** Java's `(int)` of a double: it truncates towards zero, and never gives -0. */
export function toInt(value: number): number {
  return Math.trunc(value) + 0;
}

/** Java's integer division by 2, which truncates towards zero. */
function half(value: number): number {
  return toInt(value / 2);
}

/** The centre of bounds as Archi computes it: `x + width / 2` in integers. */
export function centre(bounds: Bounds): Point {
  return { x: bounds.x + half(bounds.width), y: bounds.y + half(bounds.height) };
}

/**
 * The absolute bounds of a diagram object from its own bounds and those of its parents, the
 * nearest parent first (`getAbsoluteBounds`).
 */
export function absoluteBounds(bounds: Bounds, parents: readonly Bounds[]): Bounds {
  let { x, y } = bounds;
  for (const parent of parents) {
    x += parent.x;
    y += parent.y;
  }
  return { x, y, width: bounds.width, height: bounds.height };
}

/**
 * Absolute bounds made relative to a parent, given the bounds of that parent and of its own
 * parents, the parent first (`getRelativeBounds`).
 */
export function relativeBounds(absolute: Bounds, parentAndItsParents: readonly Bounds[]): Bounds {
  let { x, y } = absolute;
  for (const parent of parentAndItsParents) {
    x -= parent.x;
    y -= parent.y;
  }
  return { x, y, width: absolute.width, height: absolute.height };
}

/**
 * The absolute positions of the bendpoints of a connection between two objects with the given
 * absolute bounds (`getAbsoluteBendpointPositions`). Bendpoint i (from 1) of n has the weight
 * i / (n + 1) between the source centre plus its start offset and the target centre plus its end
 * offset.
 */
export function bendpointPositions(
  source: Bounds,
  target: Bounds,
  bendpoints: readonly Bendpoint[],
): Point[] {
  return bendpointsBetween(centre(source), centre(target), bendpoints);
}

/**
 * The absolute positions of bendpoints between two reference points: the centres of the source
 * and the target object, or, for an end on a connection, the middle of that connection (the
 * reference point of its anchor, which draw2d's relative bendpoints use).
 */
export function bendpointsBetween(
  from: Point,
  to: Point,
  bendpoints: readonly Bendpoint[],
): Point[] {
  const count = bendpoints.length + 1;
  return bendpoints.map((bendpoint, index) => {
    const weight = (index + 1) / count;
    // The order of the operations is Archi's, so that the floating point results are the same.
    const startX = (from.x + bendpoint.startX) * (1.0 - weight);
    const startY = (from.y + bendpoint.startY) * (1.0 - weight);
    const endX = (to.x + bendpoint.endX) * weight;
    const endY = (to.y + bendpoint.endY) * weight;
    return { x: toInt(startX + endX), y: toInt(startY + endY) };
  });
}

/**
 * The bendpoint at an absolute position of a connection between two objects with the given
 * absolute bounds (`createBendPointFromAbsolutePosition`).
 */
export function bendpointAt(source: Bounds, target: Bounds, position: Point): Bendpoint {
  const from = centre(source);
  const to = centre(target);
  return {
    startX: position.x - from.x,
    startY: position.y - from.y,
    endX: position.x - to.x,
    endY: position.y - to.y,
  };
}

/** Whether the outer bounds contain the inner bounds (`outerBoundsContainsInnerBounds`). */
export function containsBounds(outer: Bounds, inner: Bounds): boolean {
  return (
    outer.x <= inner.x &&
    inner.x + inner.width <= outer.x + outer.width &&
    outer.y <= inner.y &&
    inner.y + inner.height <= outer.y + outer.height
  );
}

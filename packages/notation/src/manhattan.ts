// Manhattan routing: a route of horizontal and vertical segments between two figures, for views
// whose router is Manhattan (`connectionRouterType` 2).
//
// Archi uses draw2d's ManhattanConnectionRouter (EPL-2.0). It is rebuilt here from its behaviour,
// without its code (archi-analysis §4.13), and checked against Archi's image of the Manhattan view
// of the kitchen sink:
//   - a route leaves its source on the side that its start point lies on, and enters its target
//     on the side that its end point lies on (at a corner, through the top or the bottom);
//   - between them it turns as few times as it can: once when the sides are at right angles and
//     the end lies ahead, through the middle when they face each other, and around with a
//     clearance when a side faces away, which no view with an image of Archi's has;
//   - the segments between the ends lie on even rows and columns.
// The ends themselves are the points of Archi's orthogonal anchors, as with the bendpoint router.

import type { Bounds, Point } from './geometry.ts';

type Side = 'left' | 'right' | 'top' | 'bottom';

const NORMALS: Readonly<Record<Side, Point>> = {
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
  top: { x: 0, y: -1 },
  bottom: { x: 0, y: 1 },
};

/**
 * The clearance of a route that has to go around a figure. The source of the value was not
 * recorded, and no image of Archi's in this repository shows such a route (#312).
 */
const CLEARANCE = 10;

/** The side of a box that a point on its outline lies on; at a corner, the top or the bottom. */
export function sideOf(box: Bounds, point: Point): Side {
  const distances: [Side, number][] = [
    ['bottom', Math.abs(box.y + box.height - point.y)],
    ['top', Math.abs(box.y - point.y)],
    ['right', Math.abs(box.x + box.width - point.x)],
    ['left', Math.abs(box.x - point.x)],
  ];
  let best = distances[0] ?? ['bottom', 0];
  for (const candidate of distances) {
    if (candidate[1] < best[1]) {
      best = candidate;
    }
  }
  return best[0];
}

/** An even row or column at or below a value. */
const even = (value: number) => Math.floor(value / 2) * 2;

const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y;
const isHorizontal = (normal: Point) => normal.y === 0;

/**
 * The points of a Manhattan route from `start` on `source` to `end` on `target`, ends included.
 * Successive points differ in one coordinate only.
 */
export function manhattanPoints(source: Bounds, start: Point, target: Bounds, end: Point): Point[] {
  const out = NORMALS[sideOf(source, start)];
  const into = NORMALS[sideOf(target, end)];
  const towards = { x: end.x - start.x, y: end.y - start.y };
  const middle = { x: even((start.x + end.x) / 2), y: even((start.y + end.y) / 2) };
  /** A line beyond `point` in the direction of `normal`, at the clearance. */
  const beyond = (point: Point, normal: Point) =>
    isHorizontal(normal)
      ? even(point.x + normal.x * CLEARANCE)
      : even(point.y + normal.y * CLEARANCE);

  // The coordinates of the segments, alternating between the axes, starting with the axis along
  // which the route leaves its source: a vertical first segment fixes x, then y, and so on.
  const lines: number[] = [];
  if (dot(out, into) === 0) {
    // At right angles.
    const ahead = dot(out, towards) >= 0 && dot(into, towards) <= 0;
    if (!ahead) {
      lines.push(
        dot(out, towards) < 0 ? beyond(start, out) : isHorizontal(out) ? middle.x : middle.y,
        dot(into, towards) > 0 ? beyond(end, into) : isHorizontal(into) ? middle.x : middle.y,
      );
    }
  } else if (dot(out, into) > 0) {
    // Both sides face the same way: around, beyond the farther of the two.
    const a = beyond(start, out);
    const b = beyond(end, into);
    lines.push(dot(out, { x: a - b, y: a - b }) >= 0 ? a : b);
  } else if (dot(out, towards) >= 0) {
    // Facing each other: across the middle.
    lines.push(isHorizontal(out) ? middle.x : middle.y);
  } else {
    // Facing away: out, across the middle of the other axis, and in.
    lines.push(beyond(start, out), isHorizontal(out) ? middle.y : middle.x, beyond(end, into));
  }

  const points: Point[] = [start];
  let current = start;
  let horizontalMove = isHorizontal(out);
  for (const line of lines) {
    current = horizontalMove ? { x: line, y: current.y } : { x: current.x, y: line };
    points.push(current);
    horizontalMove = !horizontalMove;
  }
  // The last turn lines up with the end, then the route enters it.
  const last = horizontalMove ? { x: end.x, y: current.y } : { x: current.x, y: end.y };
  if (last.x !== current.x || last.y !== current.y) {
    points.push(last);
  }
  if (last.x !== end.x || last.y !== end.y) {
    points.push(end);
  }
  return points;
}

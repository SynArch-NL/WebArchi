// The line that a connection draws along its route: Archi's curves at its bendpoints and its jumps
// over the connections it crosses, both on by default (USE_LINE_CURVES, USE_LINE_JUMPS).
//
// Ported from Archi (MIT, THIRD_PARTY_NOTICES.md), in com.archimatetool.editor/…/diagram/figures/:
//   connections/RoundedPolylineConnection.java   outlineShape, addSegment, lineIntersect, and the
//     order of crossings (Copyright (c) 2012 Jean-Baptiste Sarrodie, MIT)
//   PolarPoint.java                             polar coordinates, rounded to whole pixels
// Draw2d's rectangle of two points and its containment, which `lineIntersect` uses, are rebuilt
// from their behaviour (EPL-2.0, no code copied): the box spans both points, ends included.

import { toInt, type Point } from './geometry.ts';

/** The most a curve rounds a bendpoint. */
const CURVE_MAX_RADIUS = 14;
/** The radius of a jump. */
const JUMP_MAX_RADIUS = 5;
/** The steps of a curve or a jump. */
const MAX_ITER = 6;
const PI2 = Math.PI * 2;

interface Polar {
  readonly r: number;
  readonly theta: number;
}

/** The polar coordinates of a point around a pole, with the angle counter-clockwise on the screen. */
function polar(pole: Point, point: Point): Polar {
  const x = point.x - pole.x;
  const y = point.y - pole.y;
  const r = Math.sqrt(x * x + y * y);
  const theta = Math.acos(x / r);
  return { r, theta: y > 0 ? PI2 - theta : theta };
}

/** The point at a radius and angle from a pole, on whole pixels. */
function absolute(r: number, theta: number, pole: Point): Point {
  return {
    x: pole.x + Math.round(r * Math.cos(theta)),
    y: pole.y + Math.round(-r * Math.sin(theta)),
  };
}

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const same = (a: Point, b: Point) => a.x === b.x && a.y === b.y;
/** Whether a point lies in the box of two points, their edges included. */
function inBox(point: Point, a: Point, b: Point): boolean {
  return (
    point.x >= Math.min(a.x, b.x) &&
    point.x <= Math.max(a.x, b.x) &&
    point.y >= Math.min(a.y, b.y) &&
    point.y <= Math.max(a.y, b.y)
  );
}

/** Where two segments cross, on whole pixels, away from their ends (`lineIntersect`). */
function crossing(p1: Point, p2: Point, p3: Point, p4: Point): Point | undefined {
  const denominator = (p4.y - p3.y) * (p2.x - p1.x) - (p4.x - p3.x) * (p2.y - p1.y);
  if (denominator === 0) {
    return undefined;
  }
  const ua = ((p4.x - p3.x) * (p1.y - p3.y) - (p4.y - p3.y) * (p1.x - p3.x)) / denominator;
  const ub = ((p2.x - p1.x) * (p1.y - p3.y) - (p2.y - p1.y) * (p1.x - p3.x)) / denominator;
  if (ua < 0 || ua > 1 || ub < 0 || ub > 1) {
    return undefined;
  }
  const c = { x: toInt(p1.x + ua * (p2.x - p1.x)), y: toInt(p1.y + ua * (p2.y - p1.y)) };
  return inBox(c, p1, p2) &&
    inBox(c, p3, p4) &&
    !same(c, p1) &&
    !same(c, p2) &&
    !same(c, p3) &&
    !same(c, p4)
    ? c
    : undefined;
}

/** The order of crossings along a segment: by the larger of the two distances (`PointCompare`). */
function compareAlong(a: Point, b: Point): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.sign(Math.abs(dx) > Math.abs(dy) ? dx : dy);
}

/**
 * The points of a straight piece of the line from `start` to `end`, with a half circle where it
 * crosses another connection that runs at a smaller angle (`addSegment`): of two crossing lines,
 * only one jumps.
 */
function segment(
  start: Point,
  end: Point,
  others: readonly (readonly Point[])[],
  jumps: boolean,
  line: Point[],
): void {
  line.push(start);
  if (jumps) {
    const direction = polar(start, end).theta;
    const angle = direction % Math.PI;
    const reverse = direction !== angle;
    const crossings: Point[] = [];
    for (const other of others) {
      for (let index = 0; index < other.length - 1; index += 1) {
        const from = other[index];
        const to = other[index + 1];
        if (from === undefined || to === undefined) {
          continue;
        }
        const point = crossing(start, end, from, to);
        if (
          point !== undefined &&
          distance(point, start) > JUMP_MAX_RADIUS &&
          distance(point, end) > JUMP_MAX_RADIUS &&
          distance(point, from) > JUMP_MAX_RADIUS &&
          distance(point, to) > JUMP_MAX_RADIUS &&
          angle > polar(from, to).theta % Math.PI &&
          !crossings.some((known) => same(known, point))
        ) {
          crossings.push(point);
        }
      }
    }
    if (crossings.length > 0) {
      const ordered = [start, ...crossings].sort(compareAlong);
      if (ordered[0] !== start) {
        ordered.reverse();
      }
      for (const point of ordered.slice(1)) {
        for (let step = 0; step <= MAX_ITER; step += 1) {
          line.push(
            reverse
              ? absolute(JUMP_MAX_RADIUS, angle - (step * Math.PI) / MAX_ITER, point)
              : absolute(JUMP_MAX_RADIUS, angle - Math.PI + (step * Math.PI) / MAX_ITER, point),
          );
        }
      }
    }
  }
  line.push(end);
}

/**
 * The line that a connection draws along its route (`RoundedPolylineConnection.outlineShape`):
 * each bendpoint rounded by an arc of at most 14, and a jump of 5 over each connection of `others`
 * that it crosses at a larger angle. `others` are the routes of the other connections the view
 * draws.
 */
export function connectionLine(
  points: readonly Point[],
  others: readonly (readonly Point[])[],
  options: { readonly curves?: boolean; readonly jumps?: boolean } = {},
): Point[] {
  const curves = options.curves ?? true;
  const jumps = options.jumps ?? true;
  const first = points[0];
  if (first === undefined || points.length < 2) {
    return [...points];
  }
  const line: Point[] = [];
  let previous = first;
  for (let index = 1; index < points.length; index += 1) {
    const bendpoint = points[index];
    if (bendpoint === undefined) {
      continue;
    }
    const next = points[index + 1];
    if (next === undefined) {
      segment(previous, bendpoint, others, jumps, line);
      continue;
    }
    const toPrevious = polar(bendpoint, previous);
    const toNext = polar(bendpoint, next);
    if (!curves || toPrevious.r === 0 || toNext.r === 0) {
      segment(previous, bendpoint, others, jumps, line);
      previous = bendpoint;
      continue;
    }
    let arc = (toNext.theta - toPrevious.theta + PI2) % PI2;
    const previousToNext = arc < Math.PI;
    arc = previousToNext ? arc : PI2 - arc;
    const radius = Math.min(CURVE_MAX_RADIUS, toPrevious.r / 2, toNext.r / 2);
    const centreTheta = (previousToNext ? toPrevious.theta : toNext.theta) + arc / 2;
    const centre = absolute(radius, centreTheta, bendpoint);
    const arcRadius = radius * Math.sin(arc / 2);
    const startAngle = (Math.PI + arc) / 2 + centreTheta;
    const fullAngle = Math.PI - arc;
    const before = absolute(
      arcRadius,
      previousToNext ? startAngle + fullAngle : startAngle,
      centre,
    );
    const after = absolute(arcRadius, previousToNext ? startAngle : startAngle + fullAngle, centre);
    segment(previous, before, others, jumps, line);
    for (let step = 1; step < MAX_ITER; step += 1) {
      line.push(
        absolute(
          arcRadius,
          previousToNext
            ? startAngle + fullAngle * (1 - step / MAX_ITER)
            : startAngle + (fullAngle * step) / MAX_ITER,
          centre,
        ),
      );
    }
    previous = after;
  }
  return line;
}

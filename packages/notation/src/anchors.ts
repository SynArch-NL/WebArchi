// Where a connection meets the object or connection at its end (archi-analysis.md §4.13).
//
// Ported from Archi (MIT):
//   com.archimatetool.editor/…/diagram/editparts/OrthogonalAnchor.java
//     Copyright (c) 2012 Jean-Baptiste Sarrodie, France (THIRD_PARTY_NOTICES.md); Archi's default
//     anchor of diagram objects (the preference USE_ORTHOGONAL_ANCHOR is on by default)
//   com.archimatetool.editor/…/diagram/editparts/LineConnectionAnchor.java
//     the anchor on a connection: the middle of its points
//
// Rebuilt from their behaviour, without the code of Eclipse draw2d (EPL-2.0, archi-analysis.md
// §9): the chopbox and ellipse anchors, the middle of a point list, the half-open containment of
// a rectangle, and the routing of a connection along its bendpoints. Rounding may differ from
// draw2d by a pixel; the reference exports of Archi tell where.

import { centre, toInt, type Bounds, type Point } from './geometry.ts';

/** An end of a connection. */
export interface Anchor {
  /** The point that the other end of the connection aims at, without bendpoints. */
  readonly reference: Point;
  /** Where the connection meets this end, coming from `towards`. */
  location(towards: Point): Point;
}

/** The size of the rounded corners of a figure: zero for a rectangle, the size for an ellipse. */
export interface Corner {
  readonly width: number;
  readonly height: number;
}

const NO_CORNER: Corner = { width: 0, height: 0 };
const COS_PI_4 = Math.cos(Math.PI / 4);

const LEFT = 1;
const LEFT_CORNER = 2;
const MIDDLE = 4;
const RIGHT_CORNER = 8;
const RIGHT = 16;
const TOP = 32;
const TOP_CORNER = 64;
const CENTER = 128;
const BOTTOM_CORNER = 256;
const BOTTOM = 512;

/** Whether a point lies in a rectangle, its left and top edges included and the others not. */
function contains(box: Bounds, point: Point): boolean {
  return (
    point.x >= box.x &&
    point.x < box.x + box.width &&
    point.y >= box.y &&
    point.y < box.y + box.height
  );
}

/**
 * Archi's orthogonal anchor: a point on the border of the figure that allows a horizontal or
 * vertical connection whenever possible, also on rounded corners. `remote` is the box of the
 * figure at the other end: when the connection aims at its centre (it has no bendpoints), the
 * connection aims at the middle of the overlap of both boxes instead.
 */
export function orthogonalAnchor(box: Bounds, corner: Corner = NO_CORNER, remote?: Bounds): Anchor {
  const right = box.x + box.width;
  const bottom = box.y + box.height;
  return {
    reference: centre(box),
    location(towards) {
      let reference = towards;
      if (remote !== undefined) {
        // A 5 by 5 square in the middle of the remote figure counts as its centre.
        const shrinkX = toInt((remote.width - 5) / 2);
        const shrinkY = toInt((remote.height - 5) / 2);
        const middle = {
          x: remote.x + shrinkX,
          y: remote.y + shrinkY,
          width: remote.width - 2 * shrinkX,
          height: remote.height - 2 * shrinkY,
        };
        if (contains(middle, towards)) {
          reference = {
            x: toInt((Math.max(remote.x, box.x) + Math.min(remote.x + remote.width, right)) / 2),
            y: toInt((Math.max(remote.y, box.y) + Math.min(remote.y + remote.height, bottom)) / 2),
          };
        }
      }
      const halfWidth = toInt(corner.width / 2);
      const halfHeight = toInt(corner.height / 2);
      const { x: rx, y: ry } = reference;

      let position =
        rx < box.x
          ? LEFT
          : rx < box.x + halfWidth
            ? LEFT_CORNER
            : rx < right - halfWidth
              ? MIDDLE
              : rx < right
                ? RIGHT_CORNER
                : RIGHT;
      position |=
        ry < box.y
          ? TOP
          : ry < box.y + halfHeight
            ? TOP_CORNER
            : ry < bottom - halfHeight
              ? CENTER
              : ry < bottom
                ? BOTTOM_CORNER
                : BOTTOM;

      const radiusX = corner.width / 2.0;
      const radiusY = corner.height / 2.0;
      const diagonalX = toInt(COS_PI_4 * radiusX);
      const diagonalY = toInt(COS_PI_4 * radiusY);
      const onCornerY = (centreX: number) =>
        toInt(Math.sin(Math.acos((centreX - rx) / radiusX)) * radiusY);
      const onCornerX = (centreY: number) =>
        toInt(Math.cos(Math.asin((centreY - ry) / radiusY)) * radiusX);

      switch (position) {
        case LEFT | TOP:
          return { x: box.x + halfWidth - diagonalX, y: box.y + halfHeight - diagonalY };
        case LEFT_CORNER | TOP:
          return { x: rx, y: box.y + halfHeight - onCornerY(box.x + radiusX) };
        case MIDDLE | TOP:
          return { x: rx, y: box.y };
        case RIGHT_CORNER | TOP:
          return { x: rx, y: box.y + halfHeight - onCornerY(right - radiusX) };
        case RIGHT | TOP:
          return { x: right - halfWidth + diagonalX, y: box.y + halfHeight - diagonalY };
        case LEFT | TOP_CORNER:
          return { x: box.x + halfWidth - onCornerX(box.y + radiusY), y: ry };
        case RIGHT | TOP_CORNER:
          return { x: right - halfWidth + onCornerX(box.y + radiusY), y: ry };
        case LEFT | CENTER:
          return { x: box.x, y: ry };
        case RIGHT | CENTER:
          return { x: right, y: ry };
        case LEFT | BOTTOM_CORNER:
          return { x: box.x + halfWidth - onCornerX(bottom - radiusY), y: ry };
        case RIGHT | BOTTOM_CORNER:
          return { x: right - halfWidth + onCornerX(bottom - radiusY), y: ry };
        case LEFT | BOTTOM:
          return { x: box.x + halfWidth - diagonalX, y: bottom - halfHeight + diagonalY };
        case LEFT_CORNER | BOTTOM:
          return { x: rx, y: bottom - halfHeight + onCornerY(box.x + radiusX) };
        case MIDDLE | BOTTOM:
          return { x: rx, y: bottom };
        case RIGHT_CORNER | BOTTOM:
          return { x: rx, y: bottom - halfHeight + onCornerY(right - radiusX) };
        case RIGHT | BOTTOM:
          return { x: right - halfWidth + diagonalX, y: bottom - halfHeight + diagonalY };
        default: {
          // Inside the figure: to the nearest edge on each axis, or the centre on that axis.
          const middle = centre(box);
          return {
            x: rx < middle.x ? box.x : rx > middle.x ? right : middle.x,
            y: ry < middle.y ? box.y : ry > middle.y ? bottom : middle.y,
          };
        }
      }
    },
  };
}

/**
 * The chopbox anchor (rebuilt from draw2d's behaviour): where the line from the centre of the
 * box to the reference crosses the border of the box. Archi uses it for figures that cannot use
 * the orthogonal anchor.
 */
export function chopboxAnchor(box: Bounds): Anchor {
  const middle = centre(box);
  return {
    reference: middle,
    location(towards) {
      const centreX = box.x + box.width / 2;
      const centreY = box.y + box.height / 2;
      const dx = towards.x - centreX;
      const dy = towards.y - centreY;
      if (dx === 0 && dy === 0) {
        return middle;
      }
      const scale = 0.5 / Math.max(Math.abs(dx) / box.width, Math.abs(dy) / box.height);
      return { x: Math.round(centreX + dx * scale), y: Math.round(centreY + dy * scale) };
    },
  };
}

/**
 * The ellipse anchor (rebuilt from draw2d's behaviour): where the line from the centre of the
 * ellipse in the box to the reference crosses the ellipse. Archi uses it for junctions.
 */
export function ellipseAnchor(box: Bounds): Anchor {
  const middle = centre(box);
  return {
    reference: middle,
    location(towards) {
      const centreX = box.x + box.width / 2;
      const centreY = box.y + box.height / 2;
      const dx = towards.x - centreX;
      const dy = towards.y - centreY;
      if (dx === 0 && dy === 0) {
        return middle;
      }
      const scale = 1 / Math.hypot(dx / (box.width / 2), dy / (box.height / 2));
      return { x: Math.round(centreX + dx * scale), y: Math.round(centreY + dy * scale) };
    },
  };
}

/**
 * The middle of a point list (rebuilt from draw2d's behaviour): its middle point, or for an even
 * number of points the integer middle of the two middle ones.
 */
export function midpoint(points: readonly Point[]): Point {
  const upper = points[Math.floor(points.length / 2)];
  if (upper === undefined) {
    throw new Error('A connection has at least two points');
  }
  if (points.length % 2 === 1) {
    return upper;
  }
  const lower = points[points.length / 2 - 1] ?? upper;
  return { x: toInt((lower.x + upper.x) / 2), y: toInt((lower.y + upper.y) / 2) };
}

/**
 * Archi's anchor on a connection (`LineConnectionAnchor`): the middle of the points of that
 * connection, for a relationship to a relationship. Its reference is the same point.
 */
export function lineAnchor(points: readonly Point[]): Anchor {
  const middle = midpoint(points);
  return { reference: middle, location: () => middle };
}

/**
 * The points of a connection along its bendpoints (rebuilt from the behaviour of draw2d's
 * bendpoint router): the source end aims at the first bendpoint, or without bendpoints at the
 * target's reference; the target end aims at the last bendpoint, or at the source's reference.
 */
export function connectionPoints(
  source: Anchor,
  target: Anchor,
  bendpoints: readonly Point[],
): Point[] {
  const first = bendpoints[0] ?? target.reference;
  const last = bendpoints.at(-1) ?? source.reference;
  return [source.location(first), ...bendpoints, target.location(last)];
}

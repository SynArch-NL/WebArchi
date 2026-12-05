// Touch input of the engine (touch-shell-plan §2.9, issue #169): the pure parts of the gestures of
// a finger or a pen, which `dom.ts` binds to pointer events. Each gesture is an option that a
// shell turns on (`TouchOptions`); without them the engine behaves as it did. Nothing is ported:
// Archi is a desktop application without touch input.
//
// - A pinch zooms around the centre of the two fingers, and moving them moves the view: the point
//   of the model under the fingers' first centre stays under their centre.
// - A long press is a finger or pen held for LONG_PRESS_MS without moving more than TAP_TOLERANCE.
// - A double tap is a second tap within DOUBLE_TAP_MS and DOUBLE_TAP_DISTANCE of the first.
// - On touch and pen, handles and hit areas are at least LARGE_TARGET pixels across, and a figure
//   too small on the screen for eight handles has its corners only.
// - The connect handle (⊕) of a selected element or connection lies at a fixed size on the screen,
//   beside the top right corner of an object or across the middle of a connection.

import type { Bounds, Point, Scene } from '@webarchi/notation';
import { midpoint } from '@webarchi/notation';

import type { ResizeDirection } from './interactions.ts';
import { MAX_SCALE, MIN_SCALE, toModel, type Viewport } from './viewport.ts';

/** How long, in milliseconds, a finger or pen is held still for a long press. */
export const LONG_PRESS_MS = 500;
/** How far, in pixels, a finger or pen may move and still tap or press long. */
export const TAP_TOLERANCE = 10;
/**
 * How long, in milliseconds, the fingers of a pinch rest before the engine sets the view that the
 * pinch shows by a transform of the drawing (#267): the drawing is laid out again for it then. A
 * rest of 200 ms let the drawing catch up late on a tablet (the user, 2026-11-30; #274).
 */
export const PINCH_SETTLE_MS = 100;
/**
 * How long, in milliseconds, a pinch that goes on shows its view by the transform before the
 * engine sets the view in a frame of its own, so that the margin and the labels catch up while the
 * fingers move (#274). That frame lays the drawing out again.
 */
export const PINCH_REFRESH_MS = 300;
/**
 * The number of objects in a view from which a pinch shows its view by a transform of the
 * drawing until the fingers rest or lift (#267); in a smaller view, it sets the view in every
 * frame, as sharp as the drawing (#271). Measured on generated views with the view set in every
 * frame and the CPU slowed down four times: a pinch took 14.6 to 15.6 ms at the 95th percentile
 * with 100 objects, within a frame, and 16.8 to 18.6 ms with 125; the frame's 16 ms lie near 110
 * (`docs/measurements/iteration23-touch-gestures.md`).
 */
export const PINCH_TRANSFORM_FROM = 110;
/**
 * How far the drawing reaches beyond the screen on each side while a pinch shows its view by a
 * transform, as a share of the screen, so that a pinch that zooms out shows it there (#276). A
 * margin of half covers a zoom out to half the scale.
 */
export const PINCH_MARGIN = 0.5;
/**
 * How far a pinch's view may change and still count as the fingers' rest (#267): the point between
 * the fingers moves on the screen by a pixel at most, and the scale by a hundredth. A finger held
 * still reports small moves.
 */
export const PINCH_REST = { pixels: 1, scale: 0.01 } as const;

/** Whether a pinch's view changed beyond the fingers' rest (`PINCH_REST`), at a point between them. */
export function beyondRest(from: Viewport, to: Viewport, at: Point): boolean {
  const held = toModel(from, at);
  const moved = Math.hypot(to.x + to.k * held.x - at.x, to.y + to.k * held.y - at.y);
  return moved > PINCH_REST.pixels || Math.abs(to.k / from.k - 1) > PINCH_REST.scale;
}
/** How soon, in milliseconds, a second tap follows the first for a double tap. */
export const DOUBLE_TAP_MS = 300;
/** How far apart, in pixels, the two taps of a double tap may be. */
export const DOUBLE_TAP_DISTANCE = 30;
/** The smallest size, in pixels, of a target for a finger or pen (WCAG 2.2's target size). */
export const LARGE_TARGET = 44;
/** How far, in pixels, a finger or pen reaches a connection's line with large targets. */
export const CONNECTION_REACH = 12;
/** The size, in pixels, of a drawn handle with large targets; a mouse's handle is 6. */
export const LARGE_HANDLE = 10;
/** The diameter, in pixels, of the drawn connect handle. */
export const CONNECT_HANDLE = 22;
/** How far, in pixels, the connect handle's centre lies from the corner or the line it belongs to. */
export const CONNECT_HANDLE_OFFSET = 20;

/** Where a pinch began: the viewport, and the two fingers in the coordinates of the area. */
export interface PinchStart {
  readonly viewport: Viewport;
  readonly a: Point;
  readonly b: Point;
}

const between = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/**
 * The viewport while two fingers pinch: the scale follows the distance between them, within the
 * engine's limits, and the point of the model under their first centre stays under their centre.
 */
export function pinchViewport(start: PinchStart, a: Point, b: Point): Viewport {
  const before = Math.hypot(start.b.x - start.a.x, start.b.y - start.a.y);
  const now = Math.hypot(b.x - a.x, b.y - a.y);
  const ratio = before > 0 && now > 0 ? now / before : 1;
  const k = Math.min(MAX_SCALE, Math.max(MIN_SCALE, start.viewport.k * ratio));
  const held = toModel(start.viewport, between(start.a, start.b));
  const centre = between(a, b);
  return { x: centre.x - held.x * k, y: centre.y - held.y * k, k };
}

/** A tap: when it ended, in milliseconds, and where, in the window. */
export interface Tap {
  readonly time: number;
  readonly at: Point;
}

/** Whether a tap is the second of a double tap after `previous`. */
export function isDoubleTap(previous: Tap | undefined, next: Tap): boolean {
  return (
    previous !== undefined &&
    next.time - previous.time <= DOUBLE_TAP_MS &&
    Math.hypot(next.at.x - previous.at.x, next.at.y - previous.at.y) <= DOUBLE_TAP_DISTANCE
  );
}

/** Whether a pointer moved further than `slop` pixels from where it was pressed. */
export function beyond(press: Point, at: Point, slop: number): boolean {
  return Math.hypot(at.x - press.x, at.y - press.y) > slop;
}

/** Whether a finger or pen moved no further than a tap allows. */
export function withinTap(from: Point, to: Point): boolean {
  return !beyond(from, to, TAP_TOLERANCE);
}

const CORNERS: readonly ResizeDirection[] = ['nw', 'ne', 'se', 'sw'];

/**
 * Whether the handle of a direction is shown on bounds at a scale: every handle, unless large
 * targets would make the handles of a side overlap the corners', which is when the side is
 * shorter on the screen than two targets.
 */
export function showsHandle(
  direction: ResizeDirection,
  bounds: Bounds,
  k: number,
  largeTargets: boolean,
): boolean {
  if (!largeTargets || CORNERS.includes(direction)) {
    return true;
  }
  const side = direction === 'n' || direction === 's' ? bounds.width : bounds.height;
  return side * k >= 2 * LARGE_TARGET;
}

/**
 * Where the connect handle of a component lies at a scale: beside the top right corner of an
 * object, or across the middle of a connection's line, perpendicular to the segment there, on
 * its upper side; nothing for a hidden or missing component.
 */
export function connectHandlePosition(scene: Scene, id: string, k: number): Point | undefined {
  const offset = CONNECT_HANDLE_OFFSET / k;
  const object = scene.objects.find((each) => each.id === id);
  if (object !== undefined) {
    const { x, y, width } = object.bounds;
    return { x: x + width + offset, y: y - offset };
  }
  const connection = scene.connections.find((each) => each.id === id && !each.hidden);
  const points = connection?.points ?? [];
  if (points.length < 2) {
    return undefined;
  }
  const middle = midpoint(points);
  const index = Math.floor((points.length - 1) / 2);
  const from = points[index];
  const to = points[index + 1];
  const dx = from === undefined || to === undefined ? 0 : to.x - from.x;
  const dy = from === undefined || to === undefined ? 0 : to.y - from.y;
  const length = Math.hypot(dx, dy);
  if (length === 0) {
    return { x: middle.x, y: middle.y - offset };
  }
  // The normal of the segment that points up, or right on a vertical one.
  let nx = dy / length;
  let ny = -dx / length;
  if (ny > 0 || (ny === 0 && nx < 0)) {
    nx = -nx;
    ny = -ny;
  }
  return { x: middle.x + nx * offset, y: middle.y + ny * offset };
}

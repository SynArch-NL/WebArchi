// The viewport of a diagram: which part of the view the screen shows, at which scale.

import type { Bounds, Point } from '@webarchi/notation';

/** A screen point is the model point times `k`, moved by (`x`, `y`), as d3-zoom transforms. */
export interface Viewport {
  readonly x: number;
  readonly y: number;
  readonly k: number;
}

export const IDENTITY: Viewport = { x: 0, y: 0, k: 1 };

/** The smallest and largest scale of a view. */
export const MIN_SCALE = 0.1;
export const MAX_SCALE = 8;

export function toModel(viewport: Viewport, screen: Point): Point {
  return { x: (screen.x - viewport.x) / viewport.k, y: (screen.y - viewport.y) / viewport.k };
}

export function toScreen(viewport: Viewport, model: Point): Point {
  return { x: model.x * viewport.k + viewport.x, y: model.y * viewport.k + viewport.y };
}

/**
 * The viewport at another scale, within the limits, with the model's point under `at` where it is
 * on the screen.
 */
export function zoomedAround(viewport: Viewport, at: Point, scale: number): Viewport {
  const k = Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale));
  const held = toModel(viewport, at);
  return { x: at.x - held.x * k, y: at.y - held.y * k, k };
}

/**
 * The viewport that shows `extent` whole in a screen of `width` by `height`, with a margin, at
 * most at 100%, as Archi opens a view, and at least at the smallest scale: a screen too small for
 * its margins gets the smallest scale, not a negative one.
 */
export function fitViewport(extent: Bounds, width: number, height: number, margin = 20): Viewport {
  if (extent.width <= 0 || extent.height <= 0 || width <= 0 || height <= 0) {
    return IDENTITY;
  }
  const k = Math.max(
    MIN_SCALE,
    Math.min(1, (width - 2 * margin) / extent.width, (height - 2 * margin) / extent.height),
  );
  return { x: margin - extent.x * k, y: margin - extent.y * k, k };
}

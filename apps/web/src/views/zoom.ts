// The zoom steps of a view for both shells, as the classic shell's view editor made them (Archi's
// ZoomManager with the levels of its zoom combo): Zoom In and Zoom Out go to the next level above
// or below the view's zoom, and 100% is level 1.

import type { Diagram } from '@webarchi/diagram';

/** The zoom levels of the steps. */
export const ZOOM_LEVELS = [0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8];

/** Zooms the view to the next level in a direction, if there is one. */
export function zoomStep(engine: Diagram, direction: 1 | -1): void {
  const k = engine.viewport().k;
  const next =
    direction > 0
      ? ZOOM_LEVELS.find((level) => level > k + 1e-6)
      : [...ZOOM_LEVELS].reverse().find((level) => level < k - 1e-6);
  if (next !== undefined) {
    engine.zoomTo(next);
  }
}

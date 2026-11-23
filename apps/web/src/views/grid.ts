// The grid and snapping of the views, kept per browser for both shells (Archi keeps them as
// preferences): the classic shell's toggles of Position ▸ change them for every view.

import { DEFAULT_GRID, type GridSettings } from '@webarchi/diagram';

const GRID_KEY = 'webarchi.diagram.grid.v1';

/** The grid and snapping kept in this browser, or Archi's defaults. */
export function storedGrid(): GridSettings {
  try {
    const stored = window.localStorage.getItem(GRID_KEY);
    if (stored !== null) {
      const values = JSON.parse(stored) as Partial<GridSettings>;
      return {
        size: typeof values.size === 'number' && values.size > 0 ? values.size : DEFAULT_GRID.size,
        snap: values.snap ?? DEFAULT_GRID.snap,
        visible: values.visible ?? DEFAULT_GRID.visible,
        guides: values.guides ?? DEFAULT_GRID.guides,
      };
    }
  } catch {
    // Storage that cannot be read gives the defaults.
  }
  return DEFAULT_GRID;
}

/** Keeps the grid and snapping in this browser. */
export function storeGrid(grid: GridSettings): void {
  try {
    window.localStorage.setItem(GRID_KEY, JSON.stringify(grid));
  } catch {
    // Storage that cannot be written keeps the setting for this page only.
  }
}

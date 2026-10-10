// The diagram of the active view, for the panels that follow it (the outline): what it shows, where
// its viewport is, and a way to move that viewport. A small store outside React, because a
// viewport changes on every frame of a pan.

import type { Point, Scene } from '@webarchi/notation';
import type { Viewport } from '@webarchi/diagram';

export interface ActiveDiagram {
  readonly viewId: string;
  readonly scene: () => Scene;
  readonly viewport: () => Viewport;
  readonly size: () => { readonly width: number; readonly height: number };
  readonly panTo: (centre: Point) => void;
}

export interface DiagramHub {
  readonly active: () => ActiveDiagram | undefined;
  readonly setActive: (diagram: ActiveDiagram | undefined) => void;
  /** Tells the listeners that the active diagram's viewport or scene changed. */
  readonly changed: () => void;
  /** A number that changes with every change, for `useSyncExternalStore`. */
  readonly version: () => number;
  readonly subscribe: (listener: () => void) => () => void;
}

export function createDiagramHub(): DiagramHub {
  let active: ActiveDiagram | undefined;
  let version = 0;
  const listeners = new Set<() => void>();
  const changed = () => {
    version++;
    listeners.forEach((listener) => {
      listener();
    });
  };
  return {
    active: () => active,
    setActive(diagram) {
      active = diagram;
      changed();
    },
    changed,
    version: () => version,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

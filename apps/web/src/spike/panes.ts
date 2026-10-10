// What the spike page asks of each engine, and what it checks: the drawn geometry against the
// scene, read from the DOM that the engine made.

import type { DiagramMode } from '@webarchi/diagram';
import type { Point, Scene } from '@webarchi/notation';

/** What an engine has drawn: the position of each object and the points of each route. */
export interface DrawnGeometry {
  readonly objects: ReadonlyMap<string, Point>;
  readonly routes: ReadonlyMap<string, readonly number[]>;
}

/** An engine in a pane of the page. */
export interface EnginePane {
  readonly title: string;
  show(scene: Scene): void;
  /** Resolves when the pane has drawn the scene it was shown last. */
  ready(): Promise<void>;
  setMode(mode: DiagramMode): void;
  fit(): void;
  /** The geometry as drawn, read from the DOM. */
  geometry(): DrawnGeometry;
  /**
   * Drags an object by (dx, dy) screen pixels in `steps` steps through the engine's own gesture,
   * and gives the times of each step.
   */
  drag(id: string, dx: number, dy: number, steps: number): Promise<StepTime[]>;
  destroy(): void;
}

/** The numbers of an attribute such as `translate(10 20)` or a path. */
export function numbersOf(value: string | null): number[] {
  return (value?.match(/-?\d+(?:\.\d+)?(?:e-?\d+)?/g) ?? []).map(Number);
}

/**
 * The times of a step of a drag: `frame` until the next frame, which is at least the interval of
 * the display; `work` the JavaScript of the step, its event handling plus the frame callbacks
 * before ours (where an engine that draws on frames draws).
 */
export interface StepTime {
  readonly frame: number;
  readonly work: number;
}

/** Fires a step of a gesture and times it (see `StepTime`). */
export async function timeStep(fire: () => void): Promise<StepTime> {
  const started = performance.now();
  fire();
  const handled = performance.now();
  const { timestamp, now } = await new Promise<{ timestamp: number; now: number }>((resolve) =>
    requestAnimationFrame((timestamp) => {
      resolve({ timestamp, now: performance.now() });
    }),
  );
  return {
    frame: now - started,
    work: handled - started + Math.max(0, now - Math.max(timestamp, handled)),
  };
}

export function nextFrame(): Promise<number> {
  return new Promise((resolve) =>
    requestAnimationFrame(() => {
      resolve(performance.now());
    }),
  );
}

/** How far the drawing lies from the scene: the largest deviation, and what is missing. */
export interface Fidelity {
  readonly objects: number;
  readonly routes: number;
  readonly maxDeviation: number;
  readonly missing: readonly string[];
}

export function fidelity(scene: Scene, drawn: DrawnGeometry): Fidelity {
  let maxDeviation = 0;
  const missing: string[] = [];
  for (const object of scene.objects) {
    const at = drawn.objects.get(object.id);
    if (at === undefined) {
      missing.push(object.id);
      continue;
    }
    maxDeviation = Math.max(
      maxDeviation,
      Math.abs(at.x - object.bounds.x),
      Math.abs(at.y - object.bounds.y),
    );
  }
  let routes = 0;
  for (const connection of scene.connections) {
    if (connection.hidden || connection.points.length < 2) {
      continue;
    }
    routes++;
    const points = drawn.routes.get(connection.id);
    const expected = connection.points.flatMap((point) => [point.x + 0.5, point.y + 0.5]);
    if (points?.length !== expected.length) {
      missing.push(connection.id);
      continue;
    }
    expected.forEach((value, index) => {
      maxDeviation = Math.max(maxDeviation, Math.abs(value - (points[index] ?? Number.NaN)));
    });
  }
  return { objects: scene.objects.length, routes, maxDeviation, missing };
}

/** The median, 95th percentile, and maximum of some times. */
export function summary(times: readonly number[]) {
  const sorted = [...times].sort((a, b) => a - b);
  const at = (fraction: number) =>
    sorted[Math.min(sorted.length - 1, Math.floor(fraction * sorted.length))] ?? 0;
  const round = (value: number) => Math.round(value * 10) / 10;
  return {
    steps: sorted.length,
    median: round(at(0.5)),
    p95: round(at(0.95)),
    max: round(sorted.at(-1) ?? 0),
  };
}

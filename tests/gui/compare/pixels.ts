// How far a drawing is from Archi's image of the same view, counted in pixels. Runs in the browser,
// which decodes the images (page.ts).

import type { Difference } from './types.ts';

/** An image as its pixels: red, green, blue, and alpha of each, row by row. */
export interface Pixels {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray;
}

/** How far each colour channel of two pixels may lie apart. */
const THRESHOLD = 24;

/** Where a pixel of an image starts in its data, or -1 outside the image. */
const at = (image: Pixels, x: number, y: number) =>
  x < 0 || y < 0 || x >= image.width || y >= image.height ? -1 : (y * image.width + x) * 4;

function alike(a: Pixels, i: number, b: Pixels, j: number): boolean {
  return (
    Math.abs((a.data[i] ?? 0) - (b.data[j] ?? 0)) <= THRESHOLD &&
    Math.abs((a.data[i + 1] ?? 0) - (b.data[j + 1] ?? 0)) <= THRESHOLD &&
    Math.abs((a.data[i + 2] ?? 0) - (b.data[j + 2] ?? 0)) <= THRESHOLD
  );
}

const white = (image: Pixels, i: number) =>
  (image.data[i] ?? 0) > 250 && (image.data[i + 1] ?? 0) > 250 && (image.data[i + 2] ?? 0) > 250;

/** Whether `other` has a pixel like pixel `i` of `image` at or next to (x, y). */
function matched(image: Pixels, i: number, other: Pixels, x: number, y: number): boolean {
  for (let ny = y - 1; ny <= y + 1; ny += 1) {
    for (let nx = x - 1; nx <= x + 1; nx += 1) {
      const j = at(other, nx, ny);
      if (j >= 0 && alike(image, i, other, j)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Counts the pixels in which our image differs from Archi's, and hands their places to `mark`. A
 * pixel of either image differs when the other has no pixel like it at or next to its place: Archi
 * and the browser each smooth text and edges in their own way. What lies beyond the edge of the
 * other image differs unless it is white.
 */
export function difference(
  archi: Pixels,
  ours: Pixels,
  mark: (x: number, y: number) => void = () => undefined,
): Difference {
  let differing = 0;
  let drawn = 0;
  for (let y = 0; y < Math.max(archi.height, ours.height); y += 1) {
    for (let x = 0; x < Math.max(archi.width, ours.width); x += 1) {
      const i = at(archi, x, y);
      const j = at(ours, x, y);
      const archiDraws = i >= 0 && !white(archi, i);
      const weDraw = j >= 0 && !white(ours, j);
      if (archiDraws || weDraw) {
        drawn += 1;
      }
      const differs =
        i < 0 || j < 0
          ? archiDraws || weDraw
          : !matched(archi, i, ours, x, y) || !matched(ours, j, archi, x, y);
      if (differs) {
        differing += 1;
        mark(x, y);
      }
    }
  }
  return { differing, drawn };
}

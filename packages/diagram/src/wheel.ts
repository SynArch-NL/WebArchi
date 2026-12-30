// What a scroll does to the view (#686), as calculations: the wheel of a mouse, and two fingers on a
// trackpad, which a browser sends as a wheel too. The viewport presenter sets the viewport that
// follows. Internal to the package: not in `index.ts`.
//
// - A scroll moves the view by as much as it scrolls, in both directions; with Shift, a wheel that
//   goes up and down moves it sideways.
// - With Ctrl, or Cmd on a Mac, it zooms, as Archi's help describes (Navigating a View). A browser
//   sends a pinch on a trackpad as a wheel with Ctrl as well, which nobody holds then.
//
// Nothing tells a wheel from a trackpad for certain, so nothing here asks which of the two it is.

import type { Point } from '@webarchi/notation';

/**
 * How many pixels a line counts as, for a browser that gives a scroll in lines, as Firefox does for
 * some mice: as many as d3-zoom counts for one, so that a notch of three lines is 75 pixels.
 */
const LINE_PIXELS = 25;
/**
 * How many pixels of a scroll with Cmd double the scale or halve it: as many as d3-zoom takes, so
 * that a notch of 100 to 120 pixels zooms by a factor of 1.15 to 1.18.
 */
const ZOOM_PIXELS = 500;
/**
 * How much of a scroll with Ctrl counts, at most, in one event. A pinch gives a few pixels in each,
 * and as many as say how far the fingers went (`wheelZoom`); a notch of a wheel gives 100 to 120,
 * which would zoom by a factor of 3 as a pinch. Bounded, a notch zooms by a factor of 1.17, about as
 * far as with Cmd, and two fingers never spread as fast.
 */
const PINCH_PIXELS = 16;

/** What a browser tells of a scroll. */
export type Wheel = Pick<
  WheelEvent,
  'deltaX' | 'deltaY' | 'deltaMode' | 'ctrlKey' | 'metaKey' | 'shiftKey'
>;

/** How many pixels the unit of a scroll is: a pixel, a line, or a page of `page` pixels. */
const unitOf = ({ deltaMode }: Wheel, page: number) =>
  deltaMode === 1 ? LINE_PIXELS : deltaMode === 2 ? page : 1;

/** Whether a scroll zooms, rather than moves the view. */
export const zooms = ({ ctrlKey, metaKey }: Wheel): boolean => ctrlKey || metaKey;

/** How far a scroll goes, in pixels, over a part of the screen of a size. */
export function wheelScroll(
  wheel: Wheel,
  { width, height }: { readonly width: number; readonly height: number },
): Point {
  const x = wheel.deltaX * unitOf(wheel, width);
  const y = wheel.deltaY * unitOf(wheel, height);
  // Some browsers turn a scroll with Shift sideways themselves, and others leave that to the page.
  return wheel.shiftKey && x === 0 ? { x: y, y: 0 } : { x, y };
}

/** By which factor a scroll that zooms changes the scale, over a part of the screen of a height. */
export function wheelZoom(wheel: Wheel, height: number): number {
  const pixels = wheel.deltaY * unitOf(wheel, height);
  if (!wheel.ctrlKey) {
    return 2 ** (-pixels / ZOOM_PIXELS);
  }
  // Chromium gives a pinch of the fingers by a factor as -100 times its natural logarithm, so that
  // what lies under them stays there.
  return Math.exp(-Math.max(-PINCH_PIXELS, Math.min(PINCH_PIXELS, pixels)) / 100);
}

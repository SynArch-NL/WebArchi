// The details sheet's swipe on a phone (#226): what is a swipe, the finger's speed at its release,
// and where the sheet settles among its heights, folded, expanded, and full (#229).

/// <reference types="node" />
import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import {
  EXPANDED_MOST,
  EXPANDED_SHARE,
  expandedHeight,
  FLICK_SPEED,
  FOLDED_HEIGHT,
  isSwipe,
  settles,
  speedOf,
  SWIPE_SLOP,
} from '../src/touch/sheetSwipe.ts';

describe("the details sheet's swipe", () => {
  it('takes a vertical move of at least the slop for a swipe, and no tap or sideways move', () => {
    expect(isSwipe(0, SWIPE_SLOP)).toBe(true);
    expect(isSwipe(0, -SWIPE_SLOP)).toBe(true);
    expect(isSwipe(2, SWIPE_SLOP - 1)).toBe(false);
    expect(isSwipe(30, 20)).toBe(false);
  });

  it('expands to 60 % of its container, at most 520 pixels', () => {
    expect(expandedHeight(600)).toBe(360);
    expect(expandedHeight(1200)).toBe(520);
  });

  it('measures the speed over the last 100 ms, and none after a rest', () => {
    expect(speedOf([])).toBe(0);
    expect(
      speedOf([
        { y: 500, at: 0 },
        { y: 400, at: 150 },
        { y: 300, at: 200 },
        { y: 200, at: 250 },
      ]),
    ).toBe(-2);
    // Resting before the release: only the places of the rest count.
    expect(
      speedOf([
        { y: 500, at: 0 },
        { y: 200, at: 20 },
        { y: 200, at: 140 },
      ]),
    ).toBe(0);
  });

  it('settles on the nearest height to the one dragged to, unless a flick decides', () => {
    const heights = { folded: FOLDED_HEIGHT, expanded: 460, full: 780 };
    const lower = (FOLDED_HEIGHT + 460) / 2;
    const upper = (460 + 780) / 2;
    expect(settles(lower + 1, heights, 0, 'folded')).toBe('expanded');
    expect(settles(lower - 1, heights, 0, 'expanded')).toBe('folded');
    expect(settles(upper + 1, heights, 0, 'expanded')).toBe('full');
    expect(settles(upper - 1, heights, 0, 'full')).toBe('expanded');
    // Slower than a flick, the nearest height decides.
    expect(settles(FOLDED_HEIGHT + 10, heights, -FLICK_SPEED / 2, 'folded')).toBe('folded');
  });

  it('goes one height from the one it began at on a flick, wherever the finger dragged it', () => {
    const heights = { folded: FOLDED_HEIGHT, expanded: 460, full: 780 };
    // Up from folded expands, as #226 did, also when the finger went past a short body's height.
    expect(settles(FOLDED_HEIGHT + 10, heights, -FLICK_SPEED, 'folded')).toBe('expanded');
    expect(settles(600, { ...heights, expanded: 180 }, -FLICK_SPEED, 'folded')).toBe('expanded');
    // Up from expanded fills (#229); down from full returns to expanded, and from expanded folds.
    expect(settles(470, heights, -FLICK_SPEED, 'expanded')).toBe('full');
    expect(settles(700, heights, FLICK_SPEED, 'full')).toBe('expanded');
    expect(settles(450, heights, FLICK_SPEED, 'expanded')).toBe('folded');
    // Beyond the last height, a flick stays there.
    expect(settles(780, heights, -FLICK_SPEED, 'full')).toBe('full');
    expect(settles(FOLDED_HEIGHT, heights, FLICK_SPEED, 'folded')).toBe('folded');
  });

  it('compares with the expanded height that a short body gives', () => {
    // From full with a body of 200: dragged down to 250, nearer that body's expanded than folded.
    const shortBody = { folded: FOLDED_HEIGHT, expanded: 200, full: 780 };
    expect(settles(250, shortBody, 0, 'full')).toBe('expanded');
    // Dragged up beyond the body to 600, nearer full: it fills the screen.
    expect(settles(600, shortBody, 0, 'expanded')).toBe('full');
  });

  it("holds the heights of the sheet's styles", () => {
    // The file as it is: a test's import of a CSS module gives its class names.
    const css = readFileSync(new URL('../src/touch/Touch.module.css', import.meta.url), 'utf8');
    const rule = (name: string) =>
      new RegExp(`\\.${name} \\{[^}]*max-height: ([^;]+);`).exec(css)?.[1];
    expect(rule('sheet')).toBe(`${String(FOLDED_HEIGHT)}px`);
    expect(rule('sheetOpen')).toBe(
      `min(${String(EXPANDED_SHARE * 100)}%, ${String(EXPANDED_MOST)}px)`,
    );
    // The full sheet: its container, the screen under the bar, whatever its body (#229).
    expect(rule('sheetFull')).toBe('100%');
    // Its own height, not only its most: a declaration of `height` itself, not of `max-height`.
    expect(/\.sheetFull \{[^}]*?[\s{;]height: ([^;]+);/.exec(css)?.[1]).toBe('100%');
    // Over the banner of selecting several, whose place at the stage's top the full sheet takes.
    const layer = (name: string) =>
      Number(new RegExp(`\\.${name} \\{[^}]*?z-index: (\\d+);`).exec(css)?.[1] ?? Number.NaN);
    expect(layer('sheetFull')).toBeGreaterThan(layer('selecting'));
  });
});

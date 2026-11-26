// The details sheet's swipe on a phone (#226): what is a swipe, the finger's speed at its release,
// and where the sheet settles.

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
  openHeightOf,
  settlesOpen,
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

  it('settles on the nearer height, unless a flick decides', () => {
    const expanded = 460;
    const middle = (FOLDED_HEIGHT + expanded) / 2;
    expect(settlesOpen(middle + 1, expanded, 0)).toBe(true);
    expect(settlesOpen(middle - 1, expanded, 0)).toBe(false);
    // A flick up from just above folded expands; one down from just below expanded folds.
    expect(settlesOpen(FOLDED_HEIGHT + 10, expanded, -FLICK_SPEED)).toBe(true);
    expect(settlesOpen(expanded - 10, expanded, FLICK_SPEED)).toBe(false);
    // Slower than a flick, the nearer height decides.
    expect(settlesOpen(FOLDED_HEIGHT + 10, expanded, -FLICK_SPEED / 2)).toBe(false);
  });

  it('compares with the height the sheet had, or reached, as expanded', () => {
    // Expanded with a short body: its own height, so that a short swipe keeps it expanded.
    const open = openHeightOf({
      startedOpen: true,
      from: 200,
      rendered: 200,
      dragged: 300,
      expanded: 468,
    });
    expect(open).toBe(200);
    expect(settlesOpen(200, open, 0)).toBe(true);
    // From folded, a short body stops the sheet below the height dragged to: that is its expanded.
    expect(
      openHeightOf({ startedOpen: false, from: 56, rendered: 180, dragged: 260, expanded: 468 }),
    ).toBe(180);
    // A body taller than the most follows the finger: the most is the expanded height.
    expect(
      openHeightOf({ startedOpen: false, from: 56, rendered: 260, dragged: 260, expanded: 468 }),
    ).toBe(468);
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
  });
});

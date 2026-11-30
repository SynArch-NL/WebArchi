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
  heightsOf,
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

  it('settles on the nearest height, unless a flick decides', () => {
    const heights = { folded: FOLDED_HEIGHT, expanded: 460, full: 780 };
    const lower = (FOLDED_HEIGHT + 460) / 2;
    const upper = (460 + 780) / 2;
    expect(settles(lower + 1, heights, 0)).toBe('expanded');
    expect(settles(lower - 1, heights, 0)).toBe('folded');
    expect(settles(upper + 1, heights, 0)).toBe('full');
    expect(settles(upper - 1, heights, 0)).toBe('expanded');
    // A flick goes to the next height above or below the one the finger dragged the sheet to: up
    // from just above folded expands, as #226 did, and up from just above expanded fills (#229).
    expect(settles(FOLDED_HEIGHT + 10, heights, -FLICK_SPEED)).toBe('expanded');
    expect(settles(460 + 10, heights, -FLICK_SPEED)).toBe('full');
    // Down from just below full goes back to expanded, and from just below expanded folds.
    expect(settles(780 - 10, heights, FLICK_SPEED)).toBe('expanded');
    expect(settles(460 - 10, heights, FLICK_SPEED)).toBe('folded');
    // Beyond the last height, a flick stays there.
    expect(settles(780, heights, -FLICK_SPEED)).toBe('full');
    expect(settles(FOLDED_HEIGHT, heights, FLICK_SPEED)).toBe('folded');
    // Slower than a flick, the nearest height decides.
    expect(settles(FOLDED_HEIGHT + 10, heights, -FLICK_SPEED / 2)).toBe('folded');
  });

  it('compares with the height the sheet had, or reached', () => {
    // Expanded with a short body: its own height, so that a short swipe keeps it expanded.
    const shortBody = heightsOf({
      began: 'expanded',
      from: 200,
      rendered: 200,
      dragged: 300,
      expanded: 468,
      full: 780,
    });
    expect(shortBody.expanded).toBe(200);
    // Full is the container's, whatever the body (#229).
    expect(shortBody.full).toBe(780);
    // Dragged to 300, nearer expanded: it stays expanded.
    expect(settles(300, shortBody, 0)).toBe('expanded');
    // Dragged on to 600, beyond the body, nearer full: it fills the screen.
    expect(settles(600, shortBody, 0)).toBe('full');
    // From folded, a short body stops the sheet below the height dragged to: that is its expanded.
    expect(
      heightsOf({
        began: 'folded',
        from: 56,
        rendered: 180,
        dragged: 260,
        expanded: 468,
        full: 780,
      }).expanded,
    ).toBe(180);
    // A body taller than the most follows the finger: the most is the expanded height, and the
    // container's the full one.
    expect(
      heightsOf({
        began: 'folded',
        from: 56,
        rendered: 260,
        dragged: 260,
        expanded: 468,
        full: 780,
      }),
    ).toEqual({ folded: FOLDED_HEIGHT, expanded: 468, full: 780 });
    // From full, its own height.
    expect(
      heightsOf({
        began: 'full',
        from: 780,
        rendered: 600,
        dragged: 600,
        expanded: 468,
        full: 780,
      }),
    ).toEqual({ folded: FOLDED_HEIGHT, expanded: 468, full: 780 });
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
    expect(/\.sheetFull \{[^}]*\bheight: ([^;]+);/.exec(css)?.[1]).toBe('100%');
  });
});

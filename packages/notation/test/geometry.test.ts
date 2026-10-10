import { describe, expect, it } from 'vitest';

import {
  absoluteBounds,
  bendpointAt,
  bendpointPositions,
  centre,
  containsBounds,
  relativeBounds,
} from '../src/index.ts';

const bounds = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });

describe('absolute and relative bounds (DiagramModelUtilsTests)', () => {
  it('adds the offsets of every parent (getAbsoluteBounds)', () => {
    const dmo1 = bounds(10, 15, 500, 500);
    const dmo2 = bounds(10, 15, 400, 400);
    const dmo3 = bounds(10, 15, 300, 300);
    expect(absoluteBounds(dmo1, [])).toEqual(bounds(10, 15, 500, 500));
    expect(absoluteBounds(dmo2, [dmo1])).toEqual(bounds(20, 30, 400, 400));
    expect(absoluteBounds(dmo3, [dmo2, dmo1])).toEqual(bounds(30, 45, 300, 300));
  });

  it('subtracts the offsets of the parent and its parents (getRelativeBounds)', () => {
    const dmo1 = bounds(10, 10, 200, 200);
    const dmo2 = relativeBounds(bounds(50, 60, 100, 100), [dmo1]);
    expect(dmo2).toMatchObject({ x: 40, y: 50 });
    const dmo3 = relativeBounds(bounds(90, 75, 500, 500), [dmo2, dmo1]);
    expect(dmo3).toMatchObject({ x: 40, y: 15 });
  });

  it('tells whether outer bounds contain inner bounds (outerBoundsContainsInnerBounds)', () => {
    const outer = bounds(0, 0, 100, 100);
    expect(containsBounds(outer, bounds(0, 0, 100, 100))).toBe(true);
    expect(containsBounds(outer, bounds(10, 10, 100, 100))).toBe(false);
    expect(containsBounds(outer, bounds(10, 10, 90, 90))).toBe(true);
    expect(containsBounds(outer, bounds(-10, -10, 90, 90))).toBe(false);
    expect(containsBounds(outer, bounds(-0, 0, 101, 100))).toBe(false);
  });
});

describe("the bendpoint formula with Java's integer arithmetic", () => {
  it('takes the centre with integer division, which truncates', () => {
    expect(centre(bounds(0, 0, 121, 55))).toEqual({ x: 60, y: 27 });
    expect(centre(bounds(10, 10, -1, -1))).toEqual({ x: 10, y: 10 });
  });

  it('weights bendpoint i of n by i / (n + 1) between the source and the target', () => {
    const source = bounds(0, 0, 100, 50);
    const target = bounds(400, 200, 100, 50);
    // Source centre (50, 25), target centre (450, 225); the offsets lead to (250, 25).
    const points = bendpointPositions(source, target, [
      { startX: 200, startY: 0, endX: -200, endY: -200 },
    ]);
    expect(points).toEqual([{ x: 250, y: 25 }]);
  });

  it('truncates the weighted sum towards zero, also below zero', () => {
    const source = bounds(-30, -30, 10, 10);
    const target = bounds(0, 0, 10, 10);
    // Two bendpoints: weights 1/3 and 2/3. The first is (-25 + 3) * 2/3 + (5 - 26) * 1/3.
    const [first] = bendpointPositions(source, target, [
      { startX: 3, startY: 3, endX: -26, endY: -26 },
      { startX: 0, startY: 0, endX: 0, endY: 0 },
    ]);
    const exact = (-25 + 3) * (1 - 1 / 3) + (5 - 26) * (1 / 3);
    expect(exact).toBeCloseTo(-21.667, 3);
    expect(first).toEqual({ x: -21, y: -21 });
  });

  it('places a single bendpoint back where it was made', () => {
    const source = bounds(10, 10, 121, 55);
    const target = bounds(300, 400, 120, 57);
    const bendpoint = bendpointAt(source, target, { x: 170, y: 333 });
    expect(bendpoint).toEqual({ startX: 100, startY: 296, endX: -190, endY: -95 });
    expect(bendpointPositions(source, target, [bendpoint])).toEqual([{ x: 170, y: 333 }]);
  });

  it("keeps Archi's floating point error, without correcting it", () => {
    const source = bounds(0, 0, 20, 20);
    const target = bounds(0, 0, 20, 20);
    // The second of two bendpoints, weight 2/3: (10 - 70) * (1/3) + (10 + 23) * (2/3) is 2
    // exactly, but 1.9999999999999964 in doubles, which Java's (int) makes 1.
    const second = { startX: -70, startY: 0, endX: 23, endY: 0 };
    expect((10 - 70) * (1 - 2 / 3) + (10 + 23) * (2 / 3)).toBeLessThan(2);
    const [, point] = bendpointPositions(source, target, [second, second]);
    expect(point).toEqual({ x: 1, y: 10 });
  });
});

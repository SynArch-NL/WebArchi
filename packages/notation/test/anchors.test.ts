import { describe, expect, it } from 'vitest';

import {
  chopboxAnchor,
  connectionPoints,
  ellipseAnchor,
  lineAnchor,
  midpoint,
  orthogonalAnchor,
} from '../src/index.ts';

const bounds = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });

describe("Archi's orthogonal anchor", () => {
  const box = bounds(100, 100, 120, 60);

  it('meets a rectangle straight on each side, at the height or width of the reference', () => {
    const anchor = orthogonalAnchor(box);
    expect(anchor.reference).toEqual({ x: 160, y: 130 });
    expect(anchor.location({ x: 0, y: 120 })).toEqual({ x: 100, y: 120 });
    expect(anchor.location({ x: 400, y: 150 })).toEqual({ x: 220, y: 150 });
    expect(anchor.location({ x: 130, y: 0 })).toEqual({ x: 130, y: 100 });
    expect(anchor.location({ x: 190, y: 500 })).toEqual({ x: 190, y: 160 });
  });

  it('meets a rectangle at the corner for a reference beyond two sides', () => {
    const anchor = orthogonalAnchor(box);
    expect(anchor.location({ x: 0, y: 0 })).toEqual({ x: 100, y: 100 });
    expect(anchor.location({ x: 500, y: 500 })).toEqual({ x: 220, y: 160 });
  });

  it('meets a rounded corner on its arc', () => {
    // A corner of 20 by 20: the arc of the top left corner is a circle of radius 10 around
    // (110, 110). At 45 degrees that is 7 pixels from its centre on each axis (integers).
    const anchor = orthogonalAnchor(box, { width: 20, height: 20 });
    expect(anchor.location({ x: 0, y: 0 })).toEqual({ x: 103, y: 103 });
    // Above the corner, at x = 102: the arc lies 6 above the circle's centre, but Archi computes
    // sin(acos(0.8)) * 10 as 5.999999999999999, which (int) makes 5; the port keeps that.
    expect(Math.sin(Math.acos(0.8)) * 10).toBeLessThan(6);
    expect(anchor.location({ x: 102, y: 0 })).toEqual({ x: 102, y: 105 });
    // Left of the corner, at y = 102: the arc lies 6 left of the circle's centre.
    expect(anchor.location({ x: 0, y: 102 })).toEqual({ x: 104, y: 102 });
  });

  it('aims at the middle of the overlap when it aims at the centre of the remote figure', () => {
    // The remote figure lies below, overlapping 160..220 on the x axis: the connection becomes
    // vertical at the middle of that overlap.
    const remote = bounds(160, 300, 120, 60);
    const anchor = orthogonalAnchor(box, undefined, remote);
    expect(anchor.location({ x: 220, y: 330 })).toEqual({ x: 190, y: 160 });
    // Aiming elsewhere (at a bendpoint), it keeps the bendpoint as its reference.
    expect(anchor.location({ x: 130, y: 330 })).toEqual({ x: 130, y: 160 });
  });

  it('moves a reference inside the figure to the nearest edges', () => {
    const anchor = orthogonalAnchor(box);
    expect(anchor.location({ x: 150, y: 140 })).toEqual({ x: 100, y: 160 });
    expect(anchor.location({ x: 160, y: 130 })).toEqual({ x: 160, y: 130 });
  });
});

describe('the chopbox and ellipse anchors', () => {
  it('meet the border on the line from the centre to the reference', () => {
    const chopbox = chopboxAnchor(bounds(0, 0, 100, 50));
    expect(chopbox.location({ x: 200, y: 25 })).toEqual({ x: 100, y: 25 });
    expect(chopbox.location({ x: 50, y: 200 })).toEqual({ x: 50, y: 50 });
    expect(chopbox.location({ x: 150, y: 75 })).toEqual({ x: 100, y: 50 });
    const ellipse = ellipseAnchor(bounds(0, 0, 100, 100));
    expect(ellipse.location({ x: 200, y: 50 })).toEqual({ x: 100, y: 50 });
    expect(ellipse.location({ x: 150, y: 150 })).toEqual({ x: 85, y: 85 });
  });
});

describe("Archi's anchor on a connection", () => {
  it('lies at the middle point, or between the two middle points', () => {
    expect(
      midpoint([
        { x: 0, y: 0 },
        { x: 11, y: 21 },
      ]),
    ).toEqual({ x: 5, y: 10 });
    expect(
      midpoint([
        { x: 0, y: 0 },
        { x: 40, y: 0 },
        { x: 40, y: 90 },
      ]),
    ).toEqual({ x: 40, y: 0 });
    expect(
      midpoint([
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 30 },
        { x: 50, y: 30 },
      ]),
    ).toEqual({ x: 10, y: 15 });
    expect(
      lineAnchor([
        { x: 0, y: 0 },
        { x: 10, y: 10 },
      ]).location({ x: 99, y: 99 }),
    ).toEqual({
      x: 5,
      y: 5,
    });
  });
});

describe('the points of a connection along its bendpoints', () => {
  const source = orthogonalAnchor(bounds(0, 0, 100, 50), undefined, bounds(300, 200, 100, 50));
  const target = orthogonalAnchor(bounds(300, 200, 100, 50), undefined, bounds(0, 0, 100, 50));

  it('aims each end at the nearest bendpoint', () => {
    expect(connectionPoints(source, target, [{ x: 350, y: 25 }])).toEqual([
      { x: 100, y: 25 },
      { x: 350, y: 25 },
      { x: 350, y: 200 },
    ]);
  });

  it('aims each end at the other without bendpoints', () => {
    // No overlap on either axis: each end aims at the other's centre, past the corner.
    expect(connectionPoints(source, target, [])).toEqual([
      { x: 100, y: 50 },
      { x: 300, y: 200 },
    ]);
  });
});

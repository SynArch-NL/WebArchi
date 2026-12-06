import { describe, expect, it } from 'vitest';

import {
  APPROXIMATE_MEASURE,
  buildScene,
  routerOf,
  type SceneConcept,
  type ViewNode,
} from '../src/index.ts';
import { manhattanPoints, sideOf } from '../src/manhattan.ts';

const at = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });

/** Each segment of a route is horizontal or vertical. */
function expectManhattan(points: readonly { x: number; y: number }[]) {
  for (let index = 1; index < points.length; index += 1) {
    const a = points[index - 1];
    const b = points[index];
    expect(a?.x === b?.x || a?.y === b?.y, JSON.stringify(points)).toBe(true);
  }
}

describe('Manhattan routing', () => {
  it('knows the side of a box that a point lies on, the top or bottom at a corner', () => {
    const box = at(24, 24, 160, 80);
    expect(sideOf(box, { x: 184, y: 104 })).toBe('bottom');
    expect(sideOf(box, { x: 24, y: 24 })).toBe('top');
    expect(sideOf(box, { x: 24, y: 60 })).toBe('left');
    expect(sideOf(box, { x: 184, y: 60 })).toBe('right');
  });

  it('crosses the middle, on an even row, between sides that face each other', () => {
    // The composition of the Manhattan view of the kitchen sink: from the corner of the web
    // server down, across, and down into the corner of the system software.
    const points = manhattanPoints(at(24, 24, 160, 80), { x: 184, y: 104 }, at(300, 160, 120, 55), {
      x: 300,
      y: 160,
    });
    expect(points).toEqual([
      { x: 184, y: 104 },
      { x: 184, y: 132 },
      { x: 300, y: 132 },
      { x: 300, y: 160 },
    ]);
    // An odd middle lies on the even row above it, as the serving of the same view: 337 to 336.
    expect(
      manhattanPoints(at(24, 260, 120, 55), { x: 144, y: 315 }, at(300, 360, 120, 55), {
        x: 300,
        y: 360,
      })[1],
    ).toEqual({ x: 144, y: 336 });
  });

  it('turns once when the sides are at right angles and the end lies ahead', () => {
    const points = manhattanPoints(at(0, 0, 100, 50), { x: 100, y: 25 }, at(200, 100, 100, 50), {
      x: 250,
      y: 100,
    });
    expect(points).toEqual([
      { x: 100, y: 25 },
      { x: 250, y: 25 },
      { x: 250, y: 100 },
    ]);
  });

  it('goes around with a clearance of 10 when the sides face the same way or away', () => {
    // Both on their right sides: out beyond the farther one, and back.
    const same = manhattanPoints(at(0, 0, 100, 50), { x: 100, y: 25 }, at(0, 100, 150, 50), {
      x: 150,
      y: 125,
    });
    expectManhattan(same);
    expect(Math.max(...same.map((point) => point.x))).toBe(160);
    // The source's right side faces away from a target on its left, entered from its left.
    const away = manhattanPoints(at(200, 0, 100, 50), { x: 300, y: 25 }, at(0, 100, 100, 50), {
      x: 0,
      y: 125,
    });
    expectManhattan(away);
    expect(away[1]).toEqual({ x: 310, y: 25 });
    expect(away.at(-2)).toEqual({ x: -10, y: 125 });
  });

  it('routes the connections between objects of a Manhattan view, and keeps bendpoints otherwise', () => {
    const concepts: ReadonlyMap<string, SceneConcept> = new Map([
      ['node', { type: 'Node', name: 'Web server' }],
      ['software', { type: 'SystemSoftware', name: 'System Software' }],
      ['composed', { type: 'CompositionRelationship', name: '' }],
    ]);
    const element = (id: string, bounds: ReturnType<typeof at>, extra: Partial<ViewNode> = {}) => ({
      eClass: 'DiagramModelArchimateObject',
      id,
      archimateElement: id,
      bounds,
      ...extra,
    });
    const view = (connectionRouterType: number) => ({
      id: 'v',
      eClass: 'ArchimateDiagramModel',
      connectionRouterType,
      children: [
        element('node', at(24, 24, 160, 80), {
          sourceConnections: [
            {
              eClass: 'DiagramModelArchimateConnection',
              id: 'c',
              source: 'node',
              target: 'software',
              archimateRelationship: 'composed',
              bendpoints: [{ startX: 200, startY: 0, endX: 200, endY: 0 }],
            },
          ],
        }),
        element('software', at(300, 160, 120, 55)),
      ],
    });
    const manhattan = buildScene(view(2), concepts, APPROXIMATE_MEASURE);
    expect(manhattan.router).toBe('manhattan');
    expect(manhattan.connections[0]?.points).toHaveLength(4);
    expectManhattan(manhattan.connections[0]?.points ?? []);
    const manual = buildScene(view(0), concepts, APPROXIMATE_MEASURE);
    expect(manual.router).toBe('bendpoint');
    expect(manual.connections[0]?.points).toHaveLength(3);
    expect(routerOf({ id: 'v', connectionRouterType: 1 })).toBe('bendpoint');
  });
});

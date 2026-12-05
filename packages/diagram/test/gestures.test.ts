// The rules of the gestures, each with its numbers written out (issue #293): the snapping of a
// resize to the grid from every side, the clamp of a resize to the container, the alignment
// guides on both axes, what lies under the pointer at an object's edges and on a hidden
// connection, and which handle resizes which side. Before these tests, a change to any of them
// passed every unit test.

import { describe, expect, it } from 'vitest';

import {
  APPROXIMATE_MEASURE,
  buildScene,
  type Bounds,
  type SceneConcept,
  type ViewNode,
} from '@webarchi/notation';

import {
  connectionAt,
  gridResize,
  guideMove,
  handleAt,
  handlePositions,
  objectAt,
  resizedBounds,
  RESIZE_DIRECTIONS,
  withinContainer,
  type Guide,
  type ResizeDirection,
} from '../src/index.ts';

const at = (x: number, y: number, width: number, height: number): Bounds => ({
  x,
  y,
  width,
  height,
});

describe('a resize snapped to the grid', () => {
  // A grid of 12. The box runs from 7 to 107 and from 5 to 55: its left edge snaps to 12, its
  // right edge to 108, its top to 0, and its bottom to 60. Only the dragged edges move.
  const box = at(7, 5, 100, 50);
  const cases: readonly (readonly [ResizeDirection, Bounds])[] = [
    ['e', at(7, 5, 101, 50)],
    ['s', at(7, 5, 100, 55)],
    ['w', at(12, 5, 95, 50)],
    ['n', at(7, 0, 100, 55)],
    ['ne', at(7, 0, 101, 55)],
    ['se', at(7, 5, 101, 55)],
    ['sw', at(12, 5, 95, 55)],
    ['nw', at(12, 0, 95, 55)],
  ];
  it.each(cases)('moves the dragged edges of a resize by %s to the grid', (direction, expected) => {
    expect(gridResize(box, direction, 12)).toEqual(expected);
  });

  it('covers every direction', () => {
    expect(cases.map(([direction]) => direction).sort()).toEqual([...RESIZE_DIRECTIONS].sort());
  });

  // A grid of 100 and a box of 13 from 95 to 108: every edge snaps to 100, which would leave a
  // width of 5 (by e or s) or of 8 (by w or n); the box keeps the smallest size, 10, instead.
  const small = at(95, 95, 13, 13);
  const smallest: readonly (readonly [ResizeDirection, Bounds])[] = [
    ['e', at(95, 95, 10, 13)],
    ['s', at(95, 95, 13, 10)],
    ['w', at(98, 95, 10, 13)],
    ['n', at(95, 98, 13, 10)],
    ['se', at(95, 95, 10, 10)],
    ['nw', at(98, 98, 10, 10)],
  ];
  it.each(smallest)('leaves the smallest size on a resize by %s', (direction, expected) => {
    expect(gridResize(small, direction, 100)).toEqual(expected);
  });

  // An edge half-way between two grid lines snaps up, as Java's Math.round rounds a half: 102 and
  // 54 on a grid of 12 go to 108 and 60, 6 and 18 to 12 and 24.
  it('snaps an edge half-way between two grid lines up', () => {
    expect(gridResize(at(0, 0, 102, 54), 'se', 12)).toEqual(at(0, 0, 108, 60));
    expect(gridResize(at(6, 18, 90, 30), 'nw', 12)).toEqual(at(12, 24, 84, 24));
  });
});

describe('a drag of a handle', () => {
  // The handle moves 30 right and 20 down; a box of 100 by 50 at (200, 100).
  const box = at(200, 100, 100, 50);
  const cases: readonly (readonly [ResizeDirection, Bounds])[] = [
    ['e', at(200, 100, 130, 50)],
    ['s', at(200, 100, 100, 70)],
    ['w', at(230, 100, 70, 50)],
    ['n', at(200, 120, 100, 30)],
    ['ne', at(200, 120, 130, 30)],
    ['se', at(200, 100, 130, 70)],
    ['sw', at(230, 100, 70, 70)],
    ['nw', at(230, 120, 70, 30)],
  ];
  it.each(cases)('resizes by %s', (direction, expected) => {
    expect(resizedBounds(box, direction, 30, 20)).toEqual(expected);
  });

  it('stops at the smallest size, with the opposite edge in place', () => {
    expect(resizedBounds(box, 'e', -500, 0)).toEqual(at(200, 100, 10, 50));
    expect(resizedBounds(box, 's', 0, -500)).toEqual(at(200, 100, 100, 10));
    expect(resizedBounds(box, 'w', 500, 0)).toEqual(at(290, 100, 10, 50));
    expect(resizedBounds(box, 'n', 0, 500)).toEqual(at(200, 140, 100, 10));
  });
});

const CONCEPTS: ReadonlyMap<string, SceneConcept> = new Map([
  ['actor', { type: 'BusinessActor', name: 'Customer' }],
  ['role', { type: 'BusinessRole', name: 'Insurant' }],
  ['assigned', { type: 'AssignmentRelationship', name: '' }],
]);

const element = (
  id: string,
  archimateElement: string,
  bounds: Bounds,
  extra: Partial<ViewNode> = {},
): ViewNode => ({ eClass: 'DiagramModelArchimateObject', id, archimateElement, bounds, ...extra });

// An actor at (100, 100), 300 by 200, holds a role at (150, 150) absolute; a second role lies
// to the right at (500, 40), 120 by 55, and the actor is assigned to it. A second actor at
// (700, 300), whose left and top differ, holds a role at (720, 320) absolute, so that a clamp
// that mixes up the axes does not pass.
const scene = buildScene(
  {
    id: 'v',
    children: [
      element('a', 'actor', at(100, 100, 300, 200), {
        children: [element('r', 'role', at(50, 50, 120, 55))],
        sourceConnections: [
          {
            eClass: 'DiagramModelArchimateConnection',
            id: 'c1',
            source: 'a',
            target: 'r2',
            archimateRelationship: 'assigned',
          },
        ],
      }),
      element('r2', 'role', at(500, 40, 120, 55)),
      element('b', 'actor', at(700, 300, 200, 150), {
        children: [element('q', 'role', at(20, 20, 100, 50))],
      }),
    ],
  },
  CONCEPTS,
  APPROXIMATE_MEASURE,
);

describe('a resize kept within the container', () => {
  const cases: readonly (readonly [string, string, Bounds, Bounds])[] = [
    ['inside the container, as it is', 'r', at(150, 150, 120, 55), at(150, 150, 120, 55)],
    [
      'left of the container, cut at its left edge',
      'r',
      at(80, 150, 100, 50),
      at(100, 150, 80, 50),
    ],
    ['above the container, cut at its top', 'r', at(150, 70, 100, 50), at(150, 100, 100, 20)],
    ['past its corner, cut on both axes', 'r', at(80, 70, 100, 50), at(100, 100, 80, 20)],
    ['at the container’s own corner, as it is', 'r', at(100, 100, 50, 50), at(100, 100, 50, 50)],
    [
      'past the right and the bottom, as it is',
      'r',
      at(350, 250, 200, 200),
      at(350, 250, 200, 200),
    ],
    [
      'left of a container whose left and top differ',
      'q',
      at(680, 320, 100, 50),
      at(700, 320, 80, 50),
    ],
    [
      'above a container whose left and top differ',
      'q',
      at(720, 280, 100, 50),
      at(720, 300, 100, 30),
    ],
    [
      'of an object without a container, as it is',
      'r2',
      at(-50, -60, 100, 50),
      at(-50, -60, 100, 50),
    ],
    [
      'of an object the scene lacks, as it is',
      'none',
      at(-50, -60, 100, 50),
      at(-50, -60, 100, 50),
    ],
  ];
  it.each(cases)('keeps bounds %s', (_name, id, bounds, expected) => {
    expect(withinContainer(scene, id, bounds)).toEqual(expected);
  });
});

describe('a move snapped to the alignment guides', () => {
  // The moved box, 100 by 50 at the origin, has its edges and centre at x 0, 50, 100 and at
  // y 0, 25, 50. The other box has them at x 300, 340, 380 and at y 200, 220, 240. Threshold 5.
  const moved = at(0, 0, 100, 50);
  const others = [at(300, 200, 80, 40)];
  const x = (value: number): Guide => ({ axis: 'x', at: value });
  const y = (value: number): Guide => ({ axis: 'y', at: value });
  const cases: readonly (readonly [string, number, number, number, number, readonly Guide[]])[] = [
    // name, dx, dy, snapped dx, snapped dy, guides
    ['the left edge to a left edge', 297, 0, 300, 0, [x(300)]],
    ['the centre to a centre, across', 292, 0, 290, 0, [x(340)]],
    ['the right edge to a right edge', 283, 0, 280, 0, [x(380)]],
    ['the right edge to a left edge', 198, 0, 200, 0, [x(300)]],
    ['the top to a top', 0, 203, 0, 200, [y(200)]],
    // The centre is 1 from the other's centre and the top 4 from its top: the nearest wins.
    ['the centre to a centre, down', 0, 196, 0, 195, [y(220)]],
    ['the bottom to a bottom', 0, 192, 0, 190, [y(240)]],
    ['the bottom to a top', 0, 147, 0, 150, [y(200)]],
    // A centre snaps to an edge and an edge to a centre, as the code does now: every edge and the
    // centre of the moved box against every edge and the centre of the other.
    ['the centre to a left edge', 248, 0, 250, 0, [x(300)]],
    ['the left edge to a centre', 338, 0, 340, 0, [x(340)]],
    // The left edge is 5 from the other's left edge and the centre 5 from its centre: of two
    // equally near, the one found first wins, the other's left edge before its centre.
    ['of two equally near, the first of the other box', 295, 0, 300, 0, [x(300)]],
    ['both axes at once', 297, 203, 300, 200, [x(300), y(200)]],
    ['an edge at the threshold', 195, 0, 200, 0, [x(300)]],
    ['no edge beyond the threshold, across', 194, 0, 194, 0, []],
    ['no edge beyond the threshold, down', 0, 144, 0, 144, []],
    ['nothing far from every edge', 260, 100, 260, 100, []],
  ];
  it.each(cases)('snaps %s', (_name, dx, dy, snappedDx, snappedDy, guides) => {
    expect(guideMove(moved, dx, dy, others, 5)).toEqual({ dx: snappedDx, dy: snappedDy, guides });
  });

  it('snaps to nothing without other objects', () => {
    expect(guideMove(moved, 297, 203, [], 5)).toEqual({ dx: 297, dy: 203, guides: [] });
  });

  // A moved box away from the origin, 100 by 50 at (40, 30), and two other boxes: the snap
  // counts from where the box starts, on each axis, and looks at every other box.
  const placed = at(40, 30, 100, 50);
  const two = [at(300, 200, 80, 40), at(600, 500, 60, 30)];
  const placedCases: readonly (readonly [
    string,
    number,
    number,
    number,
    number,
    readonly Guide[],
  ])[] = [
    ['the left edge to the first box, from its place', 257, 0, 260, 0, [x(300)]],
    ['the top to the first box, from its place', 0, 173, 0, 170, [y(200)]],
    ['the left edge to the second box', 558, 0, 560, 0, [x(600)]],
    ['the top to the second box', 0, 468, 0, 470, [y(500)]],
  ];
  it.each(placedCases)(
    'snaps a box away from the origin: %s',
    (_name, dx, dy, snappedDx, snappedDy, guides) => {
      expect(guideMove(placed, dx, dy, two, 5)).toEqual({ dx: snappedDx, dy: snappedDy, guides });
    },
  );
});

describe('what lies under the pointer, at the edges', () => {
  // The second role spans x 500 to 620 and y 40 to 95: its left and top edges are part of it,
  // its right and bottom edges are not.
  const cases: readonly (readonly [string, number, number, string | undefined])[] = [
    ['its top left corner', 500, 40, 'r2'],
    ['the last pixel inside its bottom right corner', 619, 94, 'r2'],
    ['its right edge', 620, 60, undefined],
    ['its bottom edge', 560, 95, undefined],
    ['a pixel left of it', 499, 60, undefined],
    ['a pixel above it', 560, 39, undefined],
    // The actor ends at x 400 and y 300; the role in it starts at (150, 150).
    ['the nested object’s corner', 150, 150, 'r'],
    ['the container beside the nested object', 149, 150, 'a'],
    ['the container’s last pixel', 399, 299, 'a'],
    ['the container’s right edge', 400, 200, undefined],
  ];
  it.each(cases)('finds the object at %s', (_name, px, py, id) => {
    expect(objectAt(scene, { x: px, y: py })?.id).toBe(id);
  });

  it('finds a connection up to 4 from its line, and never a hidden one', () => {
    const line = scene.connections[0]?.points ?? [];
    // The connection leaves the actor's right edge and arrives at the role's left edge.
    expect(line[0]?.x).toBe(400);
    expect(line.at(-1)?.x).toBe(500);
    const [from, to] = [line[0] ?? { x: 0, y: 0 }, line.at(-1) ?? { x: 0, y: 0 }];
    const middle = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
    // Straight above the middle of a line that slopes by (to.y - from.y) over 100: the distance
    // to the line is at most the distance straight up.
    expect(connectionAt(scene, middle)?.id).toBe('c1');
    expect(connectionAt(scene, { x: middle.x, y: middle.y - 3 })?.id).toBe('c1');
    expect(connectionAt(scene, { x: middle.x, y: middle.y - 30 })).toBeUndefined();
    // Beyond an end, the distance is to the end itself.
    expect(connectionAt(scene, { x: from.x - 4, y: from.y })?.id).toBe('c1');
    expect(connectionAt(scene, { x: from.x - 5, y: from.y })).toBeUndefined();
    expect(connectionAt(scene, { x: from.x - 5, y: from.y }, 5)?.id).toBe('c1');
    const hidden = {
      ...scene,
      connections: scene.connections.map((each) => ({ ...each, hidden: true })),
    };
    expect(connectionAt(hidden, middle)).toBeUndefined();
    expect(connectionAt(hidden, from)).toBeUndefined();
  });
});

describe('the handles of a selected object', () => {
  // The second role: x 500 to 620 (middle 560), y 40 to 95 (middle 67.5).
  const selection = { ids: ['r2'], primary: 'r2' };
  const cases: readonly (readonly [ResizeDirection, number, number])[] = [
    ['nw', 500, 40],
    ['n', 560, 40],
    ['ne', 620, 40],
    ['e', 620, 67.5],
    ['se', 620, 95],
    ['s', 560, 95],
    ['sw', 500, 95],
    ['w', 500, 67.5],
  ];
  it.each(cases)('has the handle %s at its place', (direction, px, py) => {
    expect(handleAt(scene, selection, { x: px, y: py }, 3)).toEqual({ id: 'r2', direction });
    // The handle's place is the one that `handlePositions` gives for the direction.
    const index = RESIZE_DIRECTIONS.indexOf(direction);
    expect(handlePositions(at(500, 40, 120, 55))[index]).toEqual({ x: px, y: py });
  });

  it('has no handle away from them, and none on an object that is not selected', () => {
    expect(handleAt(scene, selection, { x: 530, y: 40 }, 3)).toBeUndefined();
    expect(handleAt(scene, selection, { x: 504, y: 40 }, 3)).toBeUndefined();
    expect(handleAt(scene, selection, { x: 503, y: 40 }, 3)?.direction).toBe('nw');
    expect(handleAt(scene, { ids: ['a'], primary: 'a' }, { x: 500, y: 40 }, 3)).toBeUndefined();
  });
});

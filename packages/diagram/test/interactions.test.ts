import { describe, expect, it } from 'vitest';

import {
  APPROXIMATE_MEASURE,
  buildScene,
  withBendpoints,
  type SceneConcept,
  type ViewNode,
} from '@webarchi/notation';

import {
  bendpointHandleAt,
  bendpointHandles,
  connectTo,
  connectionAt,
  dragTo,
  endHandleAt,
  fitViewport,
  objectAt,
  startConnect,
  startDrag,
  toModel,
  toScreen,
  type ConnectRules,
  NO_SELECTION,
  snappedPoint,
  straightens,
} from '../src/index.ts';

const at = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });

const CONCEPTS: ReadonlyMap<string, SceneConcept> = new Map([
  ['actor', { type: 'BusinessActor', name: 'Customer' }],
  ['role', { type: 'BusinessRole', name: 'Insurant' }],
  ['service', { type: 'BusinessService', name: 'Claims' }],
  ['assigned', { type: 'AssignmentRelationship', name: '' }],
]);

function element(
  id: string,
  archimateElement: string,
  bounds: ReturnType<typeof at>,
  extra: Partial<ViewNode> = {},
): ViewNode {
  return { eClass: 'DiagramModelArchimateObject', id, archimateElement, bounds, ...extra };
}

// The actor holds the role; a service lies below. The actor is assigned to a second role.
const scene = buildScene(
  {
    id: 'v',
    children: [
      element('a', 'actor', at(0, 0, 300, 200), {
        children: [element('r', 'role', at(20, 40, 120, 55))],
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
      element('s', 'service', at(500, 300, 120, 55)),
    ],
  },
  CONCEPTS,
  APPROXIMATE_MEASURE,
);

function defined<T>(value: T | undefined): T {
  if (value === undefined) {
    throw new Error('Expected a value');
  }
  return value;
}

// Connections start at the service, and end at the second role or the actor's connection.
const rules: ConnectRules = {
  canStart: (id) => id === 's',
  canConnect: (_source, target) => target === 'r2' || target === 'c1',
};

describe('what lies under the pointer', () => {
  it('finds the topmost object: a nested object before its parent', () => {
    expect(objectAt(scene, { x: 30, y: 50 })?.id).toBe('r');
    expect(objectAt(scene, { x: 200, y: 150 })?.id).toBe('a');
    expect(objectAt(scene, { x: 450, y: 10 })).toBeUndefined();
  });

  it('finds a connection within a few pixels of its line', () => {
    // c1 runs from the actor (right edge, x 300) to the second role (x 500) at y 67.
    expect(connectionAt(scene, { x: 400, y: 70 })?.id).toBe('c1');
    expect(connectionAt(scene, { x: 400, y: 80 })).toBeUndefined();
  });
});

describe('dragging an object', () => {
  it('moves it in whole pixels with what is nested in it, from where the drag started', () => {
    const drag = startDrag(scene, { x: 200, y: 150 });
    expect(drag?.objectId).toBe('a');
    const moved = dragTo(defined(drag), { x: 210.4, y: 179.6 });
    const bounds = new Map(moved.objects.map((object) => [object.id, object.bounds]));
    expect(bounds.get('a')).toEqual(at(10, 30, 300, 200));
    expect(bounds.get('r')).toEqual(at(30, 70, 120, 55));
    // Each step moves from the start, not from the previous step.
    const back = dragTo(defined(drag), { x: 200, y: 150 });
    expect(back.objects.find((object) => object.id === 'a')?.bounds).toEqual(at(0, 0, 300, 200));
    // The connection follows.
    expect(moved.connections[0]?.points).not.toEqual(scene.connections[0]?.points);
  });

  it('does not start on the background', () => {
    expect(startDrag(scene, { x: 450, y: 10 })).toBeUndefined();
  });
});

describe('drawing a connection', () => {
  it('starts where the rules let it, and follows the pointer to a component', () => {
    expect(startConnect(scene, { x: 560, y: 320 }, rules)).toMatchObject({
      sourceId: 's',
      from: { x: 560, y: 327 },
    });
    // The rules do not start at the actor.
    expect(startConnect(scene, { x: 200, y: 150 }, rules)).toBeUndefined();
    // Nothing starts on the background.
    expect(startConnect(scene, { x: 450, y: 500 }, rules)).toBeUndefined();
    const connect = defined(startConnect(scene, { x: 560, y: 320 }, rules));
    const over = connectTo(connect, scene, { x: 560, y: 60 }, rules);
    expect(over).toMatchObject({ targetId: 'r2', allowed: true });
    expect(connectTo(connect, scene, { x: 450, y: 500 }, rules)).toMatchObject({
      allowed: false,
    });
    expect(connectTo(connect, scene, { x: 450, y: 500 }, rules).targetId).toBeUndefined();
  });

  it('ends on a connection, which lies on top, where the rules allow it', () => {
    const connect = defined(startConnect(scene, { x: 560, y: 320 }, rules));
    expect(connectTo(connect, scene, { x: 400, y: 67 }, rules)).toMatchObject({
      targetId: 'c1',
      allowed: true,
    });
    // An object the rules do not allow.
    expect(connectTo(connect, scene, { x: 60, y: 60 }, rules)).toMatchObject({
      targetId: 'r',
      allowed: false,
    });
  });

  it('starts at a connection, from its middle', () => {
    expect(
      startConnect(scene, { x: 400, y: 67 }, { ...rules, canStart: () => true }),
    ).toMatchObject({ sourceId: 'c1', from: { x: 400, y: 67 } });
  });
});

describe('the viewport', () => {
  it('converts between screen and model', () => {
    const viewport = { x: 100, y: 50, k: 2 };
    expect(toModel(viewport, { x: 300, y: 250 })).toEqual({ x: 100, y: 100 });
    expect(toScreen(viewport, { x: 100, y: 100 })).toEqual({ x: 300, y: 250 });
  });

  it('fits a view with a margin, at most at 100%', () => {
    expect(fitViewport(at(0, 0, 400, 200), 1000, 1000)).toEqual({ x: 20, y: 20, k: 1 });
    expect(fitViewport(at(100, 0, 1000, 500), 540, 540)).toEqual({ x: -30, y: 20, k: 0.5 });
    expect(fitViewport(at(0, 0, 0, 0), 500, 500)).toEqual({ x: 0, y: 0, k: 1 });
    // A screen too small for its margins gets the smallest scale, never a negative one.
    expect(fitViewport(at(0, 0, 400, 200), 30, 300).k).toBe(0.1);
  });
});

describe('the selection of the engine (GEF and Archi behaviour, rebuilt)', async () => {
  const {
    keptSelection,
    marqueeResult,
    marqueeSelection,
    NO_SELECTION,
    pressSelection,
    rectangleBetween,
    selectAll,
  } = await import('../src/index.ts');
  const selection = (ids: string[], primary = ids.at(-1)) => ({ ids, primary });

  it('selects on a press: alone, with Ctrl in or out of the selection, with Shift as primary', () => {
    expect(pressSelection(NO_SELECTION, 'a', {})).toEqual(selection(['a']));
    expect(pressSelection(selection(['a']), 'b', {})).toEqual(selection(['b']));
    expect(pressSelection(selection(['a']), 'b', { toggle: true })).toEqual(selection(['a', 'b']));
    expect(pressSelection(selection(['a', 'b']), 'a', { toggle: true })).toEqual(selection(['b']));
    expect(pressSelection(selection(['a', 'b'], 'b'), 'a', { extend: true })).toEqual(
      selection(['a', 'b'], 'a'),
    );
    expect(pressSelection(selection(['a']), 'b', { extend: true })).toEqual(selection(['a', 'b']));
  });

  it('applies a marquee: replacing, adding with Shift, toggling with Ctrl', () => {
    expect(marqueeResult(selection(['a']), ['b', 'c'], {})).toEqual(selection(['b', 'c']));
    expect(marqueeResult(selection(['a']), ['a', 'b'], { extend: true })).toEqual(
      selection(['a', 'b']),
    );
    expect(marqueeResult(selection(['a', 'b']), ['b', 'c'], { toggle: true })).toEqual(
      selection(['a', 'c']),
    );
    expect(marqueeResult(selection(['a']), [], {})).toEqual(NO_SELECTION);
  });

  it('finds what lies wholly within a marquee: objects, and connections with the marquee tool', () => {
    const rect = rectangleBetween({ x: 650, y: 400 }, { x: 480, y: 20 });
    expect(rect).toEqual(at(480, 20, 170, 380));
    expect(marqueeSelection(scene, rect, false)).toEqual(['r2', 's']);
    // c1 comes from a, outside the marquee: nothing joins the objects.
    expect(marqueeSelection(scene, rect, true)).toEqual(['r2', 's']);
    expect(marqueeSelection(scene, at(-10, -10, 700, 300), true)).toEqual(['a', 'r', 'r2', 'c1']);
    expect(marqueeSelection(scene, at(490, 30, 50, 50), true)).toEqual([]);
  });

  it('selects everything, and keeps of a selection what a scene still has', () => {
    expect(selectAll(scene)).toEqual(selection(['a', 'r', 'r2', 's', 'c1']));
    expect(keptSelection(scene, selection(['r2', 'gone', 'c1'], 'gone'))).toEqual(
      selection(['r2', 'c1']),
    );
    expect(keptSelection(scene, selection(['s', 'r2'], 's'))).toEqual(selection(['s', 'r2'], 's'));
  });
});

describe('snapping a bendpoint to the grid (Archi ExtendedConnectionBendpointTrackerTests)', () => {
  it('setNearestSnapPoint', () => {
    expect(snappedPoint({ x: 101, y: 139 }, 10)).toEqual({ x: 100, y: 140 });
    expect(snappedPoint({ x: 101, y: 139 }, 12)).toEqual({ x: 96, y: 144 });
    expect(snappedPoint({ x: 101, y: 139 }, 21)).toEqual({ x: 105, y: 147 });
    expect(snappedPoint({ x: 37, y: 56 }, 9)).toEqual({ x: 36, y: 54 });
  });
});

describe('the bendpoints of a selected connection (ExtendedBendpointEditPolicy)', () => {
  // c1 runs from the actor (centre 150, 100) to the second role (centre 560, 67).
  const bent = withBendpoints(scene, 'c1', [{ startX: 250, startY: 100, endX: -160, endY: 133 }]);
  const c1 = defined(bent.connections.find((each) => each.id === 'c1'));

  it('has a creation handle in the middle of every segment, a move handle at every bendpoint', () => {
    const handles = bendpointHandles(bent, c1);
    expect(handles.map((handle) => [handle.kind, handle.index])).toEqual([
      ['create', 0],
      ['move', 0],
      ['create', 1],
    ]);
    expect(handles[1]?.at).toEqual(c1.points[1]);
    expect(handles[0]?.at).toEqual({
      x: ((c1.points[0]?.x ?? 0) + (c1.points[1]?.x ?? 0)) / 2,
      y: ((c1.points[0]?.y ?? 0) + (c1.points[1]?.y ?? 0)) / 2,
    });
  });

  it('gives a connection bent in a fan a creation handle on each segment that adds the first bendpoint', () => {
    const assigned = (id: string) => ({
      eClass: 'DiagramModelArchimateConnection',
      id,
      source: 'a',
      target: 'r2',
      archimateRelationship: 'assigned',
    });
    const fan = buildScene(
      {
        id: 'v',
        children: [
          element('a', 'actor', at(0, 0, 120, 55), {
            sourceConnections: [assigned('f1'), assigned('f2')],
          }),
          element('r2', 'role', at(400, 0, 120, 55)),
        ],
      },
      CONCEPTS,
      APPROXIMATE_MEASURE,
    );
    const second = defined(fan.connections.find((each) => each.id === 'f2'));
    expect(second.points).toHaveLength(3);
    expect(bendpointHandles(fan, second).map((handle) => [handle.kind, handle.index])).toEqual([
      ['create', 0],
      ['create', 0],
    ]);
  });

  it('has none under Manhattan, nor on a hidden connection', () => {
    expect(bendpointHandles({ ...bent, router: 'manhattan' }, c1)).toEqual([]);
    expect(bendpointHandles(bent, { ...c1, hidden: true })).toEqual([]);
  });

  it('finds the handle of a selected connection at a point, the move handle first', () => {
    const selection = { ids: ['c1'], primary: 'c1' };
    const move = c1.points[1] ?? { x: 0, y: 0 };
    expect(bendpointHandleAt(bent, selection, move, 3)).toMatchObject({ kind: 'move', index: 0 });
    expect(bendpointHandleAt(bent, NO_SELECTION, move, 3)).toBeUndefined();
    expect(bendpointHandleAt(bent, selection, { x: -100, y: -100 }, 3)).toBeUndefined();
  });

  it('finds the end handle of a selected connection at a point (ConnectionEndpointEditPolicy)', () => {
    const selection = { ids: ['c1'], primary: 'c1' };
    const source = c1.points[0] ?? { x: 0, y: 0 };
    const target = c1.points.at(-1) ?? { x: 0, y: 0 };
    expect(endHandleAt(bent, selection, { x: source.x + 2, y: source.y - 2 }, 3)).toEqual({
      connectionId: 'c1',
      end: 'source',
      at: source,
    });
    expect(endHandleAt(bent, selection, target, 3)).toMatchObject({ end: 'target' });
    expect(endHandleAt(bent, NO_SELECTION, target, 3)).toBeUndefined();
    expect(endHandleAt(bent, selection, { x: target.x + 5, y: target.y }, 3)).toBeUndefined();
    // A hidden connection has no handles.
    const hidden = {
      ...bent,
      connections: bent.connections.map((each) =>
        each.id === 'c1' ? { ...each, hidden: true } : each,
      ),
    };
    expect(endHandleAt(hidden, selection, target, 3)).toBeUndefined();
  });

  it('lets a bendpoint go when it lies in line with its neighbours (BendpointEditPolicy)', () => {
    const before = { x: 0, y: 0 };
    const after = { x: 100, y: 50 };
    expect(straightens(before, after, { x: 50, y: 25 }, 7)).toBe(true);
    expect(straightens(before, after, { x: 50, y: 31 }, 7)).toBe(true);
    expect(straightens(before, after, { x: 50, y: 40 }, 7)).toBe(false);
    // Outside the widened box of the neighbours.
    expect(straightens(before, after, { x: 120, y: 60 }, 7)).toBe(false);
    // Neighbours in a row: the box alone decides.
    expect(straightens({ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 50, y: 6 }, 7)).toBe(true);
    expect(straightens({ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 50, y: 8 }, 7)).toBe(false);
  });
});

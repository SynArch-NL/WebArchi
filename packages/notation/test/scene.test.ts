import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { loadArchimateFile } from '@webarchi/archimate-io';
import {
  ACCESS_TYPES,
  DEFAULT_ARM_SETTINGS,
  indexModel,
  isSubtypeOf,
  type ArmSettings,
  type ModelIndex,
} from '@webarchi/core';

import {
  APPROXIMATE_MEASURE,
  absoluteBounds,
  addConnection,
  bendpointPositions,
  buildScene,
  drawnLines,
  moveObject,
  moveObjects,
  sceneExtent,
  type Bounds,
  type Point,
  type Scene,
  type SceneConcept,
  type ViewInput,
  type ViewNode,
  bendpointFrom,
  connectionLayerOrder,
  endReferences,
  fanBend,
  routeConnections,
  withBendpoints,
} from '../src/index.ts';

const at = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });

const CONCEPTS: ReadonlyMap<string, SceneConcept> = new Map([
  ['actor', { type: 'BusinessActor', name: 'Customer' }],
  ['role', { type: 'BusinessRole', name: 'Insurant' }],
  ['process', { type: 'BusinessProcess', name: 'Handle claim' }],
  ['goal', { type: 'Goal', name: 'Happy customers' }],
  ['assigned', { type: 'AssignmentRelationship', name: '' }],
  ['serves', { type: 'ServingRelationship', name: 'serves' }],
  ['about', { type: 'AssociationRelationship', name: '', directed: false }],
  ['reads', { type: 'AccessRelationship', name: '', accessType: 'read' }],
]);

function element(
  id: string,
  archimateElement: string,
  bounds: Bounds,
  extra: Partial<ViewNode> = {},
): ViewNode {
  return { eClass: 'DiagramModelArchimateObject', id, archimateElement, bounds, ...extra };
}

const scene = (view: ViewInput) => buildScene(view, CONCEPTS, APPROXIMATE_MEASURE);

describe('the scene of a view', () => {
  it('places nested objects at their absolute bounds, parents before children', () => {
    const result = scene({
      id: 'v',
      children: [
        {
          eClass: 'DiagramModelGroup',
          id: 'g',
          name: 'Group',
          bounds: at(10, 20, 400, 200),
          children: [
            element('a', 'actor', at(30, 40, 120, 55), {
              children: [element('r', 'role', at(5, 6, 50, 30))],
            }),
          ],
        },
        element('p', 'process', at(500, 20, 120, 55)),
      ],
    });
    expect(result.objects.map((object) => [object.id, object.parentId, object.bounds])).toEqual([
      ['g', undefined, at(10, 20, 400, 200)],
      ['a', 'g', at(40, 60, 120, 55)],
      ['r', 'a', at(45, 66, 50, 30)],
      ['p', undefined, at(500, 20, 120, 55)],
    ]);
    // The figure is drawn at (0, 0); the label of an element is the name of its element.
    expect(result.objects[1]?.figure.shapes[0]?.attributes).toMatchObject({ x: 0.5, y: 0.5 });
    expect(result.objects[1]?.text).toBe('Customer');
    expect(result.objects[0]?.text).toBe('Group');
    expect(result.placeholders).toBe(0);
  });

  it('gives a size of -1 the default size, and a container room for its children', () => {
    const result = scene({
      id: 'v',
      children: [
        element('a', 'actor', at(0, 0, -1, -1)),
        {
          eClass: 'DiagramModelGroup',
          id: 'g',
          bounds: at(0, 100, -1, -1),
          children: [element('p', 'process', at(380, 20, 120, 55))],
        },
        { eClass: 'DiagramModelNote', id: 'n', content: 'A note', bounds: at(0, 300, 200, -1) },
      ],
    });
    const bounds = new Map(result.objects.map((object) => [object.id, object.bounds]));
    expect(bounds.get('a')).toEqual(at(0, 0, 120, 55));
    expect(bounds.get('g')).toEqual(at(0, 100, 510, 140));
    expect(bounds.get('n')).toEqual(at(0, 300, 200, 80));
    expect(result.objects.find((object) => object.id === 'n')?.text).toBe('A note');
  });

  it('shows the rendered label of a component instead of its name or content', () => {
    const view: ViewInput = {
      id: 'v',
      children: [
        element('a', 'actor', at(0, 0, 120, 55), {
          sourceConnections: [
            {
              eClass: 'DiagramModelArchimateConnection',
              id: 'c',
              source: 'a',
              target: 'r',
              archimateRelationship: 'serves',
            },
            {
              eClass: 'DiagramModelArchimateConnection',
              id: 'hidden',
              source: 'a',
              target: 'r',
              archimateRelationship: 'serves',
              features: [{ name: 'nameVisible', value: 'false' }],
            },
          ],
        }),
        element('r', 'role', at(200, 0, 120, 55)),
        { eClass: 'DiagramModelNote', id: 'n', content: 'Content', bounds: at(0, 100, 185, 80) },
      ],
    };
    const labels = new Map([
      ['a', 'Customer: Customer'],
      ['n', 'Rendered note'],
      ['c', 'serves (Serving relation)'],
      ['hidden', 'not shown'],
    ]);
    const result = buildScene(view, CONCEPTS, APPROXIMATE_MEASURE, { labels });
    const texts = new Map(result.objects.map((object) => [object.id, object.text]));
    expect(texts).toEqual(
      new Map([
        ['a', 'Customer: Customer'],
        ['r', 'Insurant'],
        ['n', 'Rendered note'],
      ]),
    );
    // A connection whose name is hidden shows no label, rendered or not.
    expect(result.connections.map((connection) => [connection.id, connection.text])).toEqual([
      ['c', 'serves (Serving relation)'],
      ['hidden', ''],
    ]);
  });

  // Archi's InfluenceConnectionFigure.setText.
  it.each([
    { way: 'behind the name', name: 'helps', strength: '++', shown: 'helps ++' },
    { way: 'alone, behind a space, without a name', name: '', strength: '++', shown: ' ++' },
    { way: 'not without a strength', name: 'helps', strength: '', shown: 'helps' },
    { way: 'not when the name is hidden', name: 'helps', strength: '++', hidden: true, shown: '' },
    { way: 'not when the name holds it', name: 'a ++ b', strength: '+', shown: 'a ++ b' },
    { way: 'behind an expression', name: 'n', strength: '++', label: 'by', shown: 'by ++' },
    { way: 'not when an expression gives it', name: 'n', strength: '++', label: '++', shown: '++' },
    {
      way: 'alone, as an expression gives nothing',
      name: 'n',
      strength: '+',
      label: '',
      shown: ' +',
    },
  ])('shows the strength of an influence $way', ({ name, strength, hidden, label, shown }) => {
    const view: ViewInput = {
      id: 'v',
      children: [
        element('a', 'actor', at(0, 0, 120, 55), {
          sourceConnections: [
            {
              eClass: 'DiagramModelArchimateConnection',
              id: 'c',
              source: 'a',
              target: 'r',
              archimateRelationship: 'influence',
              features: hidden === true ? [{ name: 'nameVisible', value: 'false' }] : [],
            },
          ],
        }),
        element('r', 'role', at(300, 0, 120, 55)),
      ],
    };
    const { connections } = buildScene(
      view,
      new Map([...CONCEPTS, ['influence', { type: 'InfluenceRelationship', name, strength }]]),
      APPROXIMATE_MEASURE,
      { labels: new Map(label === undefined ? [] : [['c', label]]) },
    );
    expect(connections[0]?.text).toBe(shown);
    expect(connections[0]?.label === undefined).toBe(shown === '');
  });

  it('counts the objects the notation draws as placeholders', () => {
    expect(
      scene({
        id: 'v',
        children: [
          element('x', 'goal', at(0, 0, 120, 55), { type: 1 }),
          { eClass: 'SketchModelSticky', id: 's', bounds: at(200, 0, 120, 55) },
        ],
      }).placeholders,
    ).toBe(1);
  });

  it('routes connections between objects, straight where they overlap', () => {
    const result = scene({
      id: 'v',
      children: [
        element('a', 'actor', at(0, 0, 120, 55), {
          sourceConnections: [
            {
              eClass: 'DiagramModelArchimateConnection',
              id: 'c1',
              source: 'a',
              target: 'r',
              archimateRelationship: 'assigned',
            },
          ],
        }),
        element('r', 'role', at(300, 20, 120, 55)),
      ],
    });
    const [connection] = result.connections;
    // Overlap on y: 20 to 55, middle 37.
    expect(connection?.points).toEqual([
      { x: 120, y: 37 },
      { x: 300, y: 37 },
    ]);
    expect(connection).toMatchObject({
      relationshipClass: 'AssignmentRelationship',
      hidden: false,
      lineColour: '#000000',
    });
    expect(connection?.style.source?.ball).toBe(true);
  });

  it('routes a connection along its bendpoints, as DiagramModelUtils places them', () => {
    const result = scene({
      id: 'v',
      children: [
        element('a', 'actor', at(0, 0, 120, 55), {
          sourceConnections: [
            {
              eClass: 'DiagramModelArchimateConnection',
              id: 'c1',
              source: 'a',
              target: 'r',
              archimateRelationship: 'serves',
              bendpoints: [{ startX: 0, startY: 200, endX: -300, endY: 0 }],
            },
          ],
        }),
        element('r', 'role', at(300, 200, 120, 55)),
      ],
    });
    // Source centre (60, 27), target centre (360, 227): the bendpoint lies at (60, 227).
    expect(result.connections[0]?.points).toEqual([
      { x: 60, y: 55 },
      { x: 60, y: 227 },
      { x: 300, y: 227 },
    ]);
    expect(result.connections[0]?.text).toBe('serves');
  });

  it('routes a connection on a connection after it, to its middle', () => {
    const result = scene({
      id: 'v',
      children: [
        element('n', 'goal', at(150, 200, 120, 55), {
          sourceConnections: [
            {
              eClass: 'DiagramModelArchimateConnection',
              id: 'c2',
              source: 'n',
              target: 'c1',
              archimateRelationship: 'about',
            },
          ],
        }),
        element('a', 'actor', at(0, 0, 120, 55), {
          sourceConnections: [
            {
              eClass: 'DiagramModelArchimateConnection',
              id: 'c1',
              source: 'a',
              target: 'r',
              archimateRelationship: 'assigned',
            },
          ],
        }),
        element('r', 'role', at(300, 0, 120, 55)),
      ],
    });
    const byId = new Map(result.connections.map((connection) => [connection.id, connection]));
    expect(byId.get('c1')?.points).toEqual([
      { x: 120, y: 27 },
      { x: 300, y: 27 },
    ]);
    // The middle of c1 is (210, 27); the goal below aims at it straight up.
    expect(byId.get('c2')?.points).toEqual([
      { x: 210, y: 200 },
      { x: 210, y: 27 },
    ]);
  });

  it('hides a connection between an object and the object nested in it, and those on it', () => {
    const result = scene({
      id: 'v',
      children: [
        element('a', 'actor', at(0, 0, 300, 200), {
          sourceConnections: [
            {
              eClass: 'DiagramModelArchimateConnection',
              id: 'c1',
              source: 'a',
              target: 'r',
              archimateRelationship: 'assigned',
            },
          ],
          children: [element('r', 'role', at(20, 40, 120, 55))],
        }),
        element('x', 'process', at(400, 0, 120, 55), {
          sourceConnections: [
            {
              eClass: 'DiagramModelArchimateConnection',
              id: 'c2',
              source: 'x',
              target: 'c1',
              archimateRelationship: 'about',
            },
            {
              eClass: 'DiagramModelArchimateConnection',
              id: 'c3',
              source: 'x',
              target: 'a',
              archimateRelationship: 'serves',
            },
          ],
        }),
      ],
    });
    expect(result.connections.map((connection) => [connection.id, connection.hidden])).toEqual([
      ['c1', true],
      ['c2', true],
      ['c3', false],
    ]);
  });

  it('puts the arrows of an access relationship where its access type says', () => {
    const result = scene({
      id: 'v',
      children: [
        element('p', 'process', at(0, 0, 120, 55), {
          sourceConnections: [
            {
              eClass: 'DiagramModelArchimateConnection',
              id: 'c1',
              source: 'p',
              target: 'a',
              archimateRelationship: 'reads',
            },
          ],
        }),
        element('a', 'actor', at(300, 0, 120, 55)),
      ],
    });
    expect(result.connections[0]?.style).toMatchObject({ dash: '2', target: undefined });
    expect(result.connections[0]?.style.source).toBeDefined();
  });

  it('moves an object with everything nested in it, and routes its connections again', () => {
    const before = scene({
      id: 'v',
      children: [
        element('a', 'actor', at(0, 0, 300, 200), {
          children: [element('r', 'role', at(20, 40, 120, 55))],
        }),
        element('p', 'process', at(500, 40, 120, 55), {
          sourceConnections: [
            {
              eClass: 'DiagramModelArchimateConnection',
              id: 'c1',
              source: 'p',
              target: 'r',
              archimateRelationship: 'serves',
            },
          ],
        }),
      ],
    });
    const after = moveObject(before, 'a', 10, 300);
    expect(after.objects.map((object) => object.bounds)).toEqual([
      at(10, 300, 300, 200),
      at(30, 340, 120, 55),
      at(500, 40, 120, 55),
    ]);
    expect(after.connections[0]?.points).not.toEqual(before.connections[0]?.points);
    // No overlap any more: the orthogonal anchor meets the role at its top right corner.
    expect(after.connections[0]?.points.at(-1)).toEqual({ x: 150, y: 340 });
  });

  it('routes again only the connections on what moved, and those on them', () => {
    const before = scene({
      id: 'v',
      children: [
        element('a', 'actor', at(0, 0, 120, 55), {
          sourceConnections: [
            {
              eClass: 'DiagramModelArchimateConnection',
              id: 'moves',
              source: 'a',
              target: 'r',
              archimateRelationship: 'assigned',
            },
          ],
        }),
        element('r', 'role', at(300, 0, 120, 55)),
        element('p', 'process', at(0, 200, 120, 55), {
          sourceConnections: [
            {
              eClass: 'DiagramModelArchimateConnection',
              id: 'stays',
              source: 'p',
              target: 'x',
              archimateRelationship: 'serves',
            },
            {
              eClass: 'DiagramModelArchimateConnection',
              id: 'on-moves',
              source: 'p',
              target: 'moves',
              archimateRelationship: 'about',
            },
          ],
        }),
        element('x', 'actor', at(300, 200, 120, 55)),
      ],
    });
    const after = moveObject(before, 'r', 0, 40);
    const byId = (result: Scene) =>
      new Map(result.connections.map((connection) => [connection.id, connection]));
    expect(byId(after).get('stays')).toBe(byId(before).get('stays'));
    expect(byId(after).get('moves')).not.toBe(byId(before).get('moves'));
    // The connection on the moved connection follows its middle.
    expect(byId(after).get('on-moves')?.points).not.toEqual(byId(before).get('on-moves')?.points);
  });

  it('adds a connection to the scene and routes it', () => {
    const before = scene({
      id: 'v',
      children: [
        element('a', 'actor', at(0, 0, 120, 55)),
        element('r', 'role', at(300, 0, 120, 55)),
      ],
    });
    const after = addConnection(before, {
      id: 'new',
      eClass: 'DiagramModelArchimateConnection',
      sourceId: 'a',
      targetId: 'r',
      relationshipClass: 'AssignmentRelationship',
      bendpoints: [],
      style: {},
      lineColour: '#000000',
      lineWidth: 1,
      text: '',
    });
    expect(after.connections[0]?.points).toEqual([
      { x: 120, y: 27 },
      { x: 300, y: 27 },
    ]);
    expect(sceneExtent(after)).toEqual(at(0, 0, 420, 55));
  });
});

// The three views of the spike, checked against the model within 1 px (development plan,
// iteration 6): every object at its absolute bounds, every bendpoint where DiagramModelUtils puts
// it, and every end of a connection on the border of its figure.

const ARCHISURANCE = new URL(
  '../../../archi-master/tests/com.archimatetool.testsupport/testdata/models/Archisurance.archimate',
  import.meta.url,
);

const ACCESS_NAMES: Readonly<Record<number, string>> = Object.fromEntries(
  ACCESS_TYPES.map((type) => [type.value, type.name === 'unspecified' ? 'access' : type.name]),
);

function conceptsOf(index: ModelIndex): Map<string, SceneConcept> {
  const concepts = new Map<string, SceneConcept>();
  for (const [id, object] of index.byId) {
    if (isSubtypeOf(object.eClass, 'ArchimateConcept')) {
      const fields = object as unknown as Readonly<Record<string, unknown>>;
      concepts.set(id, {
        type: object.eClass,
        name: typeof fields.name === 'string' ? fields.name : '',
        ...(object.eClass === 'AccessRelationship'
          ? { accessType: ACCESS_NAMES[Number(fields.accessType ?? 0)] ?? 'write' }
          : {}),
        ...(typeof fields.strength === 'string' ? { strength: fields.strength } : {}),
        ...(object.eClass === 'AssociationRelationship'
          ? { directed: fields.directed === true }
          : {}),
        ...(object.eClass === 'Junction'
          ? { junctionType: fields.type === 'or' ? 'or' : 'and' }
          : {}),
      });
    }
  }
  return concepts;
}

/** Whether a point lies on the border of a figure, within 1 px; rounded corners on their arc. */
function onBorder(
  point: Point,
  bounds: Bounds,
  corner: { width: number; height: number },
): boolean {
  const { x, y } = point;
  const right = bounds.x + bounds.width;
  const bottom = bounds.y + bounds.height;
  if (x < bounds.x - 1 || x > right + 1 || y < bounds.y - 1 || y > bottom + 1) {
    return false;
  }
  const rx = corner.width / 2;
  const ry = corner.height / 2;
  const cx = x < bounds.x + rx ? bounds.x + rx : x > right - rx ? right - rx : undefined;
  const cy = y < bounds.y + ry ? bounds.y + ry : y > bottom - ry ? bottom - ry : undefined;
  if (cx !== undefined && cy !== undefined && rx > 0 && ry > 0) {
    // In a rounded corner: on the arc, within 1 px of the ellipse.
    const distance = Math.hypot((x - cx) / rx, (y - cy) / ry);
    return Math.abs(distance - 1) * Math.min(rx, ry) <= 1.5;
  }
  return (
    Math.abs(x - bounds.x) <= 1 ||
    Math.abs(x - right) <= 1 ||
    Math.abs(y - bounds.y) <= 1 ||
    Math.abs(y - bottom) <= 1
  );
}

describe('the ghosting of what the viewpoint does not allow', () => {
  const view = (eClass: string, viewpoint?: string): ViewInput => ({
    id: 'v',
    eClass,
    ...(viewpoint === undefined ? {} : { viewpoint }),
    children: [
      element('a', 'actor', at(0, 0, 120, 55), {
        sourceConnections: [
          {
            eClass: 'DiagramModelArchimateConnection',
            id: 'c',
            source: 'a',
            target: 'p',
            archimateRelationship: 'assigned',
          },
        ],
      }),
      element('p', 'process', at(300, 0, 120, 55)),
    ],
  });
  const CONCEPTS_WITH_ASSIGNMENT: ReadonlyMap<string, SceneConcept> = new Map([
    ...CONCEPTS,
    ['assigned', { type: 'AssignmentRelationship', name: '' }],
  ]);
  const build = (input: ViewInput) =>
    buildScene(input, CONCEPTS_WITH_ASSIGNMENT, APPROXIMATE_MEASURE);

  it('fades the elements and connections the organization viewpoint does not allow', () => {
    // The organization viewpoint allows actors, not processes.
    const scene = build(view('ArchimateDiagramModel', 'organization'));
    const [actor, process] = scene.objects;
    expect(actor?.style.ghosted).toBe(false);
    expect(process?.style).toMatchObject({
      ghosted: true,
      alpha: 100,
      lineAlpha: 100,
      iconColour: '#c0c0c0',
      fontColour: '#a0a0a0',
    });
    // The connection ends on the process, so it fades too.
    expect(scene.connections[0]?.lineColour).toBe('#a0a0a0');
  });

  it('fades nothing without a viewpoint, or in a sketch', () => {
    for (const input of [view('ArchimateDiagramModel'), view('SketchModel', 'organization')]) {
      const scene = build(input);
      expect(scene.objects.every((object) => !object.style.ghosted)).toBe(true);
      expect(scene.connections[0]?.lineColour).not.toBe('#a0a0a0');
    }
  });
});

describe('the three views of the spike, within 1 px of the model', () => {
  const { model } = loadArchimateFile(new Uint8Array(readFileSync(ARCHISURANCE)));
  const index = indexModel(model);
  const concepts = conceptsOf(index);
  const SPIKE_VIEWS = [
    ['Layered View', '4056', 37, 28],
    ['Business Function View', '3722', 10, 19],
    ['Actor Cooperation View', '4165', 21, 26],
  ] as const;

  /** The model's own bounds of every object, and the bounds of its parents, nearest first. */
  function modelBounds(view: ViewInput): Map<string, Bounds> {
    const result = new Map<string, Bounds>();
    const visit = (nodes: readonly ViewNode[] | undefined, parents: readonly Bounds[]) => {
      for (const node of nodes ?? []) {
        const own = node.bounds ?? at(0, 0, -1, -1);
        result.set(node.id, absoluteBounds(own, parents));
        visit(node.children, [own, ...parents]);
      }
    };
    visit(view.children, []);
    return result;
  }

  for (const [name, id, objectCount, connectionCount] of SPIKE_VIEWS) {
    describe(name, () => {
      const view = index.byId.get(id) as unknown as ViewInput;
      const result: Scene = buildScene(view, concepts, APPROXIMATE_MEASURE);
      const expected = modelBounds(view);
      const objects = new Map(result.objects.map((object) => [object.id, object]));

      it('has every object and connection, each drawn as Archi draws it', () => {
        expect(result.objects).toHaveLength(objectCount);
        expect(result.connections).toHaveLength(connectionCount);
        expect(result.placeholders).toBe(0);
      });

      it('places every object at its absolute bounds', () => {
        for (const object of result.objects) {
          expect(object.bounds, object.id).toEqual(expected.get(object.id));
        }
      });

      it('places every bendpoint where DiagramModelUtils puts it', () => {
        for (const connection of result.connections) {
          const source = objects.get(connection.sourceId);
          const target = objects.get(connection.targetId);
          if (source === undefined || target === undefined) {
            continue;
          }
          expect(connection.points.slice(1, -1), connection.id).toEqual(
            bendpointPositions(source.bounds, target.bounds, connection.bendpoints),
          );
        }
      });

      it('ends every connection on the border of its figures', () => {
        for (const connection of result.connections) {
          const first = connection.points[0];
          const last = connection.points.at(-1);
          const source = objects.get(connection.sourceId);
          const target = objects.get(connection.targetId);
          expect(first, connection.id).toBeDefined();
          expect(last, connection.id).toBeDefined();
          for (const [end, object] of [
            [first, source],
            [last, target],
          ] as const) {
            if (end === undefined || object?.figure.anchor.kind !== 'orthogonal') {
              continue;
            }
            expect(
              onBorder(end, object.bounds, object.figure.anchor.corner),
              `${connection.id} at ${JSON.stringify(end)}`,
            ).toBe(true);
          }
        }
      });

      it('draws a connection without bendpoints straight where its objects overlap', () => {
        for (const connection of result.connections) {
          const source = objects.get(connection.sourceId);
          const target = objects.get(connection.targetId);
          if (source === undefined || target === undefined || connection.bendpoints.length > 0) {
            continue;
          }
          const [a, b] = [source.bounds, target.bounds];
          const overlapX = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
          const overlapY = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
          const [first, last] = [connection.points[0], connection.points.at(-1)];
          if (overlapX > 5 && overlapY <= 0) {
            expect(first?.x, connection.id).toBe(last?.x);
          }
          if (overlapY > 5 && overlapX <= 0) {
            expect(first?.y, connection.id).toBe(last?.y);
          }
        }
      });
    });
  }

  // Archi's SelectAllActionTests (archi-master/tests/com.archimatetool.editor.tests/src/com/
  // archimatetool/editor/diagram/actions/): Select All on the Actor Cooperation View selects 47
  // edit parts, every object, nested ones too, and every connection that can be selected. The
  // diagram package's selectAll selects the scene's objects and its connections that are shown.
  it('has the 47 components that Select All selects on the Actor Cooperation View', () => {
    const view = index.byId.get('4165') as unknown as ViewInput;
    const result = buildScene(view, concepts, APPROXIMATE_MEASURE);
    const shown = result.connections.filter((connection) => !connection.hidden);

    expect(result.objects.length + shown.length).toBe(47);
  });
});

describe('the nested connections that are hidden (Archi DiagramModelUtilsNestedRelationsTests)', () => {
  // dm
  //  |-- dmo1 (element1)
  //  |     |-- dmo2 (element2)
  //  |-- dmo3 (element1)
  //        |-- dmo4 (element2)
  //             |-- dmo5 (element3)
  // relationship1 is a composition from element1 to element2, relationship2 an association from
  // element2 to element3.
  const concepts: ReadonlyMap<string, SceneConcept> = new Map([
    ['element1', { type: 'BusinessActor', name: '' }],
    ['element2', { type: 'BusinessActor', name: '' }],
    ['element3', { type: 'BusinessActor', name: '' }],
    ['relationship1', { type: 'CompositionRelationship', name: '' }],
    ['relationship2', { type: 'AssociationRelationship', name: '', directed: false }],
  ]);
  const connect = (id: string, source: string, target: string, relationship: string) => ({
    eClass: 'DiagramModelArchimateConnection',
    id,
    source,
    target,
    archimateRelationship: relationship,
  });
  /** The view with one connection, owned by its source, and whether it is hidden. */
  const hidden = (
    connection: ReturnType<typeof connect>,
    arm: ArmSettings = DEFAULT_ARM_SETTINGS,
  ): boolean | undefined => {
    const owned = (id: string) => (connection.source === id ? [connection] : []);
    const view: ViewInput = {
      id: 'dm',
      children: [
        element('dmo1', 'element1', at(0, 0, 300, 200), {
          sourceConnections: owned('dmo1'),
          children: [
            element('dmo2', 'element2', at(10, 30, 120, 55), { sourceConnections: owned('dmo2') }),
          ],
        }),
        element('dmo3', 'element1', at(400, 0, 400, 300), {
          sourceConnections: owned('dmo3'),
          children: [
            element('dmo4', 'element2', at(10, 30, 300, 200), {
              sourceConnections: owned('dmo4'),
              children: [element('dmo5', 'element3', at(10, 30, 120, 55))],
            }),
          ],
        }),
      ],
    };
    return buildScene(view, concepts, APPROXIMATE_MEASURE, { arm }).connections.find(
      (each) => each.id === connection.id,
    )?.hidden;
  };

  it('isNestedConnectionTypeRelationship and shouldBeHiddenConnection', () => {
    expect(hidden(connect('c', 'dmo1', 'dmo2', 'relationship1'))).toBe(true);
    // The other way round.
    expect(hidden(connect('c', 'dmo2', 'dmo1', 'relationship1'))).toBe(true);
    // Not with the nested connections off; and with them on.
    const off = { ...DEFAULT_ARM_SETTINGS, useNestedConnections: false };
    expect(hidden(connect('c', 'dmo3', 'dmo4', 'relationship1'), off)).toBe(false);
    expect(hidden(connect('c', 'dmo3', 'dmo4', 'relationship1'))).toBe(true);
    // An association too, by default.
    expect(hidden(connect('c', 'dmo4', 'dmo5', 'relationship2'))).toBe(true);
  });

  it('keeps a type that the settings do not hide, and a grandchild, visible', () => {
    const compositions: ArmSettings = {
      ...DEFAULT_ARM_SETTINGS,
      hiddenRelationsTypes: ['CompositionRelationship'],
    };
    expect(hidden(connect('c', 'dmo4', 'dmo5', 'relationship2'), compositions)).toBe(false);
    expect(hidden(connect('c', 'dmo3', 'dmo4', 'relationship1'), compositions)).toBe(true);
    // Only a direct parent counts.
    expect(hidden(connect('c', 'dmo3', 'dmo5', 'relationship1'))).toBe(false);
  });

  it('hides a plain connection between a group and its note unless the settings are off', () => {
    const view: ViewInput = {
      id: 'v',
      children: [
        {
          eClass: 'DiagramModelGroup',
          id: 'g',
          bounds: at(0, 0, 400, 200),
          sourceConnections: [
            { eClass: 'DiagramModelConnection', id: 'c', source: 'g', target: 'n' },
          ],
          children: [{ eClass: 'DiagramModelNote', id: 'n', bounds: at(10, 30, 185, 80) }],
        },
      ],
    };
    const of = (arm: ArmSettings) =>
      buildScene(view, concepts, APPROXIMATE_MEASURE, { arm }).connections[0]?.hidden;
    expect(of({ ...DEFAULT_ARM_SETTINGS, hiddenRelationsTypes: [] })).toBe(true);
    expect(of({ ...DEFAULT_ARM_SETTINGS, useNestedConnections: false })).toBe(false);
  });
});

describe('the bendpoints of a connection in a scene (ManualBendpointEditPolicy)', () => {
  const view: ViewInput = {
    id: 'v',
    children: [
      element('a', 'actor', at(0, 0, 120, 55), {
        sourceConnections: [
          {
            eClass: 'DiagramModelArchimateConnection',
            id: 'c1',
            source: 'a',
            target: 'r',
            archimateRelationship: 'assigned',
          },
        ],
      }),
      element('r', 'role', at(300, 0, 120, 55)),
      element('g', 'goal', at(150, 200, 120, 55), {
        sourceConnections: [
          {
            eClass: 'DiagramModelArchimateConnection',
            id: 'c2',
            source: 'g',
            target: 'c1',
            archimateRelationship: 'about',
          },
        ],
      }),
    ],
  };
  const plain = scene(view);
  const c1 = plain.connections.find((each) => each.id === 'c1');

  it('takes the centres of objects and the middle of a connection as the references of its ends', () => {
    expect(c1 === undefined ? undefined : endReferences(plain, c1)).toEqual({
      from: { x: 60, y: 27 },
      to: { x: 360, y: 27 },
    });
    const c2 = plain.connections.find((each) => each.id === 'c2');
    expect(c2 === undefined ? undefined : endReferences(plain, c2)?.to).toEqual({ x: 210, y: 27 });
  });

  it('gives a bendpoint as whole offsets from the references, and routes along it with what is attached', () => {
    const bendpoint = bendpointFrom({ x: 60, y: 27 }, { x: 360, y: 27 }, { x: 210.4, y: 120.6 });
    expect(bendpoint).toEqual({ startX: 150, startY: 94, endX: -150, endY: 94 });
    const bent = withBendpoints(plain, 'c1', [bendpoint]);
    const route = bent.connections.find((each) => each.id === 'c1')?.points;
    expect(route?.[1]).toEqual({ x: 210, y: 121 });
    // c2 ends at the middle of c1, which is its bendpoint now.
    expect(bent.connections.find((each) => each.id === 'c2')?.points.at(-1)).toEqual({
      x: 210,
      y: 121,
    });
    // The objects stay the same.
    expect(bent.objects).toBe(plain.objects);
  });
});

describe("the fan of straight connections between the same ends (draw2d's FanRouter)", () => {
  // Archi's images of this model are tests/gui/fixtures/archi-images/fan-router.
  const FAN_ROUTER = new URL('./fixtures/fan-router.archimate', import.meta.url);
  const { model } = loadArchimateFile(new Uint8Array(readFileSync(FAN_ROUTER)));
  const index = indexModel(model);
  const concepts = conceptsOf(index);
  const fans = buildScene(
    index.byId.get('id-view-fans') as unknown as ViewInput,
    concepts,
    APPROXIMATE_MEASURE,
  );
  const routeOf = (result: Scene, id: string) => {
    const connection = result.connections.find((each) => each.id === id);
    if (connection === undefined) {
      throw new Error(`No connection ${id}`);
    }
    return connection.points;
  };
  /** The bend of a fanned connection from the middle of its ends, or nothing for a straight one. */
  const bendOf = (result: Scene, id: string) => {
    const points = routeOf(result, id);
    const [start, bend, end] = points;
    if (points.length === 2) {
      return undefined;
    }
    if (start === undefined || bend === undefined || end === undefined || points.length !== 3) {
      throw new Error(`${id} is not fanned: ${JSON.stringify(points)}`);
    }
    return {
      x: bend.x - Math.trunc((start.x + end.x) / 2),
      y: bend.y - Math.trunc((start.y + end.y) / 2),
    };
  };

  it('keeps the first straight and bends the others alternately up and down, east or west', () => {
    expect(bendOf(fans, 'c1')).toBeUndefined();
    expect(bendOf(fans, 'c2')).toEqual({ x: 0, y: -10 });
    expect(bendOf(fans, 'c3')).toEqual({ x: 0, y: 10 });
    // c4 runs from B back to A: its place counts in the same fan.
    expect(bendOf(fans, 'c4')).toEqual({ x: 0, y: -20 });
  });

  it('bends to the right first for a connection to the south or the north', () => {
    expect(bendOf(fans, 'c5')).toBeUndefined();
    expect(bendOf(fans, 'c6')).toEqual({ x: 10, y: 0 });
    // From K up to the middle of c1, a connection's anchor.
    expect(bendOf(fans, 'c12')).toBeUndefined();
    expect(bendOf(fans, 'c13')).toEqual({ x: 10, y: 0 });
  });

  it('bends a slanting fan square to its line, up and to the right first for a line to the south-east', () => {
    expect(bendOf(fans, 'c7')).toBeUndefined();
    const second = bendOf(fans, 'c9');
    const third = bendOf(fans, 'c8');
    expect(second?.x).toBeGreaterThan(0);
    expect(second?.y).toBeLessThan(0);
    expect(third?.x).toBeLessThan(0);
    expect(third?.y).toBeGreaterThan(0);
    for (const bend of [second, third]) {
      expect(Math.hypot(bend?.x ?? 0, bend?.y ?? 0)).toBeGreaterThan(8.9);
      expect(Math.hypot(bend?.x ?? 0, bend?.y ?? 0)).toBeLessThan(11);
    }
  });

  it('fans at a junction and from a note too, and leaves out a connection with bendpoints', () => {
    expect(bendOf(fans, 'c10')).toBeUndefined();
    expect(bendOf(fans, 'c11')).toEqual({ x: 10, y: 0 });
    expect(bendOf(fans, 'c17')).toBeUndefined();
    expect(bendOf(fans, 'c18')).toEqual({ x: 10, y: 0 });
    expect(routeOf(fans, 'c14')).toHaveLength(3);
    expect(bendOf(fans, 'c15')).toBeUndefined();
    expect(bendOf(fans, 'c16')).toEqual({ x: 0, y: -10 });
  });

  it('orders a fan as GEF adds the connections: the target connections of X in its own order', () => {
    expect(bendOf(fans, 'cy2')).toBeUndefined();
    expect(bendOf(fans, 'cy1')).toEqual({ x: 0, y: -10 });
  });

  it('has no fan under Manhattan', () => {
    const manhattan = buildScene(
      index.byId.get('id-view-fans-manhattan') as unknown as ViewInput,
      concepts,
      APPROXIMATE_MEASURE,
    );
    expect(routeOf(manhattan, 'm2')).toEqual(routeOf(manhattan, 'm1'));
    expect(routeOf(manhattan, 'm3')).toEqual(routeOf(manhattan, 'm1'));
  });

  it('closes up when a connection of a fan gets bendpoints or is hidden', () => {
    const bent = withBendpoints(fans, 'c2', [{ startX: 120, startY: 60, endX: -120, endY: 60 }]);
    expect(bendOf(bent, 'c3')).toEqual({ x: 0, y: -10 });
    expect(bendOf(bent, 'c4')).toEqual({ x: 0, y: 10 });
    const hidden = routeConnections(
      fans.objects,
      fans.connections.map((each) => (each.id === 'c2' ? { ...each, hidden: true } : each)),
      undefined,
      fans.router,
    );
    const straight = routeOf(fans, 'c1')[0]?.y ?? 0;
    expect(hidden.find((each) => each.id === 'c3')?.points[1]?.y).toBe(straight - 10);
  });

  it('bends square to the new line when an end moves, and what is attached follows', () => {
    const moved = moveObject(fans, 'o-b', 0, 120);
    const [start, end] = routeOf(moved, 'c1');
    const bend = bendOf(moved, 'c2');
    if (start === undefined || end === undefined || bend === undefined) {
      throw new Error('c1 or c2 has no route');
    }
    const along = { x: end.x - start.x, y: end.y - start.y };
    const cosine =
      (bend.x * along.x + bend.y * along.y) /
      (Math.hypot(bend.x, bend.y) * Math.hypot(along.x, along.y));
    expect(Math.abs(cosine)).toBeLessThan(0.1);
    expect(routeOf(moved, 'c12').at(-1)).not.toEqual(routeOf(fans, 'c12').at(-1));
  });

  it('bends nothing for the first place or a connection without length, and cuts toward zero', () => {
    expect(fanBend({ x: 0, y: 0 }, { x: 100, y: 0 }, 1)).toBeUndefined();
    expect(fanBend({ x: 5, y: 5 }, { x: 5, y: 5 }, 2)).toBeUndefined();
    expect(fanBend({ x: 0, y: 0 }, { x: 100, y: 100 }, 2)).toEqual({ x: 57, y: 42 });
    expect(fanBend({ x: 0, y: 0 }, { x: 100, y: 100 }, 3)).toEqual({ x: 42, y: 57 });
  });
});

describe("the order of Archi's connection layer (GEF's AbstractGraphicalEditPart.refresh)", () => {
  const plain = (id: string, source: string, target: string) => ({
    eClass: 'DiagramModelConnection',
    id,
    source,
    target,
  });

  it('adds the connections of a child before those of its parent, sources before targets', () => {
    const order = connectionLayerOrder({
      id: 'v',
      children: [
        {
          eClass: 'DiagramModelGroup',
          id: 'p',
          sourceConnections: [plain('p-q', 'p', 'q'), plain('p-r', 'p', 'r')],
          children: [
            { eClass: 'DiagramModelGroup', id: 'q', sourceConnections: [plain('q-p', 'q', 'p')] },
          ],
        },
        { eClass: 'DiagramModelGroup', id: 'r', sourceConnections: [plain('r-p', 'r', 'p')] },
      ],
    });
    expect([...order.keys()]).toEqual(['q-p', 'p-q', 'p-r', 'r-p']);
  });

  it('takes the target connections in the order of their object, then those it does not list', () => {
    const order = connectionLayerOrder({
      id: 'v',
      children: [
        { eClass: 'DiagramModelGroup', id: 'x', targetConnections: ['y2'] },
        {
          eClass: 'DiagramModelGroup',
          id: 'y',
          sourceConnections: [plain('y1', 'y', 'x'), plain('y2', 'y', 'x'), plain('y3', 'y', 'x')],
        },
      ],
    });
    expect([...order.keys()]).toEqual(['y2', 'y1', 'y3']);
  });

  it('adds the connections of a connection once both its ends are there', () => {
    const order = connectionLayerOrder({
      id: 'v',
      children: [
        {
          eClass: 'DiagramModelGroup',
          id: 'a',
          sourceConnections: [
            { ...plain('c', 'a', 'b'), sourceConnections: [plain('c-z', 'c', 'z')] },
          ],
        },
        { eClass: 'DiagramModelGroup', id: 'b' },
        { eClass: 'DiagramModelGroup', id: 'z', sourceConnections: [plain('z-a', 'z', 'a')] },
      ],
    });
    // z-a comes with the target connections of a; c-z once c has both its ends, at b.
    expect([...order.keys()]).toEqual(['c', 'z-a', 'c-z']);
  });
});

describe('the lines of the connections after a change (performance plan, E3 and E4; #74)', () => {
  /**
   * A grid of 5 by 5 objects, each connected to the object two columns on and one row down, and
   * to the one below it, so that many lines cross and jump.
   */
  const crossing = () => {
    const children: ViewNode[] = [];
    for (let row = 0; row < 5; row += 1) {
      for (let column = 0; column < 5; column += 1) {
        const id = `o-${String(row)}-${String(column)}`;
        const targets = [
          row < 4 && column < 3 ? `o-${String(row + 1)}-${String(column + 2)}` : undefined,
          row < 4 ? `o-${String(row + 1)}-${String(column)}` : undefined,
          row < 3 && column > 1 ? `o-${String(row + 2)}-${String(column - 2)}` : undefined,
        ].filter((target) => target !== undefined);
        children.push(
          element(id, 'actor', at(column * 160, row * 120, 120, 55), {
            sourceConnections: targets.map((target) => ({
              eClass: 'DiagramModelArchimateConnection',
              id: `${id}-${target}`,
              source: id,
              target,
              archimateRelationship: 'about',
            })),
          }),
        );
      }
    }
    return scene({ id: 'v', children });
  };
  const lines = (result: Scene) =>
    new Map(result.connections.map((connection) => [connection.id, connection.line]));

  it('draws again only what a move can change, with the lines of drawing all of them', () => {
    let result = crossing();
    // Lines jump here: some lines have more points than their routes.
    expect(
      result.connections.some((connection) => connection.line.length > connection.points.length),
    ).toBe(true);
    const moves: [string, number, number][] = [
      ['o-2-2', 37, -21],
      ['o-0-4', -300, 260],
      ['o-4-0', 410, -380],
      ['o-2-2', -37, 21],
      ['o-1-3', 5, 5],
    ];
    for (const [id, dx, dy] of moves) {
      const before = result;
      result = moveObject(result, id, dx, dy);
      expect(lines(result)).toEqual(
        lines({ ...result, connections: drawnLines(result.connections) }),
      );
      // What lies far from the move keeps its line, and the same object.
      const kept = result.connections.filter((connection) =>
        before.connections.includes(connection),
      );
      expect(kept.length).toBeGreaterThan(0);
    }
  });

  it('moves several objects in one pass as one after the other', () => {
    const start = crossing();
    const together = moveObjects(start, ['o-1-1', 'o-3-2', 'o-0-4'], 24, -36);
    const oneByOne = moveObject(
      moveObject(moveObject(start, 'o-1-1', 24, -36), 'o-3-2', 24, -36),
      'o-0-4',
      24,
      -36,
    );
    expect(together.objects).toEqual(oneByOne.objects);
    expect(together.connections.map(({ points, line }) => ({ points, line }))).toEqual(
      oneByOne.connections.map(({ points, line }) => ({ points, line })),
    );
  });
});

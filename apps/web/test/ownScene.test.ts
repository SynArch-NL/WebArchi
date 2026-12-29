// The scene that an own edit of a view leaves, which the engine shows at once (#448), is the scene
// that a read of the view gives after the app-api stored the edit: each case builds the scene of a
// view, applies the edit to it, and compares it with the scene of the view as stored after it. And what
// each edit changed on the scene (`sceneChange.ts`, #566) gives the scene before it to an Undo, and the
// one after it to a Redo, on the scene as it is then.

import { reparentObjects } from '@webarchi/diagram';
import {
  APPROXIMATE_MEASURE,
  buildScene,
  type Bounds,
  type Scene,
  type SceneConcept,
  type ViewConnection,
  type ViewInput,
  type ViewNode,
} from '@webarchi/notation';
import { describe, expect, it } from 'vitest';

import {
  bendpointsScene,
  boundsScene,
  deletedScene,
  invertedScene,
  keptChildrenScene,
  reconnectedScene,
  reorderedScene,
  routerScene,
} from '../src/views/ownScene.ts';
import {
  changedScene,
  drawnAsShown,
  knowsAllOf,
  madeOn,
  sceneChange,
} from '../src/views/sceneChange.ts';

const CONCEPTS: ReadonlyMap<string, SceneConcept> = new Map([
  ['x', { type: 'BusinessActor', name: 'X' }],
  ['y', { type: 'BusinessRole', name: 'Y' }],
  ['z', { type: 'BusinessActor', name: 'Z' }],
  ['r1', { type: 'AssociationRelationship', name: '', directed: false }],
  ['r2', { type: 'AssociationRelationship', name: '', directed: false }],
]);

const at = (x: number, y: number, width = 120, height = 55): Bounds => ({ x, y, width, height });

const connection = (
  id: string,
  source: string,
  target: string,
  relationship: string,
  extra: Partial<ViewConnection> = {},
): ViewConnection => ({
  eClass: 'DiagramModelArchimateConnection',
  id,
  source,
  target,
  archimateRelationship: relationship,
  ...extra,
});

const element = (
  id: string,
  concept: string,
  bounds: Bounds,
  extra: Partial<ViewNode> = {},
): ViewNode => ({
  eClass: 'DiagramModelArchimateObject',
  id,
  archimateElement: concept,
  bounds,
  ...extra,
});

/** A stored connection, as a test changes it. */
interface DraftConnection {
  target?: string;
  bendpoints?: ViewConnection['bendpoints'];
}
/** A stored node, as a test changes it. */
interface DraftNode {
  id: string;
  bounds?: Bounds;
  children?: DraftNode[];
  sourceConnections?: DraftConnection[];
}
/** A stored view, as a test changes it. */
interface DraftView {
  children?: DraftNode[];
  connectionRouterType?: number;
}

const BENT = [{ startX: 40, startY: 120, endX: -60, endY: 20 }];

/**
 * A group `g` holding `a` (X), `b` (Y), and `c` (Z), in that order; beside it `d` (Y), `e` (Z),
 * and `f` (Y). The relationship r1 from X to Y has the connections `ca` (a to d, bent) and `cb`
 * (a to f); r2 from Y to Z has `cd` (d to e).
 */
function stored(change: (view: DraftView) => void = () => undefined): ViewInput {
  const view: ViewInput = {
    id: 'v',
    children: [
      {
        eClass: 'DiagramModelGroup',
        id: 'g',
        name: 'Group',
        bounds: at(10, 10, 400, 300),
        children: [
          element('a', 'x', at(20, 30), {
            sourceConnections: [
              connection('ca', 'a', 'd', 'r1', { bendpoints: BENT }),
              connection('cb', 'a', 'f', 'r1'),
            ],
          }),
          element('b', 'y', at(60, 120)),
          element('c', 'z', at(100, 210)),
        ],
      },
      element('d', 'y', at(500, 20), { sourceConnections: [connection('cd', 'd', 'e', 'r2')] }),
      element('e', 'z', at(500, 220)),
      element('f', 'y', at(700, 120)),
    ],
  };
  const copy = JSON.parse(JSON.stringify(view)) as DraftView;
  change(copy);
  return JSON.parse(JSON.stringify(copy)) as ViewInput;
}

const build = (view: ViewInput): Scene => buildScene(view, CONCEPTS, APPROXIMATE_MEASURE);

/** A scene with the children of one container in this order. */
const order = (scene: Scene, ids: readonly string[]): Scene =>
  reorderedScene(
    scene,
    ids.map((id, position) => ({ id, position })),
  );

/** What a scene draws, with the connections by ID: their order follows the stored lists. */
const drawn = (scene: Scene) => ({
  router: scene.router,
  objects: scene.objects.map(({ id, parentId, bounds, label }) => ({
    id,
    parentId,
    bounds,
    label,
  })),
  connections: [...scene.connections]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map(({ id, sourceId, targetId, bendpoints, hidden, points }) => ({
      id,
      sourceId,
      targetId,
      bendpoints,
      hidden,
      points,
    })),
});

/** The node with this ID in a stored view. */
function nodeIn(view: DraftView, id: string): DraftNode {
  const visit = (nodes: readonly DraftNode[] | undefined): DraftNode | undefined => {
    for (const node of nodes ?? []) {
      const found = node.id === id ? node : visit(node.children);
      if (found !== undefined) {
        return found;
      }
    }
    return undefined;
  };
  const found = visit(view.children);
  if (found === undefined) {
    throw new Error(`No node ${id}`);
  }
  return found;
}

const groupOf = (view: DraftView) => nodeIn(view, 'g') as DraftNode & { children: DraftNode[] };

describe('the scene that an own edit of a view leaves (#448)', () => {
  it('Order ▸: the children of the container in their new places', () => {
    const scene = build(stored());
    const after = reorderedScene(scene, [
      { id: 'b', position: 0 },
      { id: 'c', position: 1 },
      { id: 'a', position: 2 },
    ]);
    const view = stored((each) => {
      const group = groupOf(each);
      const [a, b, c] = group.children;
      group.children = [b, c, a].filter((node) => node !== undefined);
    });
    expect(drawn(after)).toEqual(drawn(build(view)));
  });

  it('Align and Match: new bounds, with what is nested in a moved container moving along', () => {
    const scene = build(stored());
    // b lined up with a's left edge and given a's width and height; the group moved and widened.
    const after = boundsScene(scene, [
      { id: 'b', bounds: { x: 30, y: 130, width: 200, height: 80 } },
      { id: 'g', bounds: { x: 50, y: 40, width: 450, height: 300 } },
    ]);
    const view = stored((each) => {
      nodeIn(each, 'b').bounds = { x: 20, y: 120, width: 200, height: 80 };
      nodeIn(each, 'g').bounds = { x: 50, y: 40, width: 450, height: 300 };
    });
    expect(drawn(after)).toEqual(drawn(build(view)));
  });

  it('Delete Bendpoints: the connection without them', () => {
    const after = bendpointsScene(build(stored()), [{ id: 'ca', bendpoints: [] }]);
    const view = stored((each) => {
      const [ca] = nodeIn(each, 'a').sourceConnections ?? [];
      if (ca !== undefined) {
        ca.bendpoints = [];
      }
    });
    expect(drawn(after)).toEqual(drawn(build(view)));
  });

  it('Delete from View: the object leaves with the connections attached to it', () => {
    const after = deletedScene(build(stored()), ['d']);
    const view = stored((each) => {
      each.children = (each.children ?? []).filter((node) => node.id !== 'd');
      nodeIn(each, 'a').sourceConnections = [connection('cb', 'a', 'f', 'r1')];
    });
    expect(drawn(after)).toEqual(drawn(build(view)));
  });

  it('Delete from View (keep children): the children go to the end of the view at their places', () => {
    const after = keptChildrenScene(
      build(stored()),
      [
        { id: 'a', containerId: undefined },
        { id: 'b', containerId: undefined },
        { id: 'c', containerId: undefined },
      ],
      ['g'],
    );
    const view = stored((each) => {
      const group = groupOf(each);
      const moved = group.children.map((child) => ({
        ...child,
        bounds: {
          ...at(0, 0),
          ...child.bounds,
          x: (child.bounds?.x ?? 0) + 10,
          y: (child.bounds?.y ?? 0) + 10,
        },
      }));
      each.children = [...(each.children ?? []).filter((node) => node.id !== 'g'), ...moved];
    });
    expect(drawn(after)).toEqual(drawn(build(view)));
  });

  it('Connection Router ▸ Manhattan: every connection routed with it', () => {
    const after = routerScene(build(stored()), 'manhattan');
    expect(drawn(after)).toEqual(drawn(build(stored((each) => (each.connectionRouterType = 2)))));
  });

  const sizeOf = () => ({ width: 120, height: 55 });

  it('a reconnect to another concept: every connection of the relationship in the view follows', () => {
    const own = reconnectedScene(build(stored()), 'ca', 'source', 'c', sizeOf);
    const view = stored((each) => {
      nodeIn(each, 'a').sourceConnections = [];
      nodeIn(each, 'c').sourceConnections = [
        connection('ca', 'c', 'd', 'r1', { bendpoints: BENT }),
        connection('cb', 'c', 'f', 'r1'),
      ];
    });
    expect(own?.connections).toEqual(['ca', 'cb']);
    expect(drawn(own?.scene ?? build(stored()))).toEqual(drawn(build(view)));
  });

  it('a reconnect to another component of the same concept: only the connection moves', () => {
    const own = reconnectedScene(build(stored()), 'ca', 'target', 'f', sizeOf);
    const view = stored((each) => {
      const [ca] = nodeIn(each, 'a').sourceConnections ?? [];
      if (ca !== undefined) {
        ca.target = 'f';
      }
    });
    expect(own?.connections).toEqual(['ca']);
    expect(drawn(own?.scene ?? build(stored()))).toEqual(drawn(build(view)));
  });

  it("a reconnect that makes a loop without bendpoints gives Archi's three", () => {
    const own = reconnectedScene(build(stored()), 'cd', 'target', 'd', sizeOf);
    const view = stored((each) => {
      nodeIn(each, 'd').sourceConnections = [
        connection('cd', 'd', 'd', 'r2', {
          bendpoints: [
            { startX: 0, startY: 60, endX: 0, endY: 60 },
            { startX: 100, startY: 60, endX: 100, endY: 60 },
            { startX: 100, startY: 0, endX: 100, endY: 0 },
          ],
        }),
      ];
    });
    expect(drawn(own?.scene ?? build(stored()))).toEqual(drawn(build(view)));
  });

  it('a turn of a relationship: its connections run the other way, their bendpoints turned', () => {
    const own = invertedScene(build(stored()), ['r1']);
    const view = stored((each) => {
      nodeIn(each, 'a').sourceConnections = [];
      nodeIn(each, 'd').sourceConnections = [
        connection('cd', 'd', 'e', 'r2'),
        connection('ca', 'd', 'a', 'r1', {
          bendpoints: [{ startX: -60, startY: 20, endX: 40, endY: 120 }],
        }),
      ];
      nodeIn(each, 'f').sourceConnections = [connection('cb', 'f', 'a', 'r1')];
    });
    expect(own.connections).toEqual(['ca', 'cb']);
    expect(drawn(own.scene)).toEqual(drawn(build(view)));
  });
});

describe('what an own edit changed on the scene, both ways (#566)', () => {
  const sizeOf = () => ({ width: 120, height: 55 });
  const edits: readonly (readonly [string, (scene: Scene) => Scene])[] = [
    [
      'Order ▸',
      (scene) =>
        reorderedScene(scene, [
          { id: 'b', position: 0 },
          { id: 'c', position: 1 },
          { id: 'a', position: 2 },
        ]),
    ],
    [
      'a move and a resize',
      (scene) =>
        boundsScene(scene, [
          { id: 'b', bounds: { x: 30, y: 130, width: 200, height: 80 } },
          { id: 'g', bounds: { x: 50, y: 40, width: 450, height: 300 } },
        ]),
    ],
    ['a nesting', (scene) => reparentObjects(scene, ['e'], 'g')],
    ['a drag out of a group', (scene) => reparentObjects(scene, ['b'], undefined)],
    ['Delete from View of an object', (scene) => deletedScene(scene, ['d'])],
    ['Delete from View of a group with what is in it', (scene) => deletedScene(scene, ['g'])],
    ['Delete from View of a connection', (scene) => deletedScene(scene, ['cb'])],
    [
      'Delete from View (keep children)',
      (scene) =>
        keptChildrenScene(
          scene,
          ['a', 'b', 'c'].map((id) => ({ id, containerId: undefined })),
          ['g'],
        ),
    ],
    ['Delete Bendpoints', (scene) => bendpointsScene(scene, [{ id: 'ca', bendpoints: [] }])],
    ['Connection Router ▸ Manhattan', (scene) => routerScene(scene, 'manhattan')],
    [
      'a reconnect',
      (scene) => reconnectedScene(scene, 'ca', 'source', 'c', sizeOf)?.scene ?? scene,
    ],
    ['a turn of a relationship', (scene) => invertedScene(scene, ['r1']).scene],
  ];

  it.each(edits)(
    '%s: an Undo gives the scene before it, and a Redo the one after',
    (_name, make) => {
      const before = build(stored());
      const after = make(before);
      const change = sceneChange(before, after);
      if (change === undefined) {
        throw new Error('The edit changes the scene.');
      }
      expect(drawn(after)).not.toEqual(drawn(before));
      const undone = changedScene(after, change, 'before');
      expect(drawn(undone)).toEqual(drawn(before));
      expect(drawn(changedScene(undone, change, 'after'))).toEqual(drawn(after));
      // A scene that is so already stays the same one.
      expect(changedScene(before, change, 'before')).toBe(before);
      expect(changedScene(after, change, 'after')).toBe(after);
    },
  );

  it('is nothing between two scenes that draw the same', () => {
    expect(sceneChange(build(stored()), build(stored()))).toBeUndefined();
  });

  it('is put on the scene as it is then, with what came or changed since', () => {
    const before = build(stored());
    const after = boundsScene(before, [
      { id: 'g', bounds: { x: 60, y: 40, width: 400, height: 300 } },
    ]);
    const change = sceneChange(before, after);
    /** Someone else moved b in the group, and put a note in it and one in the view. */
    const theirs = (view: DraftView) => {
      nodeIn(view, 'b').bounds = at(200, 150);
      const note = (id: string) =>
        ({ eClass: 'DiagramModelNote', id, content: '', bounds: at(5, 5) }) as DraftNode;
      groupOf(view).children.push(note('n'));
      view.children?.push(note('m'));
    };
    const now = build(
      stored((view) => {
        theirs(view);
        nodeIn(view, 'g').bounds = { x: 60, y: 40, width: 400, height: 300 };
      }),
    );
    // What is in the group goes back with it, at its place in it.
    expect(change && drawn(changedScene(now, change, 'before'))).toEqual(
      drawn(build(stored(theirs))),
    );
  });

  it('puts back the order of the children that it knew, with another one after them', () => {
    const before = build(stored());
    const after = deletedScene(before, ['a']);
    const change = sceneChange(before, after);
    const now = build(
      stored((view) => {
        groupOf(view).children = [
          nodeIn(view, 'c'),
          { eClass: 'DiagramModelNote', id: 'n', content: '', bounds: at(5, 5) } as DraftNode,
          nodeIn(view, 'b'),
        ];
      }),
    );
    const undone = change && changedScene(now, change, 'before');
    expect(undone?.objects.filter(({ parentId }) => parentId === 'g').map(({ id }) => id)).toEqual([
      'a',
      'b',
      'c',
      'n',
    ]);
  });

  it('shows nothing in a container that is gone, nor a connection without its end', () => {
    const before = build(stored());
    const change = sceneChange(before, deletedScene(before, ['a']));
    const without = deletedScene(before, ['a', 'g']);
    expect(change && drawn(changedScene(without, change, 'before'))).toEqual(drawn(without));
    const withoutEnd = deletedScene(before, ['a', 'd']);
    const undone = change && changedScene(withoutEnd, change, 'before');
    expect(undone?.connections.map(({ id }) => id)).toEqual(['cb']);
  });

  it('is known in full by a change on a scene that has all of its objects, and not by one that lacks one', () => {
    /** The group with a note more, which the screen did not show yet as the edits were made. */
    const whole = build(
      stored((view) => {
        const note = { eClass: 'DiagramModelNote', id: 'n', content: '', bounds: at(5, 5) };
        groupOf(view).children.push(note);
      }),
    );
    const screen = build(stored());
    const front = (scene: Scene, ids: readonly string[]) =>
      sceneChange(
        scene,
        reorderedScene(
          scene,
          ids.map((id, position) => ({ id, position })),
        ),
      );
    const keep = (scene: Scene, ids: readonly string[]) =>
      sceneChange(
        scene,
        keptChildrenScene(
          scene,
          ids.map((id) => ({ id, containerId: undefined })),
          ['g'],
        ),
      );
    for (const [onWhole, onScreen] of [
      [front(whole, ['b', 'c', 'n', 'a']), front(screen, ['b', 'c', 'a'])],
      [keep(whole, ['a', 'b', 'c', 'n']), keep(screen, ['a', 'b', 'c'])],
    ]) {
      if (onWhole === undefined || onScreen === undefined) {
        throw new Error('The edits change the scene.');
      }
      expect(knowsAllOf(onWhole, onScreen)).toBe(true);
      expect(knowsAllOf(onScreen, onScreen)).toBe(true);
      expect(knowsAllOf(onScreen, onWhole)).toBe(false);
    }
  });

  it('is made on another edit when it changed the same object, or orders a container that this one filled or emptied (#574)', () => {
    const nested = reparentObjects(build(stored()), ['a'], 'd');
    const nesting = sceneChange(build(stored()), nested);
    const moved = (id: string) => boundsScene(nested, [{ id, bounds: at(35, 45) }]);
    const later: readonly [string, Scene, boolean][] = [
      ['a move of the nested element', moved('a'), true],
      [
        'a delete of the group that held it, with what is in it',
        deletedScene(nested, ['g']),
        false,
      ],
      ['a delete of the element that holds it', deletedScene(nested, ['d']), true],
      ['an order of what is left in the group', order(nested, ['c', 'b']), true],
      ['a move of the element that holds it', moved('d'), false],
      ['a move of another element in the group', moved('b'), false],
      ['another element out of the group', reparentObjects(nested, ['b'], undefined), false],
      ['an order of the view', order(nested, ['e', 'g', 'd', 'f']), false],
    ];
    expect(
      later.map(([name, scene]) => {
        const change = sceneChange(nested, scene);
        return [name, change && nesting && madeOn(change, nesting)];
      }),
    ).toEqual(later.map(([name, , made]) => [name, made]));

    // A container without children before has a list of them only in the scene after the nesting.
    const both = reparentObjects(build(stored()), ['a', 'b'], 'd');
    const change = sceneChange(build(stored()), both);
    const ordered = sceneChange(both, order(both, ['b', 'a']));
    expect(change && ordered && madeOn(ordered, change)).toBe(true);
  });

  it('changes nothing of the scene of another view', () => {
    const before = build(stored());
    const change = sceneChange(before, deletedScene(before, ['a']));
    const other = build({ ...stored(), id: 'other' });
    expect(change && changedScene(other, change, 'after')).toBe(other);
  });
});

describe('the view as stored, drawn as the screen draws it (#566)', () => {
  /** The view with an image object at its default size in the group. */
  const withImage = (change?: (view: DraftView) => void) =>
    stored((view) => {
      groupOf(view).children.push({
        eClass: 'DiagramModelImage',
        id: 'i',
        imagePath: 'images/map.png',
        bounds: at(10, 200, -1, -1),
      } as DraftNode);
      change?.(view);
    });
  const images = new Map([['images/map.png', { href: 'map.png', width: 300, height: 100 }]]);
  const shown = buildScene(withImage(), CONCEPTS, APPROXIMATE_MEASURE, { images });
  const sizeOf = (view: ViewInput) => {
    const copy = JSON.parse(JSON.stringify(view)) as DraftView;
    return (id: string) => nodeIn(copy, id).bounds ?? {};
  };
  const objectOf = (scene: Scene, id: string) => scene.objects.find((each) => each.id === id);

  it('is the scene on the screen when nothing is stored otherwise', () => {
    const view = withImage();
    // The stored view has no images, so the image object has another size in it.
    expect(objectOf(build(view), 'i')?.bounds).not.toMatchObject({ width: 300, height: 100 });
    expect(drawnAsShown(build(view), shown, sizeOf(view))).toBe(shown);
  });

  it('has what is stored where it is stored, with the images and the default sizes of the screen', () => {
    const view = withImage((changed) => {
      nodeIn(changed, 'g').bounds = at(70, 60, 400, 300);
      nodeIn(changed, 'b').bounds = at(5, 5, 200, 80);
      const group = groupOf(changed);
      group.children = [...group.children].reverse();
      group.children.push({
        eClass: 'DiagramModelNote',
        id: 'n',
        content: '',
        bounds: at(5, 5),
      } as DraftNode);
    });
    const asStored = build(view);
    const scene = drawnAsShown(asStored, shown, sizeOf(view));
    const places = ({ objects }: Scene) =>
      objects.map(({ id, parentId, bounds }) => ({ id, parentId, x: bounds.x, y: bounds.y }));
    expect(places(scene)).toEqual(places(asStored));
    expect(objectOf(scene, 'i')?.bounds).toMatchObject({ width: 300, height: 100 });
    expect(objectOf(scene, 'i')?.drawing.image).toMatchObject({ href: 'map.png' });
    // A size that is stored is no default one.
    expect(objectOf(scene, 'b')?.bounds).toMatchObject({ width: 200, height: 80 });
    expect(objectOf(scene, 'n')).toEqual(objectOf(asStored, 'n'));
  });

  it('lacks what is not stored any more', () => {
    const view = withImage((changed) => {
      const group = groupOf(changed);
      group.children = group.children.filter(({ id }) => id !== 'a');
    });
    const scene = drawnAsShown(build(view), shown, sizeOf(view));
    expect(objectOf(scene, 'a')).toBeUndefined();
    expect(scene.connections.map(({ id }) => id)).toEqual(
      build(view).connections.map(({ id }) => id),
    );
  });
});

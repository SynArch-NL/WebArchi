// The scene of a view after a read keeps what did not change (performance plan D1, #210): equal
// input gives the same objects, a moved object keeps its figure and its label, the lines whose
// jumps change are new, an object moved into another container is new, and an image loaded
// again from another address draws its object again.

import {
  APPROXIMATE_MEASURE,
  buildScene,
  type Bounds,
  type Scene,
  type SceneConcept,
  type SceneImage,
  type ViewInput,
  type ViewNode,
} from '@webarchi/notation';
import { describe, expect, it } from 'vitest';

import { keepUnchanged, sceneKeeper } from '../src/views/keepScene.ts';

const at = (x: number, y: number, width: number, height: number): Bounds => ({
  x,
  y,
  width,
  height,
});

const CONCEPTS: ReadonlyMap<string, SceneConcept> = new Map([
  ['actor', { type: 'BusinessActor', name: 'Customer' }],
  ['about', { type: 'AssociationRelationship', name: '', directed: false }],
]);

function element(id: string, bounds: Bounds, extra: Partial<ViewNode> = {}): ViewNode {
  return { eClass: 'DiagramModelArchimateObject', id, archimateElement: 'actor', bounds, ...extra };
}

const build = (view: ViewInput, images?: ReadonlyMap<string, SceneImage>) =>
  buildScene(
    structuredClone(view),
    CONCEPTS,
    APPROXIMATE_MEASURE,
    images === undefined ? {} : { images },
  );

/**
 * A grid of 5 by 5 objects, each connected to the object two columns on and one row down, and to
 * the one below it, so that many lines cross and jump; `moved` puts one object elsewhere.
 */
function grid(moved?: { readonly id: string; readonly x: number; readonly y: number }): ViewInput {
  const children: ViewNode[] = [];
  for (let row = 0; row < 5; row += 1) {
    for (let column = 0; column < 5; column += 1) {
      const id = `o-${String(row)}-${String(column)}`;
      const targets = [
        row < 4 && column < 3 ? `o-${String(row + 1)}-${String(column + 2)}` : undefined,
        row < 4 ? `o-${String(row + 1)}-${String(column)}` : undefined,
      ].filter((target) => target !== undefined);
      const place =
        moved?.id === id ? at(moved.x, moved.y, 120, 55) : at(column * 160, row * 120, 120, 55);
      children.push(
        element(id, place, {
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
  return { id: 'v', children };
}

const byId = <T extends { readonly id: string }>(items: readonly T[]) =>
  new Map(items.map((item) => [item.id, item]));

describe('the scene kept after a read', () => {
  it('keeps every object and connection of a scene built again from equal input', () => {
    const before = build(grid());
    const after = keepUnchanged(before, build(grid()));
    expect(after.objects).toBe(before.objects);
    expect(after.connections).toBe(before.connections);
  });

  it('keeps the other objects after a move, and the moved one keeps its figure and label', () => {
    const before = build(grid());
    const after = keepUnchanged(before, build(grid({ id: 'o-2-2', x: 337, y: 219 })));
    const earlier = byId(before.objects);
    for (const object of after.objects) {
      if (object.id === 'o-2-2') {
        expect(object).not.toBe(earlier.get(object.id));
        expect(object.bounds).toEqual(at(337, 219, 120, 55));
        // The engine only moves its node.
        expect(object.figure).toBe(earlier.get(object.id)?.figure);
        expect(object.label).toBe(earlier.get(object.id)?.label);
      } else {
        expect(object).toBe(earlier.get(object.id));
      }
    }
  });

  it('keeps a connection only when it is equal as a whole, and draws again the lines whose jumps change', () => {
    const before = build(grid());
    const next = build(grid({ id: 'o-0-4', x: 340, y: 330 }));
    const after = keepUnchanged(before, next);
    const earlier = byId(before.connections);
    let jumpsChanged = 0;
    for (const connection of after.connections) {
      const old = earlier.get(connection.id);
      const equal = JSON.stringify(old) === JSON.stringify(connection);
      expect(connection === old).toBe(equal);
      const touches = connection.sourceId === 'o-0-4' || connection.targetId === 'o-0-4';
      if (!touches && !equal) {
        // Its route stayed, and a moved route now crosses it or no longer does.
        expect(connection.points).toEqual(old?.points);
        jumpsChanged += 1;
      }
    }
    expect(jumpsChanged).toBeGreaterThan(0);
    // Most lines lie far from the move and stay.
    expect(
      after.connections.filter((each) => each === earlier.get(each.id)).length,
    ).toBeGreaterThan(after.connections.length / 2);
  });

  it('makes an object moved into another container a new object, at the same place', () => {
    const outside: ViewInput = {
      id: 'v',
      children: [
        { eClass: 'DiagramModelGroup', id: 'g', name: 'Group', bounds: at(0, 0, 400, 300) },
        element('a', at(100, 100, 120, 55)),
      ],
    };
    const inside: ViewInput = {
      id: 'v',
      children: [
        {
          eClass: 'DiagramModelGroup',
          id: 'g',
          name: 'Group',
          bounds: at(0, 0, 400, 300),
          children: [element('a', at(100, 100, 120, 55))],
        },
      ],
    };
    const before = build(outside);
    const after = keepUnchanged(before, build(inside));
    const moved = after.objects.find((object) => object.id === 'a');
    expect(moved?.bounds).toEqual(before.objects.find((object) => object.id === 'a')?.bounds);
    expect(moved?.parentId).toBe('g');
    expect(moved).not.toBe(before.objects.find((object) => object.id === 'a'));
  });

  it('draws again an object whose image was loaded again from another address', () => {
    const view: ViewInput = {
      id: 'v',
      children: [
        {
          eClass: 'DiagramModelImage',
          id: 'i',
          imagePath: 'images/a.png',
          bounds: at(0, 0, 64, 64),
        },
        element('a', at(100, 100, 120, 55)),
      ],
    };
    const first = new Map([['images/a.png', { href: '/image?path=a', width: 64, height: 64 }]]);
    const again = new Map([
      ['images/a.png', { href: '/image?path=a&load=1', width: 64, height: 64 }],
    ]);
    const before = build(view, first);
    const after = keepUnchanged(before, build(view, again));
    expect(after.objects.find((object) => object.id === 'i')).not.toBe(
      before.objects.find((object) => object.id === 'i'),
    );
    expect(after.objects.find((object) => object.id === 'a')).toBe(
      before.objects.find((object) => object.id === 'a'),
    );
  });

  it('keeps nothing of another view, and keeps per view through its keeper', () => {
    const before = build(grid());
    const other = build({ ...grid(), id: 'w' });
    expect(keepUnchanged(before, other)).toBe(other);
    expect(keepUnchanged(undefined, before)).toBe(before);

    const keep = sceneKeeper();
    const first: Scene = keep(build(grid()));
    const second = keep(build(grid()));
    expect(second.objects).toBe(first.objects);
  });
});

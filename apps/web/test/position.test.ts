// Order and position in a view (iteration 11): Archi's ObjectPositionAction on the children of a
// container, and GEF's alignment and matching, as pure geometry on the scene of the fixtures.

import { buildScene, type SceneConcept, type TextMeasure } from '@webarchi/notation';
import { describe, expect, it } from 'vitest';

import { alignedBounds, matchedBounds, reordered } from '../src/workbench/views/position.ts';
import * as fixtures from './fixtures/archisurance.ts';

const LAYERED = '4056';
const MONO: TextMeasure = { width: (text) => text.length, lineHeight: () => 10, ascent: () => 8 };
const content = fixtures.views[LAYERED];
if (content === undefined) {
  throw new Error('No Layered View');
}
const scene = buildScene(
  content.view,
  new Map<string, SceneConcept>(content.concepts.map((each) => [each.id, each])),
  MONO,
  { labels: new Map(Object.entries(content.labels)) },
);
/** The group External Roles and Actors, with Insurant and Client in it. */
const GROUP = '4065';
const siblings = scene.objects.filter((object) => object.parentId === GROUP).map((each) => each.id);
const objectOf = (id: string) => {
  const object = scene.objects.find((each) => each.id === id);
  if (object === undefined) {
    throw new Error(`No object ${id}`);
  }
  return object;
};

describe('Order ▸ on the children of a container (ObjectPositionAction)', () => {
  const last = siblings.at(-1) ?? '';
  const first = siblings[0] ?? '';

  it('sends the last child to the back, giving every child of the container its new place', () => {
    expect(siblings.length).toBeGreaterThanOrEqual(2);
    expect(reordered(scene, [last], 'sendToBack')).toEqual(
      [last, ...siblings.slice(0, -1)].map((id, position) => ({ id, position })),
    );
    expect(reordered(scene, [last], 'sendBackward')).toEqual(
      [...siblings.slice(0, -2), last, siblings.at(-2)].map((id, position) => ({ id, position })),
    );
  });

  it('moves nothing that is at its end already, nor a connection', () => {
    expect(reordered(scene, [last], 'bringToFront')).toEqual([]);
    expect(reordered(scene, [last], 'bringForward')).toEqual([]);
    expect(reordered(scene, [first], 'sendToBack')).toEqual([]);
    const connection = scene.connections[0]?.id ?? '';
    expect(reordered(scene, [connection], 'bringToFront')).toEqual([]);
  });

  it('moves several selected objects one after the other, as a compound of PositionCommands', () => {
    // Both to the front, in the order of the selection: the first selected ends up before the last.
    expect(reordered(scene, [first, last], 'bringToFront')).toEqual(
      [...siblings.slice(1, -1), first, last].map((id, position) => ({ id, position })),
    );
  });
});

describe('Position ▸ Align and Match (GEF)', () => {
  const [a, b] = siblings;
  const primary = objectOf(a ?? '');
  const other = objectOf(b ?? '');

  it('lines the others up with the primary selection, which stays', () => {
    expect(alignedBounds([primary, other], primary, 'alignLeft')).toEqual([
      { object: other, bounds: { ...other.bounds, x: primary.bounds.x } },
    ]);
    expect(alignedBounds([primary, other], primary, 'alignRight')).toEqual([
      {
        object: other,
        bounds: {
          ...other.bounds,
          x: primary.bounds.x + primary.bounds.width - other.bounds.width,
        },
      },
    ]);
    // A shorter object lower down takes the middle of the primary selection.
    const shorter = { ...other, bounds: { ...other.bounds, y: other.bounds.y + 7, height: 25 } };
    expect(alignedBounds([primary, shorter], primary, 'alignMiddle')).toEqual([
      {
        object: shorter,
        bounds: {
          ...shorter.bounds,
          y: Math.round(primary.bounds.y + (primary.bounds.height - 25) / 2),
        },
      },
    ]);
    // Already aligned: nothing to do.
    expect(alignedBounds([primary, other], primary, 'alignTop')).toEqual(
      other.bounds.y === primary.bounds.y
        ? []
        : [{ object: other, bounds: { ...other.bounds, y: primary.bounds.y } }],
    );
  });

  it('gives the others the width, the height, or the size of the primary selection', () => {
    const wider = { ...primary, bounds: { ...primary.bounds, width: primary.bounds.width + 30 } };
    expect(matchedBounds([wider, other], wider, 'matchWidth')).toEqual([
      { object: other, bounds: { ...other.bounds, width: wider.bounds.width } },
    ]);
    expect(matchedBounds([wider, other], wider, 'matchSize')).toEqual([
      {
        object: other,
        bounds: { ...other.bounds, width: wider.bounds.width, height: wider.bounds.height },
      },
    ]);
    expect(
      matchedBounds([primary, { ...other, bounds: primary.bounds }], primary, 'matchHeight'),
    ).toEqual([]);
  });
});

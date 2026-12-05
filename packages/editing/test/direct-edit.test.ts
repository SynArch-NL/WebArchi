// Direct editing of labels (iteration 11): what the edit of an object or connection changes, as
// Archi's edit parts decide it, on the scene of the fixtures.

import {
  buildScene,
  type SceneConcept,
  type TextMeasure,
  type ViewInput,
  type ViewNode,
} from '@webarchi/notation';
import { describe, expect, it } from 'vitest';

import { labelEditOf, labelEditOperation } from '../src/direct-edit.ts';
import * as fixtures from './fixtures/archisurance-views.ts';

const LAYERED = '4056';
const MONO: TextMeasure = { width: (text) => text.length, lineHeight: () => 10, ascent: () => 8 };
const content = fixtures.views[LAYERED];
if (content === undefined) {
  throw new Error('No Layered View');
}
const concepts = new Map<string, SceneConcept>(content.concepts.map((each) => [each.id, each]));
const stored = content.view as unknown as ViewInput & { children?: ViewNode[] };
const scene = buildScene(
  // A note with a plain connection, a legend, and a reference beside the stored objects, which
  // the Layered View lacks.
  {
    ...stored,
    children: [
      ...(stored.children ?? []),
      {
        eClass: 'DiagramModelNote',
        id: 'note',
        bounds: { x: 900, y: 20, width: 185, height: 80 },
        // A plain connection to the reference.
        sourceConnections: [
          { eClass: 'DiagramModelConnection', id: 'plain', source: 'note', target: 'ref' },
        ],
      },
      {
        eClass: 'DiagramModelNote',
        id: 'legend',
        name: 'Legend',
        features: [{ name: 'legend', value: 'display=15' }],
        bounds: { x: 1100, y: 20, width: 210, height: 320 },
      },
      {
        eClass: 'DiagramModelReference',
        id: 'ref',
        referencedModel: 'other',
        bounds: { x: 900, y: 120, width: 120, height: 55 },
      },
    ],
  },
  concepts,
  MONO,
  { labels: new Map(Object.entries(content.labels)) },
);
const texts = {
  conceptName: (id: string) => concepts.get(id)?.name ?? '',
  componentText: (id: string, field: string) => `${id}.${field}`,
  textAlignment: (id: string) => (id === '4065' ? 1 : undefined),
};
const objectShowing = (elementId: string) => {
  const object = scene.objects.find((each) => each.elementId === elementId);
  if (object === undefined) {
    throw new Error(`Nothing shows ${elementId}`);
  }
  return object;
};

describe('what a direct edit changes', () => {
  it("edits the name of an element's concept, in the object's bounds", () => {
    const client = objectShowing('1337');
    expect(labelEditOf(scene, client.id, texts)).toEqual({
      id: client.id,
      kind: 'object',
      target: { kind: 'concept', id: '1337', conceptKind: 'element' },
      field: 'name',
      text: 'Client',
      multiLine: false,
      bounds: client.bounds,
      textAlignment: 2,
    });
  });

  it("edits a group's own name, left-aligned as the group's text, and a note's content in lines", () => {
    expect(labelEditOf(scene, '4065', texts)).toMatchObject({
      target: { kind: 'component', id: '4065' },
      field: 'name',
      text: '4065.name',
      multiLine: false,
      textAlignment: 1,
    });
    expect(labelEditOf(scene, 'note', texts)).toMatchObject({
      target: { kind: 'component', id: 'note' },
      field: 'content',
      text: 'note.content',
      multiLine: true,
    });
  });

  it('edits nothing of a reference, a legend, and what is not in the scene', () => {
    expect(labelEditOf(scene, 'ref', texts)).toBeUndefined();
    expect(labelEditOf(scene, 'legend', texts)).toBeUndefined();
    expect(labelEditOf(scene, 'missing', texts)).toBeUndefined();
  });

  it("edits the name of a connection's relationship", () => {
    const connection = scene.connections.find((each) => each.relationshipId !== undefined);
    if (connection?.relationshipId === undefined) {
      throw new Error('No connection of a relationship');
    }
    const edit = labelEditOf(scene, connection.id, texts);
    expect(edit).toMatchObject({
      kind: 'connection',
      target: { kind: 'concept', id: connection.relationshipId, conceptKind: 'relationship' },
      field: 'name',
      multiLine: false,
    });
  });

  // Two notes side by side, 200 apart, joined by a plain connection whose route runs along y 25
  // from x 100 to x 300: the places below are read from that drawing, not computed as the code
  // computes them (#328).
  const between = (
    connection: Record<string, unknown>,
    right = { x: 300, y: 0, width: 100, height: 50 },
  ) =>
    buildScene(
      {
        ...stored,
        children: [
          {
            eClass: 'DiagramModelNote',
            id: 'left',
            bounds: { x: 0, y: 0, width: 100, height: 50 },
            sourceConnections: [
              {
                eClass: 'DiagramModelConnection',
                id: 'line',
                source: 'left',
                target: 'right',
                ...connection,
              },
            ],
          },
          {
            eClass: 'DiagramModelNote',
            id: 'right',
            bounds: right,
          },
        ],
      },
      concepts,
      MONO,
    );
  // The text position and the relative position go to the edit as the view stores them, as the
  // web reads them.
  const centreOf = (
    built: ReturnType<typeof buildScene>,
    textPosition?: number,
    textRelativePosition?: number,
  ) => {
    const bounds = labelEditOf(built, 'line', {
      ...texts,
      textPosition: () => textPosition,
      textRelativePosition: () => textRelativePosition,
    })?.bounds;
    if (bounds === undefined) {
      throw new Error('No edit of the connection');
    }
    expect(bounds).toMatchObject({ width: 120, height: 20 });
    return { x: bounds.x + 60, y: bounds.y + 10 };
  };

  it('puts the editor of a connection without bendpoints on its middle, not on an end', () => {
    const centre = centreOf(between({}));
    expect(Math.abs(centre.x - 200)).toBeLessThanOrEqual(1);
    expect(centre.y).toBe(25);
  });

  it('puts the editor of a connection with one bendpoint on that bendpoint', () => {
    // 100 below the middle between the two centres.
    const built = between({
      bendpoints: [{ startX: 150, startY: 100, endX: -150, endY: 100 }],
    });
    expect(centreOf(built)).toEqual({ x: 200, y: 125 });
  });

  it('puts the editor of a connection on its label, also at an end of the route', () => {
    // In the middle the label is centred on the route's middle.
    const middle = centreOf(between({ name: 'flows' }));
    expect(Math.abs(middle.x - 200)).toBeLessThanOrEqual(1);
    expect(Math.abs(middle.y - 25)).toBeLessThanOrEqual(1);
    // At the source the label begins just past the left note, at the target it ends just before
    // the right one: the editor is in that half of the gap.
    const atSource = centreOf(between({ name: 'flows', textPosition: 0 }));
    expect(atSource.x).toBeGreaterThan(100);
    expect(atSource.x).toBeLessThan(150);
    const atTarget = centreOf(between({ name: 'flows', textPosition: 2 }));
    expect(atTarget.x).toBeGreaterThan(250);
    expect(atTarget.x).toBeLessThan(300);
  });

  // A label at an end of a line that leaves a figure's side sits 14 along the line from the end and
  // 4 beside it: below a line that leaves a left or right side, right of one that leaves a top or
  // bottom side (Archi 5.5's images of the formatting model, iteration 13). A connection without a
  // text has no width to its label, so its editor is centred on where the label's text begins at
  // the source and ends at the target, half an editor below the label's top (#368).
  it('puts the editor of a connection without a text where its label would be, at either end', () => {
    // The route runs along y 25 from x 100 to x 300: the label's top is at y 29, its text begins
    // at x 114 at the source and ends at x 286 at the target.
    expect(centreOf(between({ textPosition: 0 }), 0)).toEqual({ x: 114, y: 39 });
    expect(centreOf(between({ textPosition: 2 }), 2)).toEqual({ x: 286, y: 39 });
    // The same with a name that is not shown: its label is placed, empty, as Archi places it.
    const hidden = { name: 'flows', features: [{ name: 'nameVisible', value: 'false' }] };
    expect(centreOf(between({ ...hidden, textPosition: 2 }), 2)).toEqual({ x: 286, y: 39 });
    // In the middle, or without a stored position, it stays on the middle of the route.
    expect(centreOf(between({ textPosition: 1 }), 1)).toEqual(centreOf(between({})));
  });

  it('puts the editor of a connection without a text by the side its line leaves, also above and below', () => {
    // A note 150 below the other: the route runs along x 50 from y 50 to y 200, so the label's
    // left edge is at x 54, its top at y 64 at the source and its bottom at y 186 at the target.
    const below = { x: 0, y: 200, width: 100, height: 50 };
    expect(centreOf(between({ textPosition: 0 }, below), 0)).toEqual({ x: 54, y: 74 });
    expect(centreOf(between({ textPosition: 2 }, below), 2)).toEqual({ x: 54, y: 176 });
  });

  // In the middle, a label with a relative position other than the centre sits 5 beside the middle
  // of the route: its bottom 5 above it (north), its top 5 below it (south), its left edge 5 right
  // of it (east), its right edge 5 left of it (west), as Archi's relative locator places it
  // (iteration 13). Without a text the label has no width and is one editor high, 20, so the
  // editor's centre is 15 above or below the middle, or 5 beside it, where the text then begins or
  // ends (#368).
  it('puts the editor of a connection without a text in the middle by its relative position', () => {
    const middle = centreOf(between({}));
    const at = (relative: number) =>
      centreOf(
        between({
          textPosition: 1,
          features: [{ name: 'textRelativePosition', value: String(relative) }],
        }),
        1,
        relative,
      );
    expect(at(2)).toEqual(middle);
    expect(at(1)).toEqual({ x: middle.x, y: middle.y - 15 });
    expect(at(4)).toEqual({ x: middle.x, y: middle.y + 15 });
    expect(at(16)).toEqual({ x: middle.x + 5, y: middle.y });
    expect(at(8)).toEqual({ x: middle.x - 5, y: middle.y });
    expect(at(17)).toEqual({ x: middle.x + 5, y: middle.y - 15 });
    expect(at(12)).toEqual({ x: middle.x - 5, y: middle.y + 15 });
    // Without a stored relative position it is centred on the middle, as the scene's default.
    expect(centreOf(between({ textPosition: 1 }), 1, undefined)).toEqual(middle);
  });

  it('commits a name as a rename and a content as a setContent, at the expected version', () => {
    const client = objectShowing('1337');
    const name = labelEditOf(scene, client.id, texts);
    const note = labelEditOf(scene, 'note', texts);
    if (name === undefined || note === undefined) {
      throw new Error('No edits');
    }
    expect(labelEditOperation(name, 'Customer', 'v1')).toEqual({
      type: 'rename',
      target: { kind: 'concept', id: '1337' },
      name: 'Customer',
      expected: 'v1',
    });
    expect(labelEditOperation(note, 'Two\nlines', 'v2')).toEqual({
      type: 'setContent',
      target: { kind: 'component', id: 'note' },
      content: 'Two\nlines',
      expected: 'v2',
    });
  });
});

describe('the font of the direct editor (iteration 13)', () => {
  it("takes the font and font colour of the figure, as Archi's cell editors do", () => {
    const client = objectShowing('1337');
    const edit = labelEditOf(scene, client.id, {
      ...texts,
      font: (id) => (id === client.id ? { font: '1|Arial|11.0|1|', fontColour: '#00008b' } : {}),
    });
    expect(edit).toMatchObject({ font: '1|Arial|11.0|1|', fontColour: '#00008b' });
    // Without a font of its own, the editor shows the default view font.
    const other = labelEditOf(scene, objectShowing('1368').id, { ...texts, font: () => ({}) });
    expect(other).not.toHaveProperty('font');
    expect(other).not.toHaveProperty('fontColour');
  });

  it('takes the font and font colour of a plain connection too', () => {
    const edit = labelEditOf(scene, 'plain', {
      ...texts,
      font: (id) => (id === 'plain' ? { font: '1|Arial|18.0|1|', fontColour: '#ff0000' } : {}),
    });
    expect(edit).toMatchObject({
      kind: 'connection',
      target: { kind: 'component', id: 'plain' },
      font: '1|Arial|18.0|1|',
      fontColour: '#ff0000',
    });
  });
});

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

import { labelEditOf, labelEditOperation } from '../src/workbench/views/directEdit.ts';
import * as fixtures from './fixtures/archisurance.ts';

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

  it("edits the name of a connection's relationship, around the middle of its route", () => {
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
    const middle = connection.points[Math.floor(connection.points.length / 2)];
    expect(edit?.bounds).toEqual({
      x: (middle?.x ?? 0) - 60,
      y: (middle?.y ?? 0) - 10,
      width: 120,
      height: 20,
    });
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

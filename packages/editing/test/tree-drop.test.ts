// Dropping objects of the model tree on a view (iteration 11): the plan of the drop as Archi's
// ArchimateDNDEditPolicy adds the objects, as a pure function of the drag, the scene, and the point.

import { buildScene, defaultSize, type SceneConcept, type TextMeasure } from '@webarchi/notation';
import { describe, expect, it } from 'vitest';

import {
  draggedObjects,
  dropPlan,
  isTreeDragOf,
  TREE_DRAG_FORMAT,
  treeDragModelFormat,
  type DropInput,
  type KnownRelationship,
} from '../src/tree-drop.ts';
import * as fixtures from './fixtures/archisurance-views.ts';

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
  {
    views: new Map(content.views.map((each) => [each.id, { type: each.type, name: each.name }])),
    labels: new Map(Object.entries(content.labels)),
  },
);
/** The object of the view that shows an element. */
const objectShowing = (elementId: string) => {
  const object = scene.objects.find((each) => each.elementId === elementId);
  if (object === undefined) {
    throw new Error(`Nothing shows ${elementId}`);
  }
  return object;
};

/** Customer (521), a business role not in the Layered View, served by five shown services. */
const CUSTOMER = '521';
const SERVED_BY = ['1202', '1226', '1214', '1196', '1208'];
const serving = (index: number): KnownRelationship => ({
  id: `serving-${String(index)}`,
  type: 'ServingRelationship',
  source: { id: SERVED_BY[index] ?? '', kind: 'element' },
  target: { id: CUSTOMER, kind: 'element' },
});
const customerRelations: KnownRelationship[] = [
  ...SERVED_BY.map((_, index) => serving(index)),
  // To an element outside the view: no connection.
  {
    id: 'flow-away',
    type: 'FlowRelationship',
    source: { id: CUSTOMER, kind: 'element' },
    target: { id: '477', kind: 'element' },
  },
];

function plan(input: Partial<DropInput> & Pick<DropInput, 'dragged'>) {
  let next = 0;
  return dropPlan({
    viewId: LAYERED,
    scene,
    containerId: undefined,
    at: { x: 500, y: 600 },
    relationships: new Map([[CUSTOMER, customerRelations]]),
    copy: false,
    newId: () => `new-${String(++next)}`,
    ...input,
  });
}
const element = (id: string, type = 'BusinessRole') => ({ id, kind: 'element' as const, type });
interface Added {
  components: { container: unknown; object: Record<string, unknown> }[];
}
const componentsOf = (result: ReturnType<typeof plan>) => (result?.operation as Added).components;

describe('the plan of a drop on a view', () => {
  it('adds an element at the drop point with its default size, and its connections to the shown objects', () => {
    const result = plan({
      dragged: { modelId: fixtures.MODEL_ID, items: [element(CUSTOMER)] },
    });
    expect(result?.objectIds).toEqual(['new-1']);
    expect(result?.operation.type).toBe('addComponents');
    const components = componentsOf(result);
    expect(components[0]).toEqual({
      container: { kind: 'view', id: LAYERED },
      object: {
        eClass: 'DiagramModelArchimateObject',
        id: 'new-1',
        archimateElement: CUSTOMER,
        bounds: { x: 500, y: 600, ...defaultSize('DiagramModelArchimateObject', 'BusinessRole') },
      },
    });
    const connections = components.slice(1);
    expect(connections).toHaveLength(SERVED_BY.length);
    expect(connections[0]).toEqual({
      container: { kind: 'component', id: objectShowing('1202').id },
      object: {
        eClass: 'DiagramModelArchimateConnection',
        id: 'new-2',
        archimateRelationship: 'serving-0',
        source: objectShowing('1202').id,
        target: 'new-1',
      },
    });
  });

  it('adds no connections to a dropped element when the drop is a copy', () => {
    const result = plan({
      dragged: { modelId: fixtures.MODEL_ID, items: [element(CUSTOMER)] },
      copy: true,
    });
    expect(componentsOf(result)).toHaveLength(1);
  });

  it('places several elements 150 apart, and wraps them after 400 into rows 100 apart', () => {
    const result = plan({
      dragged: {
        modelId: fixtures.MODEL_ID,
        items: ['e1', 'e2', 'e3', 'e4', 'e5', 'e1'].map((id) => element(id)),
      },
      at: { x: 100, y: 50 },
    });
    expect(componentsOf(result).map((each) => each.object.bounds)).toMatchObject([
      { x: 100, y: 50 },
      { x: 250, y: 50 },
      { x: 400, y: 50 },
      { x: 100, y: 150 },
      { x: 250, y: 150 },
    ]);
  });

  it('adds a relationship as a connection, bringing the end that the view lacks, also as a copy', () => {
    const result = plan({
      dragged: { modelId: fixtures.MODEL_ID, items: [{ id: 'serving-0', kind: 'relationship' }] },
      relationships: new Map([['serving-0', [serving(0)]]]),
      copy: true,
    });
    expect(componentsOf(result).map((each) => each.object)).toMatchObject([
      { eClass: 'DiagramModelArchimateObject', archimateElement: CUSTOMER, id: 'new-1' },
      {
        eClass: 'DiagramModelArchimateConnection',
        archimateRelationship: 'serving-0',
        source: objectShowing('1202').id,
        target: 'new-1',
      },
    ]);
    expect(result?.objectIds).toEqual(['new-1']);
  });

  it('adds nothing for a relationship whose connection the view shows already, or for a folder', () => {
    const shown = scene.connections.find((each) => each.relationshipId !== undefined);
    if (shown?.relationshipId === undefined) {
      throw new Error('No connection of a relationship');
    }
    const source = scene.objects.find((each) => each.id === shown.sourceId)?.elementId ?? '';
    const target = scene.objects.find((each) => each.id === shown.targetId)?.elementId ?? '';
    const relation: KnownRelationship = {
      id: shown.relationshipId,
      type: shown.relationshipClass ?? '',
      source: { id: source, kind: 'element' },
      target: { id: target, kind: 'element' },
    };
    expect(
      plan({
        dragged: {
          modelId: fixtures.MODEL_ID,
          items: [
            { id: relation.id, kind: 'relationship' },
            { id: 'folder', kind: 'folder' },
          ],
        },
        relationships: new Map([[relation.id, [relation]]]),
      }),
    ).toBeUndefined();
  });

  it('adds a view as a reference, never the view itself', () => {
    const result = plan({
      dragged: {
        modelId: fixtures.MODEL_ID,
        items: [
          { id: LAYERED, kind: 'view' },
          { id: 'other-view', kind: 'view' },
        ],
      },
    });
    expect(componentsOf(result).map((each) => each.object)).toEqual([
      {
        eClass: 'DiagramModelReference',
        id: 'new-1',
        referencedModel: 'other-view',
        bounds: { x: 500, y: 600, ...defaultSize('DiagramModelReference') },
      },
    ]);
  });

  it('puts the objects into the container under the pointer, with bounds relative to it', () => {
    const group = scene.objects.find((each) => each.eClass === 'DiagramModelGroup');
    if (group === undefined) {
      throw new Error('No group');
    }
    const result = plan({
      dragged: { modelId: fixtures.MODEL_ID, items: [element('e1')] },
      containerId: group.id,
      at: { x: group.bounds.x + 30, y: group.bounds.y + 40 },
    });
    expect(componentsOf(result)).toMatchObject([
      {
        container: { kind: 'component', id: group.id },
        object: { bounds: { x: 30, y: 40 } },
      },
    ]);
  });
});

describe('the drag data of the tree', () => {
  const transfer = (types: string[], data: string) =>
    ({ types, getData: () => data }) as unknown as DataTransfer;

  it('reads the dragged objects of the tree, and nothing from another drag', () => {
    const data = JSON.stringify({ modelId: 'm', items: [{ id: '1', kind: 'element' }] });
    expect(draggedObjects(transfer([TREE_DRAG_FORMAT], data))).toEqual({
      modelId: 'm',
      items: [{ id: '1', kind: 'element' }],
    });
    expect(draggedObjects(transfer(['text/plain'], 'hello'))).toBeUndefined();
    expect(draggedObjects(transfer([TREE_DRAG_FORMAT], 'not json'))).toBeUndefined();
    expect(draggedObjects(transfer([TREE_DRAG_FORMAT], '{"items":[]}'))).toBeUndefined();
  });

  it('names the model of a drag in a type that a dragover reads, whatever the case of its ID (#414)', () => {
    const own = treeDragModelFormat('Model-1');
    // The browser lowercases a type: the ID is in it as hexadecimal digits, so it stays itself.
    expect(own).toBe(own.toLowerCase());
    expect(own).not.toBe(treeDragModelFormat('model-1'));
    expect(isTreeDragOf([TREE_DRAG_FORMAT, own], 'Model-1')).toBe(true);
    expect(isTreeDragOf([TREE_DRAG_FORMAT, own], 'model-1')).toBe(false);
    expect(isTreeDragOf([TREE_DRAG_FORMAT, treeDragModelFormat('other')], 'Model-1')).toBe(false);
    // Neither the objects without their model nor the model without its objects.
    expect(isTreeDragOf([TREE_DRAG_FORMAT], 'Model-1')).toBe(false);
    expect(isTreeDragOf([own], 'Model-1')).toBe(false);
  });
});

describe('the plan of a drop, after the Codex review', () => {
  const self = (id: string): KnownRelationship => ({
    id: 'self',
    type: 'FlowRelationship',
    source: { id, kind: 'element', type: 'BusinessProcess' },
    target: { id, kind: 'element', type: 'BusinessProcess' },
  });

  it('brings two objects for a relationship of an element to itself, when the view shows none', () => {
    const result = plan({
      dragged: { modelId: fixtures.MODEL_ID, items: [{ id: 'self', kind: 'relationship' }] },
      relationships: new Map([['self', [self('loop')]]]),
    });
    const objects = componentsOf(result).map((each) => each.object);
    expect(objects.filter((each) => each.eClass === 'DiagramModelArchimateObject')).toHaveLength(2);
    // Both directions between the two objects, as Archi connects every source with every target.
    expect(
      objects
        .filter((each) => each.eClass === 'DiagramModelArchimateConnection')
        .map((each) => [each.source, each.target]),
    ).toEqual([
      ['new-1', 'new-2'],
      ['new-2', 'new-1'],
    ]);
  });

  it('brings one more object for a relationship to itself when the view shows the element once', () => {
    const shownId = '1337';
    const result = plan({
      dragged: { modelId: fixtures.MODEL_ID, items: [{ id: 'self', kind: 'relationship' }] },
      relationships: new Map([['self', [self(shownId)]]]),
    });
    const objects = componentsOf(result).map((each) => each.object);
    expect(objects.filter((each) => each.eClass === 'DiagramModelArchimateObject')).toHaveLength(1);
    expect(
      objects.filter((each) => each.eClass === 'DiagramModelArchimateConnection'),
    ).toHaveLength(2);
    expect(objects.map((each) => each.archimateElement)).toContain(shownId);
  });

  it('brings no object for a relationship to itself when the view shows the element twice', () => {
    // Two objects for Client in the scene: the second one added to the view for this test.
    const client = objectShowing('1337');
    const twice = {
      ...scene,
      objects: [
        ...scene.objects,
        { ...client, id: 'client-2', bounds: { ...client.bounds, x: 900 } },
      ],
    };
    const result = dropPlan({
      dragged: { modelId: fixtures.MODEL_ID, items: [{ id: 'self', kind: 'relationship' }] },
      viewId: LAYERED,
      scene: twice,
      containerId: undefined,
      at: { x: 500, y: 600 },
      relationships: new Map([['self', [self('1337')]]]),
      copy: false,
      newId: () => 'conn',
    });
    const objects = componentsOf(result).map((each) => each.object);
    expect(objects.every((each) => each.eClass === 'DiagramModelArchimateConnection')).toBe(true);
    expect(objects).toHaveLength(2);
  });

  it('gives a junction brought by a relationship its own default size of 15 by 15', () => {
    const relation: KnownRelationship = {
      id: 'to-junction',
      type: 'TriggeringRelationship',
      source: { id: '1337', kind: 'element', type: 'BusinessActor' },
      target: { id: 'junction-1', kind: 'element', type: 'Junction' },
    };
    const result = plan({
      dragged: { modelId: fixtures.MODEL_ID, items: [{ id: 'to-junction', kind: 'relationship' }] },
      relationships: new Map([['to-junction', [relation]]]),
    });
    expect(componentsOf(result)[0]?.object).toMatchObject({
      archimateElement: 'junction-1',
      bounds: { x: 500, y: 600, width: 15, height: 15 },
    });
  });
});

describe('the place of a drop', () => {
  it('rounds a drop point between whole units, as the model stores whole bounds only', () => {
    // At most zooms and pans a point of the window lies between units of the model.
    const result = plan({
      dragged: { modelId: fixtures.MODEL_ID, items: [element('e1'), element('e2')] },
      at: { x: 92.33333333333331, y: 22.5 },
    });
    const bounds = componentsOf(result).map((each) => each.object.bounds) as {
      x: number;
      y: number;
    }[];
    expect(bounds).toMatchObject([
      { x: 92, y: 23 },
      { x: 242, y: 23 },
    ]);
    expect(bounds.every(({ x, y }) => Number.isInteger(x) && Number.isInteger(y))).toBe(true);
  });

  it('rounds the drop point before it is made relative to the container under it', () => {
    const group = scene.objects.find((each) => each.eClass === 'DiagramModelGroup');
    if (group === undefined) {
      throw new Error('No group');
    }
    const result = plan({
      dragged: { modelId: fixtures.MODEL_ID, items: [element('e1')] },
      containerId: group.id,
      at: { x: group.bounds.x + 30.6, y: group.bounds.y + 40.4 },
    });
    expect(componentsOf(result)[0]?.object.bounds).toMatchObject({ x: 31, y: 40 });
  });
});

describe('the appearance defaults of a drop (ArchimateDiagramModelFactory)', () => {
  const defaults = {
    fillColours: { BusinessRole: '#123456' },
    elementLineColour: null,
    connectionLineColour: '#ff0000',
    deriveElementLineColours: true,
    figures: { BusinessRole: 1 },
  };

  it('gives the new objects and connections the model’s figure and colours', () => {
    const added = componentsOf(
      plan({ dragged: { modelId: 'm', items: [element(CUSTOMER)] }, defaults }),
    );
    const object = added.find((each) => each.object.archimateElement === CUSTOMER)?.object;
    expect(object).toMatchObject({
      type: 1,
      fillColor: '#123456',
      bounds: { x: 500, y: 600, ...defaultSize('DiagramModelArchimateObject', 'BusinessRole', 1) },
    });
    const connections = added.filter(
      (each) => each.object.eClass === 'DiagramModelArchimateConnection',
    );
    expect(connections.length).toBeGreaterThan(0);
    for (const connection of connections) {
      expect(connection.object.lineColor).toBe('#ff0000');
    }
  });

  it('gives nothing under Archi’s defaults', () => {
    const added = componentsOf(plan({ dragged: { modelId: 'm', items: [element(CUSTOMER)] } }));
    for (const { object } of added) {
      expect(object.fillColor).toBeUndefined();
      expect(object.lineColor).toBeUndefined();
      expect(object.type).toBeUndefined();
    }
  });
});

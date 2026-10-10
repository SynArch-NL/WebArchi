import { describe, expect, it } from 'vitest';

import { createRelationshipGraph, getValidRelationships, type ConceptRef } from '@webarchi/core';
import {
  APPROXIMATE_MEASURE,
  buildScene,
  type SceneConcept,
  type ViewNode,
} from '@webarchi/notation';

import {
  connectTo,
  connectionAt,
  dragTo,
  finishConnect,
  fitViewport,
  objectAt,
  startConnect,
  startDrag,
  toModel,
  toScreen,
  type RelationshipRules,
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

const rules: RelationshipRules = (source: ConceptRef, target: ConceptRef) =>
  getValidRelationships(createRelationshipGraph([]), source, target);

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

describe('drawing a relationship', () => {
  it('offers the types the relationship rules allow, and adds the first', () => {
    const connect = startConnect(scene, { x: 560, y: 320 });
    expect(connect).toMatchObject({
      sourceId: 's',
      source: { id: 'service', type: 'BusinessService' },
    });
    const over = connectTo(defined(connect), scene, { x: 560, y: 60 }, rules);
    expect(over.targetId).toBe('r2');
    expect(over.types).toContain('ServingRelationship');
    const added = finishConnect(over, scene, 'new-1');
    expect(added?.connections.at(-1)).toMatchObject({
      id: 'new-1',
      sourceId: 's',
      targetId: 'r2',
      relationshipClass: over.types[0],
    });
    expect(added?.connections.at(-1)?.points).toHaveLength(2);
  });

  it('draws a relationship to a relationship, where the rules allow it', () => {
    const connect = startConnect(scene, { x: 560, y: 320 });
    const over = connectTo(defined(connect), scene, { x: 400, y: 67 }, rules);
    expect(over.targetId).toBe('c1');
    // ArchiMate allows an association from an element to a relationship.
    expect(over.types).toEqual(['AssociationRelationship']);
    const added = finishConnect(over, scene, 'new-2');
    const connection = added?.connections.at(-1);
    expect(connection).toMatchObject({
      targetId: 'c1',
      relationshipClass: 'AssociationRelationship',
    });
    // It ends at the middle of c1.
    expect(connection?.points.at(-1)).toEqual({ x: 400, y: 67 });
  });

  it('adds nothing where nothing is allowed, or without a target', () => {
    const connect = startConnect(scene, { x: 560, y: 320 });
    const nowhere = connectTo(defined(connect), scene, { x: 450, y: 10 }, rules);
    expect(nowhere).toMatchObject({ types: [] });
    expect(nowhere.targetId).toBeUndefined();
    expect(finishConnect(nowhere, scene, 'x')).toBeUndefined();
    const forbidden = connectTo(defined(connect), scene, { x: 560, y: 320 }, () => []);
    expect(finishConnect(forbidden, scene, 'x')).toBeUndefined();
    expect(
      finishConnect(
        connectTo(defined(connect), scene, { x: 560, y: 60 }, rules),
        scene,
        'x',
        'CompositionRelationship',
      ),
    ).toBeUndefined();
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

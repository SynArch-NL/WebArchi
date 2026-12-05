// Where the touch shell's `⊕` puts a new target beside its source, and the relationships it knows
// around a connection that is the source (#172, the agent's review of #187).

import { createRelationshipGraph, relationshipsMatrix, type ConceptRef } from '@webarchi/core';
import { APPROXIMATE_MEASURE, buildScene, type SceneConcept } from '@webarchi/notation';
import { describe, expect, it } from 'vitest';

import { connectTargets } from '../src/touch/connectTargets.ts';
import { besideOf, graphWith } from '../src/touch/touchConnect.ts';

const concepts: ReadonlyMap<string, SceneConcept> = new Map([
  ['actor', { type: 'BusinessActor', name: 'Client' }],
  ['role', { type: 'BusinessRole', name: 'Insurant' }],
  ['assigned', { type: 'AssignmentRelationship', name: '' }],
]);

// A group with Client near its right edge, and Insurant in the view, assigned along a straight
// line from (100, 67) inside the group to Insurant's left edge.
const scene = buildScene(
  {
    id: 'v',
    children: [
      {
        eClass: 'DiagramModelGroup',
        id: 'g',
        bounds: { x: 0, y: 0, width: 200, height: 300 },
        children: [
          {
            eClass: 'DiagramModelArchimateObject',
            id: 'a',
            archimateElement: 'actor',
            bounds: { x: 40, y: 40, width: 120, height: 55 },
            sourceConnections: [
              {
                eClass: 'DiagramModelArchimateConnection',
                id: 'c',
                source: 'a',
                target: 'r',
                archimateRelationship: 'assigned',
              },
            ],
          },
        ],
      },
      {
        eClass: 'DiagramModelArchimateObject',
        id: 'r',
        archimateElement: 'role',
        bounds: { x: 400, y: 40, width: 120, height: 55 },
      },
    ],
  },
  concepts,
  APPROXIMATE_MEASURE,
);

describe("the touch shell's ⊕", () => {
  it('puts a new target beside an object, in the view when its group cannot hold it', () => {
    // Client's right edge is at 160, so the new object would reach from 220 to 340, beyond the
    // group's 200.
    expect(besideOf(scene, 'a')).toEqual({ at: { x: 220, y: 40 }, containerId: undefined });
    // Insurant lies in the view.
    expect(besideOf(scene, 'r')).toEqual({ at: { x: 580, y: 40 }, containerId: undefined });
  });

  it('keeps a new target in the group that holds it whole', () => {
    const wide = buildScene(
      {
        id: 'v',
        children: [
          {
            eClass: 'DiagramModelGroup',
            id: 'g',
            bounds: { x: 0, y: 0, width: 600, height: 300 },
            children: [
              {
                eClass: 'DiagramModelArchimateObject',
                id: 'a',
                archimateElement: 'actor',
                bounds: { x: 40, y: 40, width: 120, height: 55 },
              },
            ],
          },
        ],
      },
      concepts,
      APPROXIMATE_MEASURE,
    );
    expect(besideOf(wide, 'a')).toEqual({ at: { x: 220, y: 40 }, containerId: 'g' });
  });

  it('puts a new target beside the middle of a straight connection, not its end', () => {
    const points = scene.connections.find((each) => each.id === 'c')?.points ?? [];
    expect(points).toHaveLength(2);
    const [start, end] = points;
    const middle = {
      x: ((start?.x ?? 0) + (end?.x ?? 0)) / 2,
      y: ((start?.y ?? 0) + (end?.y ?? 0)) / 2,
    };
    expect(besideOf(scene, 'c').at).toEqual({ x: middle.x + 60, y: middle.y + 60 });
  });

  it("leaves a connection's own ends out of its targets", () => {
    const graph = graphWith([], scene, 'c');
    const source: ConceptRef = { id: 'assigned', type: 'AssignmentRelationship' };
    const targets = connectTargets(graph, source, () => true, relationshipsMatrix);
    expect(targets.optionsTo({ id: 'actor', type: 'BusinessActor' })).toEqual([]);
    expect(targets.optionsTo({ id: 'role', type: 'BusinessRole' })).toEqual([]);
    // Without its own relationship, the ends would be offered.
    const bare = connectTargets(
      createRelationshipGraph([]),
      source,
      () => true,
      relationshipsMatrix,
    );
    expect(bare.optionsTo({ id: 'actor', type: 'BusinessActor' })).not.toEqual([]);
  });
});

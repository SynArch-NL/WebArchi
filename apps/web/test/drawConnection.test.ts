// Drawing a connection (iteration 12): where a connection of a tool may start and end, as
// ArchimateDiagramConnectionPolicy decides with the relationship rules, and the operation that a
// drawn connection writes (CreateDiagramConnectionCommand and
// CreateDiagramArchimateConnectionWithDialogCommand).

import {
  PLAIN_CONNECTION,
  createRelationshipGraph,
  relationshipsMatrix,
  type RelationshipRef,
} from '@webarchi/core';
import { APPROXIMATE_MEASURE, buildScene, type SceneConcept } from '@webarchi/notation';
import { describe, expect, it } from 'vitest';

import {
  graphOf,
  matrixOf,
  type MetamodelResponse,
} from '../src/workbench/views/connectionRules.ts';
import {
  conceptIn,
  connectRulesFor,
  drawnConnectionOperation,
  endIn,
} from '../src/workbench/views/drawConnection.ts';

const at = (x: number, y: number) => ({ x, y, width: 120, height: 55 });

const concepts: ReadonlyMap<string, SceneConcept> = new Map([
  ['actor', { type: 'BusinessActor', name: 'Client' }],
  ['role', { type: 'BusinessRole', name: 'Insurant' }],
  ['object', { type: 'BusinessObject', name: 'Policy' }],
  ['junction', { type: 'Junction', name: '' }],
  ['assigned', { type: 'AssignmentRelationship', name: '' }],
]);

// An actor assigned to a role, a business object, a junction, a note, and a group.
const scene = buildScene(
  {
    id: 'v',
    children: [
      {
        eClass: 'DiagramModelArchimateObject',
        id: 'a',
        archimateElement: 'actor',
        bounds: at(0, 0),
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
      {
        eClass: 'DiagramModelArchimateObject',
        id: 'r',
        archimateElement: 'role',
        bounds: at(300, 0),
      },
      {
        eClass: 'DiagramModelArchimateObject',
        id: 'o',
        archimateElement: 'object',
        bounds: at(0, 200),
      },
      {
        eClass: 'DiagramModelArchimateObject',
        id: 'j',
        archimateElement: 'junction',
        bounds: { x: 300, y: 200, width: 15, height: 15 },
      },
      { eClass: 'DiagramModelNote', id: 'n', bounds: at(600, 0) },
      { eClass: 'DiagramModelGroup', id: 'g', bounds: { x: 600, y: 200, width: 400, height: 140 } },
    ],
  },
  concepts,
  APPROXIMATE_MEASURE,
);

const assigned: RelationshipRef = {
  id: 'assigned',
  type: 'AssignmentRelationship',
  source: { id: 'actor', type: 'BusinessActor' },
  target: { id: 'role', type: 'BusinessRole' },
};
const graph = createRelationshipGraph([assigned]);

describe('the ends of a drawn connection', () => {
  it('are the concepts that the components show, or what the components are', () => {
    expect(conceptIn(scene, 'a')).toEqual({ id: 'actor', type: 'BusinessActor' });
    expect(conceptIn(scene, 'c')).toEqual({ id: 'assigned', type: 'AssignmentRelationship' });
    expect(conceptIn(scene, 'n')).toBeUndefined();
    expect(endIn(scene, 'n')).toEqual({ kind: 'note' });
    expect(endIn(scene, 'g')).toEqual({ kind: 'group' });
    expect(endIn(scene, 'nothing')).toEqual({ kind: 'other' });
  });
});

describe('the rules of a connection tool (ArchimateDiagramConnectionPolicy)', () => {
  const rulesOf = (type: Parameters<typeof connectRulesFor>[0]) =>
    connectRulesFor(
      type,
      () => scene,
      () => graph,
      relationshipsMatrix,
    );

  it('lets an access start at an actor and end at a business object, not at a role', () => {
    const access = rulesOf('AccessRelationship');
    expect(access.canStart('a')).toBe(true);
    expect(access.canConnect('a', 'o')).toBe(true);
    expect(access.canConnect('a', 'r')).toBe(false);
    // A relationship starts at no note or group.
    expect(access.canStart('n')).toBe(false);
    expect(access.canStart('g')).toBe(false);
  });

  it('lets an association go from an element to a relationship, and not from it to its own end', () => {
    const association = rulesOf('AssociationRelationship');
    expect(association.canConnect('o', 'c')).toBe(true);
    expect(association.canConnect('a', 'c')).toBe(false);
    // An object to itself.
    expect(association.canConnect('a', 'a')).toBe(true);
  });

  it('lets a plain connection join a note or a group to anything, but not two elements', () => {
    const plain = rulesOf(PLAIN_CONNECTION);
    expect(plain.canStart('n')).toBe(true);
    expect(plain.canStart('a')).toBe(true);
    expect(plain.canConnect('n', 'a')).toBe(true);
    expect(plain.canConnect('g', 'c')).toBe(true);
    expect(plain.canConnect('n', 'n')).toBe(true);
    expect(plain.canConnect('a', 'r')).toBe(false);
  });
});

describe('the operation of a drawn connection', () => {
  it('creates a new relationship and its connection as one compound, with a specialization', () => {
    expect(
      drawnConnectionOperation(scene, {
        type: 'AccessRelationship',
        sourceId: 'a',
        targetId: 'o',
        id: 'new-connection',
        relationship: { create: true, id: 'new-relationship', profile: 'p' },
      }),
    ).toEqual({
      type: 'compound',
      operations: [
        {
          type: 'createRelationship',
          relationshipType: 'AccessRelationship',
          source: 'actor',
          target: 'object',
          id: 'new-relationship',
          profile: 'p',
        },
        {
          type: 'addComponents',
          components: [
            {
              container: { kind: 'component', id: 'a' },
              object: {
                eClass: 'DiagramModelArchimateConnection',
                id: 'new-connection',
                archimateRelationship: 'new-relationship',
                source: 'a',
                target: 'o',
              },
            },
          ],
        },
      ],
    });
  });

  it('shows an existing relationship that the user selected', () => {
    expect(
      drawnConnectionOperation(scene, {
        type: 'AssignmentRelationship',
        sourceId: 'a',
        targetId: 'r',
        id: 'again',
        relationship: { create: false, id: 'assigned' },
      }),
    ).toEqual({
      type: 'addComponents',
      components: [
        {
          container: { kind: 'component', id: 'a' },
          object: {
            eClass: 'DiagramModelArchimateConnection',
            id: 'again',
            archimateRelationship: 'assigned',
            source: 'a',
            target: 'r',
          },
        },
      ],
    });
  });

  it('gives a plain connection from a note to itself the three bendpoints of a new one', () => {
    const operation = drawnConnectionOperation(scene, {
      type: PLAIN_CONNECTION,
      sourceId: 'n',
      targetId: 'n',
      id: 'loop',
      loop: { width: 185, height: 80 },
    });
    expect(operation).toMatchObject({
      type: 'addComponents',
      components: [
        {
          object: {
            eClass: 'DiagramModelConnection',
            source: 'n',
            target: 'n',
            bendpoints: [
              { eClass: 'DiagramModelBendpoint', startX: 0, startY: 60, endX: 0, endY: 60 },
              { eClass: 'DiagramModelBendpoint', startX: 111, startY: 60, endX: 111, endY: 60 },
              { eClass: 'DiagramModelBendpoint', startX: 111, startY: 0, endX: 111, endY: 0 },
            ],
          },
        },
      ],
    });
  });
});

describe('the installed rules in the client', () => {
  it('build the matrix from the metamodel that the app-api answers', () => {
    const metamodel = {
      conceptTypes: [
        { id: 'AssignmentRelationship', kind: 'relationship', relationshipKey: 'i' },
        { id: 'BusinessActor', kind: 'element' },
      ],
      relationshipRules: { BusinessActor: { BusinessRole: 'i' } },
    } as unknown as MetamodelResponse;
    const matrix = matrixOf(metamodel);
    expect(
      matrix.isValidRelationship('BusinessActor', 'BusinessRole', 'AssignmentRelationship'),
    ).toBe(true);
    expect(matrix.isValidRelationship('BusinessActor', 'BusinessRole', 'ServingRelationship')).toBe(
      false,
    );
  });

  it('build the graph of the relationships that the relations route answers, each once', () => {
    const relation = {
      relationship: { id: 'assigned', type: 'AssignmentRelationship' },
      source: { id: 'actor', type: 'BusinessActor' },
      target: { id: 'role', type: 'BusinessRole' },
    };
    const known = graphOf([[relation], [relation]] as never);
    expect([...known.outgoing('actor')]).toEqual([assigned]);
    expect([...known.incoming('role')]).toEqual([assigned]);
  });
});

describe('the appearance defaults of a drawn connection (createDiagramModelArchimateConnection)', () => {
  it('gives the new connection the model’s connection line colour', () => {
    const operation = drawnConnectionOperation(
      scene,
      {
        type: PLAIN_CONNECTION,
        sourceId: 'n',
        targetId: 'a',
        id: 'new-connection',
      },
      {
        fillColours: {},
        elementLineColour: '#111111',
        connectionLineColour: '#00ff00',
        deriveElementLineColours: true,
        figures: {},
      },
    );
    expect(operation).toMatchObject({
      type: 'addComponents',
      components: [{ object: { eClass: PLAIN_CONNECTION, lineColor: '#00ff00' } }],
    });
  });
});

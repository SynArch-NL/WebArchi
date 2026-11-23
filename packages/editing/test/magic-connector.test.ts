// A new element of the Magic Connector (magic-connector.ts): the operation of "Create Element"
// with its object at the click, in a group or the view, and a relationship from the source to it
// with its connection, and the model's appearance defaults on both (MagicConnectionCreationTool,
// MagicConnectionModelFactory, ArchimateDiagramModelFactory); and the touch shell's `⊕` to an
// element that the view does not show (#172).

import { APPROXIMATE_MEASURE, buildScene, type SceneConcept } from '@webarchi/notation';
import { describe, expect, it } from 'vitest';

import { magicElementOperation, magicExistingOperation } from '../src/magic-connector.ts';

const concepts: ReadonlyMap<string, SceneConcept> = new Map([
  ['actor', { type: 'BusinessActor', name: 'Client' }],
  ['role', { type: 'BusinessRole', name: 'Insurant' }],
]);

// An actor; a group with a role in it; a note.
const scene = buildScene(
  {
    id: 'v',
    children: [
      {
        eClass: 'DiagramModelArchimateObject',
        id: 'a',
        archimateElement: 'actor',
        bounds: { x: 0, y: 0, width: 120, height: 55 },
      },
      {
        eClass: 'DiagramModelGroup',
        id: 'g',
        bounds: { x: 200, y: 0, width: 400, height: 200 },
        children: [
          {
            eClass: 'DiagramModelArchimateObject',
            id: 'r',
            archimateElement: 'role',
            bounds: { x: 20, y: 40, width: 120, height: 55 },
          },
        ],
      },
      { eClass: 'DiagramModelNote', id: 'n', bounds: { x: 0, y: 300, width: 185, height: 80 } },
    ],
  },
  concepts,
  APPROXIMATE_MEASURE,
);

describe('a new element of the Magic Connector', () => {
  it('is created with its object at the click and a relationship from the source to it', () => {
    const operation = magicElementOperation(scene, {
      sourceId: 'a',
      containerId: 'g',
      viewId: 'v',
      at: { x: 450, y: 120 },
      size: { width: 120, height: 55 },
      folder: 'business-folder',
      elementType: 'BusinessRole',
      relationshipType: 'AssignmentRelationship',
      ids: { element: 'e', object: 'o', relationship: 'rel', connection: 'c' },
    });
    expect(operation).toEqual({
      type: 'compound',
      operations: [
        { type: 'createElement', folder: 'business-folder', elementType: 'BusinessRole', id: 'e' },
        {
          type: 'addComponents',
          components: [
            {
              container: { kind: 'component', id: 'g' },
              object: {
                eClass: 'DiagramModelArchimateObject',
                id: 'o',
                archimateElement: 'e',
                bounds: { x: 250, y: 120, width: 120, height: 55 },
              },
            },
          ],
        },
        {
          type: 'createRelationship',
          relationshipType: 'AssignmentRelationship',
          source: 'actor',
          target: 'e',
          id: 'rel',
        },
        {
          type: 'addComponents',
          components: [
            {
              container: { kind: 'component', id: 'a' },
              object: {
                eClass: 'DiagramModelArchimateConnection',
                id: 'c',
                archimateRelationship: 'rel',
                source: 'a',
                target: 'o',
              },
            },
          ],
        },
      ],
    });
  });
});

describe('the appearance defaults of the Magic Connector (ArchimateDiagramModelFactory)', () => {
  it('gives the new object and connection the model’s figure and colours', () => {
    const operation = magicElementOperation(
      scene,
      {
        sourceId: 'a',
        containerId: undefined,
        viewId: 'v',
        at: { x: 900, y: 900 },
        size: { width: 55, height: 55 },
        folder: 'business-folder',
        elementType: 'BusinessFunction',
        relationshipType: 'AssignmentRelationship',
        ids: { element: 'e', object: 'o', relationship: 'rel', connection: 'c' },
      },
      {
        fillColours: { BusinessFunction: '#abcdef' },
        elementLineColour: null,
        connectionLineColour: '#0000ff',
        deriveElementLineColours: false,
        figures: { BusinessFunction: 1 },
      },
    );
    expect(operation).toMatchObject({
      operations: [
        {},
        {
          components: [
            {
              object: {
                type: 1,
                fillColor: '#abcdef',
                features: [{ name: 'deriveElementLineColor', value: 'false' }],
              },
            },
          ],
        },
        {},
        { components: [{ object: { lineColor: '#0000ff' } }] },
      ],
    });
  });
});

describe("the touch shell's ⊕ (#172)", () => {
  it('names a new element in its creation, with its specialization', () => {
    const operation = magicElementOperation(scene, {
      sourceId: 'a',
      containerId: undefined,
      viewId: 'v',
      at: { x: 300, y: 300 },
      size: { width: 120, height: 55 },
      folder: 'business-folder',
      elementType: 'BusinessRole',
      name: 'Broker',
      profile: 'agent',
      relationshipType: 'AssignmentRelationship',
      ids: { element: 'e', object: 'o', relationship: 'rel', connection: 'c' },
    });
    expect(operation?.type === 'compound' ? operation.operations[0] : undefined).toEqual({
      type: 'createElement',
      folder: 'business-folder',
      elementType: 'BusinessRole',
      id: 'e',
      name: 'Broker',
      profile: 'agent',
    });
  });

  it('adds an element of the model with a new relationship from the source', () => {
    const operation = magicExistingOperation(scene, {
      sourceId: 'a',
      containerId: 'g',
      viewId: 'v',
      at: { x: 450, y: 120 },
      size: { width: 120, height: 55 },
      element: { id: 'process', type: 'BusinessProcess' },
      relationship: { create: true, type: 'AssignmentRelationship', id: 'rel' },
      reverse: false,
      ids: { object: 'o', connection: 'c' },
    });
    expect(operation).toEqual({
      type: 'compound',
      operations: [
        {
          type: 'addComponents',
          components: [
            {
              container: { kind: 'component', id: 'g' },
              object: {
                eClass: 'DiagramModelArchimateObject',
                id: 'o',
                archimateElement: 'process',
                bounds: { x: 250, y: 120, width: 120, height: 55 },
              },
            },
          ],
        },
        {
          type: 'createRelationship',
          relationshipType: 'AssignmentRelationship',
          source: 'actor',
          target: 'process',
          id: 'rel',
        },
        {
          type: 'addComponents',
          components: [
            {
              container: { kind: 'component', id: 'a' },
              object: {
                eClass: 'DiagramModelArchimateConnection',
                id: 'c',
                archimateRelationship: 'rel',
                source: 'a',
                target: 'o',
              },
            },
          ],
        },
      ],
    });
  });

  it('reuses a relationship that exists, in reverse, with its connection from the new object', () => {
    const operation = magicExistingOperation(scene, {
      sourceId: 'a',
      containerId: undefined,
      viewId: 'v',
      at: { x: 300, y: 300 },
      size: { width: 120, height: 55 },
      element: { id: 'service', type: 'BusinessService' },
      relationship: { create: false, type: 'ServingRelationship', id: 'serves' },
      reverse: true,
      ids: { object: 'o', connection: 'c' },
    });
    expect(operation).toEqual({
      type: 'compound',
      operations: [
        {
          type: 'addComponents',
          components: [
            {
              container: { kind: 'view', id: 'v' },
              object: {
                eClass: 'DiagramModelArchimateObject',
                id: 'o',
                archimateElement: 'service',
                bounds: { x: 300, y: 300, width: 120, height: 55 },
              },
            },
          ],
        },
        {
          type: 'addComponents',
          components: [
            {
              container: { kind: 'component', id: 'o' },
              object: {
                eClass: 'DiagramModelArchimateConnection',
                id: 'c',
                archimateRelationship: 'serves',
                source: 'o',
                target: 'a',
              },
            },
          ],
        },
      ],
    });
  });

  it('gives no operation without a concept at the source', () => {
    expect(
      magicExistingOperation(scene, {
        sourceId: 'n',
        containerId: undefined,
        viewId: 'v',
        at: { x: 0, y: 0 },
        size: { width: 120, height: 55 },
        element: { id: 'service', type: 'BusinessService' },
        relationship: { create: true, type: 'ServingRelationship', id: 'rel' },
        reverse: false,
        ids: { object: 'o', connection: 'c' },
      }),
    ).toBeUndefined();
  });
});

// A new element of the Magic Connector (magic-connector.ts): the operation of "Create Element"
// with its object at the click, in a group or the view, and a relationship from the source to it
// with its connection, and the model's appearance defaults on both (MagicConnectionCreationTool,
// MagicConnectionModelFactory, ArchimateDiagramModelFactory).

import { APPROXIMATE_MEASURE, buildScene, type SceneConcept } from '@webarchi/notation';
import { describe, expect, it } from 'vitest';

import { magicElementOperation } from '../src/magic-connector.ts';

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

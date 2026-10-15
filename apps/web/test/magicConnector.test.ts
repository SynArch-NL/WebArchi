// The Magic Connector (iteration 12): its menus with Archi's phrases, the choice an item names, the
// container of a new element, and the operation of a new element with its relationship
// (MagicConnectionCreationTool, MagicConnectionModelFactory).

import { createRelationshipGraph, magicConnectorRelationshipsFirst } from '@webarchi/core';
import { APPROXIMATE_MEASURE, buildScene, type SceneConcept } from '@webarchi/notation';
import { describe, expect, it } from 'vitest';

import type { MenuEntry } from '../src/menu/ContextMenu.tsx';
import {
  elementsFirstEntries,
  magicChoiceOf,
  magicContainerAt,
  magicElementOperation,
  relationshipsFirstEntries,
  targetMenuEntries,
  type MagicLabels,
} from '../src/workbench/views/magicConnector.ts';

const labels: MagicLabels = {
  phrase: (type, reverse) => `${reverse ? '<' : '>'}${type}`,
  layer: (layer) => `[${layer}]`,
};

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

const labelsOf = (entries: readonly MenuEntry[]) =>
  entries.map((entry) => (entry.kind === 'separator' ? '-' : entry.label));

describe('the menus of the Magic Connector', () => {
  it('on a target: forward, a separator when both are there, then in reverse', () => {
    const entries = targetMenuEntries(
      {
        forward: ['AssignmentRelationship', 'AssociationRelationship'],
        reverse: ['ServingRelationship'],
      },
      labels,
    );
    expect(labelsOf(entries)).toEqual([
      '>AssignmentRelationship',
      '>AssociationRelationship',
      '-',
      '<ServingRelationship',
    ]);
    expect(entries[0]).toMatchObject({
      id: 'forward:AssignmentRelationship',
      icon: 'AssignmentRelationship',
    });
    expect(
      labelsOf(targetMenuEntries({ forward: [], reverse: ['ServingRelationship'] }, labels)),
    ).toEqual(['<ServingRelationship']);
  });

  it('on empty space, relationships first: a relationship, its layers, their element types', () => {
    const menu = magicConnectorRelationshipsFirst(
      createRelationshipGraph([]),
      { id: 'actor', type: 'BusinessActor' },
      (type) => type === 'AssociationRelationship' || type === 'BusinessRole',
    );
    expect(relationshipsFirstEntries(menu, labels)).toEqual([
      {
        kind: 'submenu',
        id: 'relationship:AssociationRelationship',
        label: '>AssociationRelationship',
        icon: 'AssociationRelationship',
        entries: [
          {
            kind: 'submenu',
            id: 'layer:AssociationRelationship:business',
            label: '[business]',
            entries: [
              {
                kind: 'action',
                id: 'element:AssociationRelationship:BusinessRole',
                label: 'Business Role',
                icon: 'BusinessRole',
              },
            ],
          },
        ],
      },
    ]);
  });

  it('on empty space, elements first: a layer, its element types, their relationships', () => {
    const entries = elementsFirstEntries(
      [
        {
          layer: 'business',
          elements: [
            { elementType: 'BusinessRole', relationshipTypes: ['AssignmentRelationship'] },
          ],
        },
      ],
      labels,
    );
    expect(entries).toEqual([
      {
        kind: 'submenu',
        id: 'layer:business',
        label: '[business]',
        entries: [
          {
            kind: 'submenu',
            id: 'type:BusinessRole',
            label: 'Business Role',
            icon: 'BusinessRole',
            entries: [
              {
                kind: 'action',
                id: 'element:AssignmentRelationship:BusinessRole',
                label: '>AssignmentRelationship',
                icon: 'AssignmentRelationship',
              },
            ],
          },
        ],
      },
    ]);
  });

  it('names the choice of an item', () => {
    expect(magicChoiceOf('forward:AssignmentRelationship')).toEqual({
      kind: 'relationship',
      type: 'AssignmentRelationship',
      reverse: false,
    });
    expect(magicChoiceOf('reverse:ServingRelationship')).toEqual({
      kind: 'relationship',
      type: 'ServingRelationship',
      reverse: true,
    });
    expect(magicChoiceOf('element:AssociationRelationship:BusinessRole')).toEqual({
      kind: 'element',
      relationshipType: 'AssociationRelationship',
      elementType: 'BusinessRole',
    });
    expect(magicChoiceOf('layer:business')).toBeUndefined();
    expect(magicChoiceOf('forward:BusinessActor')).toBeUndefined();
  });
});

describe('a new element of the Magic Connector', () => {
  it('goes into a group itself, the container of another object, or the view', () => {
    expect(magicContainerAt(scene, { x: 500, y: 150 })).toBe('g');
    expect(magicContainerAt(scene, { x: 240, y: 60 })).toBe('g');
    expect(magicContainerAt(scene, { x: 50, y: 330 })).toBeUndefined();
    expect(magicContainerAt(scene, { x: 900, y: 900 })).toBeUndefined();
  });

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

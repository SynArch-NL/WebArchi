// A small model with something of every kind that the exchange format holds, for the tests of the
// form of an export and of its import.

import { createModel, createObject, type ArchimateModel } from '@webarchi/core';

import { sequentialIds } from './support.ts';

export function smallModel(): ArchimateModel {
  const base = createModel('Model & "Co"', { newId: sequentialIds('folder-') });
  const actor = createObject('BusinessActor', {
    id: '1actor',
    name: ' Actor ',
    documentation: 'Line 1\r\nLine 2',
    profiles: ['p1'],
    properties: [createObject('Property', { key: 'Owner', value: 'Me' })],
  });
  const role = createObject('BusinessRole', { id: 'role', name: 'Role' });
  const junction = createObject('Junction', { id: 'j', type: 'or' });
  const access = createObject('AccessRelationship', {
    id: 'r1',
    source: '1actor',
    target: 'role',
    accessType: 1,
  });
  const association = createObject('AssociationRelationship', {
    id: 'r2',
    source: 'role',
    target: 'j',
    directed: true,
  });
  const influence = createObject('InfluenceRelationship', {
    id: 'r3',
    source: 'role',
    target: 'j',
    strength: '++',
  });
  const roleObject = createObject('DiagramModelArchimateObject', {
    id: 'o2',
    archimateElement: 'role',
    bounds: createObject('Bounds', { x: 5, y: 5, width: 50, height: 20 }),
    font: '1|Arial|11.0|1|',
    targetConnections: ['c1'],
  });
  const actorObject = createObject('DiagramModelArchimateObject', {
    id: 'o1',
    archimateElement: '1actor',
    bounds: createObject('Bounds', { x: 10, y: 20, width: 120, height: 55 }),
    fillColor: '#ff0000',
    alpha: 128,
    children: [roleObject],
    sourceConnections: [
      createObject('DiagramModelArchimateConnection', {
        id: 'c1',
        archimateRelationship: 'r1',
        source: 'o1',
        target: 'o2',
      }),
    ],
  });
  const note = createObject('DiagramModelNote', {
    id: 'n1',
    content: 'A note',
    bounds: createObject('Bounds', { x: -20, y: 200, width: 100, height: 40 }),
  });
  const view = createObject('ArchimateDiagramModel', {
    id: 'v1',
    name: 'View',
    viewpoint: 'layered',
    children: [actorObject, note],
  });
  return {
    ...base,
    id: '1model',
    purpose: 'P & <q>',
    properties: [createObject('Property', { key: 'k', value: 'v' })],
    profiles: [
      createObject('Profile', { id: 'p1', name: 'Customer', conceptType: 'BusinessActor' }),
    ],
    folders: base.folders.map((folder) => {
      switch (folder.type) {
        case 'business':
          return { ...folder, elements: [actor, role] };
        case 'other':
          return { ...folder, elements: [junction] };
        case 'relations':
          return { ...folder, elements: [access, association, influence] };
        case 'diagrams':
          return { ...folder, elements: [view] };
        default:
          return folder;
      }
    }),
  };
}

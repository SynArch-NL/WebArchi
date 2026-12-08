// A small model with known IDs and places, for the tests of rules whose expected values are
// written out (issue #325): every list holds three objects at the places 0, 1, and 2, so that a
// test deletes the middle one and has a list with a gap.
//
//   Business (folder-business)
//     sub (user folder)          role-0, role-1, role-2
//     folder-0, folder-1, folder-2 (user folders, empty)
//     actor-0, actor-1, actor-2 (each with the property kind=person), process, object
//   Other (folder-other)         junction, junction-2
//   Relations (folder-relations) from-junction (junction -> process, triggering),
//                                to-junction (object -> junction-2, triggering),
//                                into-junction (object -> junction, triggering)
//   Views (folder-diagrams)
//     view-0 "Main"
//       group                    shows nothing; holds in-group-0, -1, -2 (actor-0, -1, -2)
//       note                     a note at the top level of the view
//       hub                      a note that three connections end at
//       source                   a note with line-0, line-1, line-2 to hub
//       other-source             a note with other-line to hub
//     view-1 "Second"            second-actor-0 (actor-0), holding second-actor-1 (actor-1), and
//                                reference (a reference to view-0)
//     view-2 "Third"             empty
//   Specializations              profile-0, profile-1, profile-2 (of BusinessActor)
//
// The model breaks a relationship rule, as an imported file can: `junction` leads from `object` to
// `process`, both by triggering, and an object triggers no process. The relationship rules refuse
// a new edit that makes such a junction, while the inverse of an edit puts back what was stored
// (issue #386), so the property test of undo (`operations-undo.property.test.ts`) turns
// `from-junction` round and back over it.

import {
  createModel,
  createObject,
  type ArchimateModel,
  type Folder,
  RDF_TERMS,
} from '@webarchi/core';
import { modelIri } from '@webarchi/model-rdf';

import { predicateOf } from '../src/models/mapping.ts';

import type { MemoryHealthyData } from '@webarchi/healthydata-client/testing';
import { BASE_IRI } from './operations-app.ts';

const bounds = (x: number, y: number, width = 120, height = 55) =>
  createObject('Bounds', { x, y, width, height });

/** The top-level folder of a type: `folder-business`, `folder-diagrams`, … */
export const topFolderId = (type: string) => `folder-${type}`;

export function rulesModel(): ArchimateModel {
  let next = 0;
  const model = createModel('Rules', { newId: () => `made-${String(next++)}` });
  const actors = [0, 1, 2].map((index) =>
    createObject('BusinessActor', {
      id: `actor-${String(index)}`,
      name: `Actor ${String(index)}`,
      properties: [createObject('Property', { key: 'kind', value: 'person' })],
    }),
  );
  const roles = [0, 1, 2].map((index) =>
    createObject('BusinessRole', { id: `role-${String(index)}`, name: `Role ${String(index)}` }),
  );
  const userFolder = (id: string, name: string, elements: Folder['elements'] = []) =>
    createObject('Folder', { id, name, type: 'user', elements });
  const inGroup = [0, 1, 2].map((index) =>
    createObject('DiagramModelArchimateObject', {
      id: `in-group-${String(index)}`,
      archimateElement: `actor-${String(index)}`,
      bounds: bounds(10 + index * 130, 30),
    }),
  );
  const line = (id: string, source: string) =>
    createObject('DiagramModelConnection', { id, source, target: 'hub' });
  const main = createObject('ArchimateDiagramModel', {
    id: 'view-0',
    name: 'Main',
    children: [
      createObject('DiagramModelGroup', {
        id: 'group',
        name: 'Group',
        bounds: bounds(10, 10, 420, 120),
        children: inGroup,
      }),
      createObject('DiagramModelNote', { id: 'note', content: 'A note', bounds: bounds(10, 200) }),
      createObject('DiagramModelNote', {
        id: 'hub',
        content: 'Hub',
        bounds: bounds(300, 300),
        targetConnections: ['line-0', 'line-1', 'line-2', 'other-line'],
      }),
      createObject('DiagramModelNote', {
        id: 'source',
        content: 'Source',
        bounds: bounds(10, 300),
        sourceConnections: [
          line('line-0', 'source'),
          line('line-1', 'source'),
          line('line-2', 'source'),
        ],
      }),
      createObject('DiagramModelNote', {
        id: 'other-source',
        content: 'Other source',
        bounds: bounds(10, 400),
        sourceConnections: [line('other-line', 'other-source')],
      }),
    ],
  });
  const second = createObject('ArchimateDiagramModel', {
    id: 'view-1',
    name: 'Second',
    children: [
      createObject('DiagramModelArchimateObject', {
        id: 'second-actor-0',
        archimateElement: 'actor-0',
        bounds: bounds(10, 10, 300, 200),
        children: [
          createObject('DiagramModelArchimateObject', {
            id: 'second-actor-1',
            archimateElement: 'actor-1',
            bounds: bounds(20, 40),
          }),
        ],
      }),
      createObject('DiagramModelReference', {
        id: 'reference',
        referencedModel: 'view-0',
        bounds: bounds(400, 10),
      }),
    ],
  });
  const third = createObject('ArchimateDiagramModel', { id: 'view-2', name: 'Third' });
  const contents: Readonly<Record<string, Pick<Folder, 'elements' | 'folders'>>> = {
    business: {
      folders: [
        userFolder('sub', 'Sub', roles),
        userFolder('folder-0', 'Folder 0'),
        userFolder('folder-1', 'Folder 1'),
        userFolder('folder-2', 'Folder 2'),
      ],
      elements: [
        ...actors,
        createObject('BusinessProcess', { id: 'process', name: 'Process' }),
        createObject('BusinessObject', { id: 'object', name: 'Object' }),
      ],
    },
    other: {
      folders: [],
      elements: [
        createObject('Junction', { id: 'junction', name: 'Junction' }),
        createObject('Junction', { id: 'junction-2', name: 'Junction 2' }),
      ],
    },
    relations: {
      folders: [],
      elements: [
        createObject('TriggeringRelationship', {
          id: 'from-junction',
          source: 'junction',
          target: 'process',
        }),
        createObject('TriggeringRelationship', {
          id: 'to-junction',
          source: 'object',
          target: 'junction-2',
        }),
        createObject('TriggeringRelationship', {
          id: 'into-junction',
          source: 'object',
          target: 'junction',
        }),
      ],
    },
    diagrams: { folders: [], elements: [main, second, third] },
  };
  return {
    ...model,
    id: 'rules',
    profiles: [0, 1, 2].map((index) =>
      createObject('Profile', {
        id: `profile-${String(index)}`,
        name: `Profile ${String(index)}`,
        conceptType: 'BusinessActor',
      }),
    ),
    folders: model.folders.map((folder) => ({
      ...folder,
      id: topFolderId(folder.type),
      ...(contents[folder.type] ?? {}),
    })),
  };
}

const MODEL = modelIri(BASE_IRI, 'm1');
const ARCHI_ID = predicateOf('Identifier.id');

/** The subject of the stored resource of the model `m1` with the Archi ID. */
export function subjectOf(healthyData: MemoryHealthyData, id: string): string {
  const subjects = healthyData
    .stored()
    .filter(
      ({ triple }) =>
        triple.predicate === ARCHI_ID &&
        triple.object.value === id &&
        (triple.subject === MODEL || triple.subject.startsWith(`${MODEL}/`)),
    )
    .map(({ triple }) => triple.subject);
  if (subjects.length !== 1) {
    throw new Error(`${String(subjects.length)} stored resources have the Archi ID ${id}`);
  }
  return subjects[0] ?? '';
}

function numberOf(healthyData: MemoryHealthyData, id: string, predicate: string) {
  const subject = subjectOf(healthyData, id);
  const values = healthyData
    .stored()
    .filter(({ triple }) => triple.subject === subject && triple.predicate === predicate)
    .map(({ triple }) => Number(triple.object.value));
  if (values.length !== 1) {
    throw new Error(`${id} has ${String(values.length)} values of ${predicate}`);
  }
  return values[0] ?? Number.NaN;
}

/** The stored place of an object in the list of its container (`mdl:position`). */
export const placeOf = (healthyData: MemoryHealthyData, id: string) =>
  numberOf(healthyData, id, RDF_TERMS.position);

/** The stored place of a connection among those that end at its target (`mdl:targetPosition`). */
export const targetPlaceOf = (healthyData: MemoryHealthyData, id: string) =>
  numberOf(healthyData, id, RDF_TERMS.targetPosition);

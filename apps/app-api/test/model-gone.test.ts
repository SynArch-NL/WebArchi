// What the editor answers for a model that is not stored, to a user who still holds a grant on it, as
// when the model was deleted while the edit was on its way (ADR-0014; #315): that there is no such
// model, and nothing is written. Every builder of an operation asks it. A few answer something else
// first: those that look for a folder or an object of the model before, and find none.

import { serializeArchimateXml } from '@webarchi/archimate-io';
import { appearanceDefaultsOf, createModel, createObject } from '@webarchi/core';
import { modelIri } from '@webarchi/model-rdf';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { Operation, OperationErrorResponse } from '../src/models/operations-contract.ts';
import { BASE_IRI, operate, operationsApp, type OperationsApp } from './operations-app.ts';

const concept = { kind: 'concept', id: 'c' } as const;
const component = { kind: 'component', id: 'd' } as const;
const view = { kind: 'view', id: 'v' } as const;
const profile = { kind: 'profile', id: 'p' } as const;
const at = { target: component, expected: 'any' } as const;
const BOUNDS = { x: 0, y: 0, width: 120, height: 55 };
const PROPERTY = { key: 'k', value: 'v' };
/** The first bytes of a PNG file, by which the editor knows one. */
const PNG = 'iVBORw0KGgoAAAANSUhEUg==';

const note = createObject('DiagramModelNote', {
  id: 'n',
  content: 'Note',
  bounds: createObject('Bounds', BOUNDS),
}) as unknown as Record<string, unknown>;

const FILE = Buffer.from(serializeArchimateXml(createModel('File'))).toString('base64');

const NO_MODEL = '404 ModelNotFound: No model none is stored';

const DEFAULTS = appearanceDefaultsOf([]);

/** One operation of every type that the contract has, with the answer. */
const OPERATIONS: Readonly<{
  [Type in Operation['type']]: readonly [Extract<Operation, { readonly type: Type }>, string];
}> = {
  rename: [{ type: 'rename', target: concept, name: 'N', expected: 'any' }, NO_MODEL],
  setDocumentation: [
    { type: 'setDocumentation', target: concept, documentation: 'D', expected: 'any' },
    NO_MODEL,
  ],
  setContent: [{ type: 'setContent', ...at, content: 'C' }, NO_MODEL],
  setPurpose: [{ type: 'setPurpose', purpose: 'P', expected: 'any' }, NO_MODEL],
  addProperty: [{ type: 'addProperty', ...at, ...PROPERTY }, NO_MODEL],
  setProperty: [{ type: 'setProperty', ...at, index: 0, ...PROPERTY }, NO_MODEL],
  removeProperty: [{ type: 'removeProperty', ...at, index: 0 }, NO_MODEL],
  moveProperty: [{ type: 'moveProperty', ...at, from: 0, to: 0 }, NO_MODEL],
  sortProperties: [{ type: 'sortProperties', ...at }, NO_MODEL],
  setProperties: [{ type: 'setProperties', ...at, properties: [] }, NO_MODEL],
  setAccessType: [
    { type: 'setAccessType', target: concept, accessType: 'read', expected: 'any' },
    NO_MODEL,
  ],
  setDirected: [
    { type: 'setDirected', target: concept, directed: true, expected: 'any' },
    NO_MODEL,
  ],
  setStrength: [{ type: 'setStrength', target: concept, strength: '+', expected: 'any' }, NO_MODEL],
  setJunctionType: [
    { type: 'setJunctionType', target: concept, junctionType: 'or', expected: 'any' },
    NO_MODEL,
  ],
  setSpecialization: [
    { type: 'setSpecialization', target: concept, profile: 'p', expected: 'any' },
    NO_MODEL,
  ],
  setViewpoint: [{ type: 'setViewpoint', target: view, viewpoint: '', expected: 'any' }, NO_MODEL],
  setConnectionRouter: [
    { type: 'setConnectionRouter', target: view, connectionRouterType: 0, expected: 'any' },
    NO_MODEL,
  ],
  setArmSettings: [
    {
      type: 'setArmSettings',
      settings: {
        createRelationWhenAddingNewElement: true,
        createRelationWhenAddingModelTreeElement: true,
        createRelationWhenMovingElement: true,
        useNestedConnections: true,
        newRelationsTypes: [],
        newReverseRelationsTypes: [],
        hiddenRelationsTypes: [],
      },
      expected: 'any',
    },
    NO_MODEL,
  ],
  setFormat: [{ type: 'setFormat', ...at, formats: { alpha: 1 } }, NO_MODEL],
  setLabelExpression: [{ type: 'setLabelExpression', ...at, expression: '' }, NO_MODEL],
  setAppearanceDefaults: [
    {
      type: 'setAppearanceDefaults',
      defaults: { ...DEFAULTS, fillColours: {}, figures: {} },
      expected: 'any',
    },
    NO_MODEL,
  ],
  delete: [
    { type: 'delete', targets: [{ target: concept, expected: 'any' }] },
    '404 ModelNotFound: No such model is stored',
  ],
  restore: [
    {
      type: 'restore',
      targets: [component],
      objects: [{ container: view, object: note }],
      targetPositions: {},
    },
    NO_MODEL,
  ],
  createElement: [
    { type: 'createElement', folder: 'f', elementType: 'BusinessActor' },
    '404 ObjectNotFound: The model has no folder f',
  ],
  createRelationship: [
    {
      type: 'createRelationship',
      relationshipType: 'AssociationRelationship',
      source: 'c',
      target: 'c',
    },
    NO_MODEL,
  ],
  createFolder: [
    { type: 'createFolder', parent: 'f' },
    '404 ObjectNotFound: The model has no folder f',
  ],
  createView: [
    { type: 'createView', folder: 'f', viewType: 'ArchimateDiagramModel' },
    '404 ObjectNotFound: The model has no folder f',
  ],
  move: [{ type: 'move', moves: [{ target: concept, expected: 'any', folder: 'f' }] }, NO_MODEL],
  duplicate: [{ type: 'duplicate', targets: [{ target: concept }] }, NO_MODEL],
  addComponents: [
    { type: 'addComponents', components: [{ container: view, object: note }] },
    '404 ObjectNotFound: The model has no view v',
  ],
  setBounds: [{ type: 'setBounds', changes: [{ ...at, bounds: BOUNDS }] }, NO_MODEL],
  reparentComponents: [
    { type: 'reparentComponents', moves: [{ ...at, container: view, bounds: BOUNDS }] },
    NO_MODEL,
  ],
  reorderComponents: [{ type: 'reorderComponents', changes: [{ ...at, position: 0 }] }, NO_MODEL],
  setBendpoints: [{ type: 'setBendpoints', changes: [{ ...at, bendpoints: [] }] }, NO_MODEL],
  reconnect: [{ type: 'reconnect', ...at, end: 'source', component: 'e' }, NO_MODEL],
  invertRelationships: [
    { type: 'invertRelationships', targets: [{ target: concept, expected: 'any' }] },
    NO_MODEL,
  ],
  setConnectionEnds: [
    {
      type: 'setConnectionEnds',
      relationships: [],
      connections: [{ ...at, ends: { source: 'e', target: 'f' }, bendpoints: [] }],
    },
    NO_MODEL,
  ],
  paste: [
    {
      type: 'paste',
      view: 'v',
      snapshot: {
        model: 'm1',
        viewClass: 'ArchimateDiagramModel',
        objects: [note],
        connections: [],
        concepts: [],
        profiles: [],
      },
      offset: { x: 0, y: 0 },
    },
    NO_MODEL,
  ],
  generateView: [
    { type: 'generateView', elements: ['c'], viewpoint: '', name: 'G', allConnections: false },
    '404 ObjectNotFound: The model has no element c',
  ],
  addImage: [{ type: 'addImage', path: 'images/a.png', data: PNG }, NO_MODEL],
  deleteImage: [{ type: 'deleteImage', path: 'images/a.png' }, NO_MODEL],
  createProfile: [
    { type: 'createProfile', id: 'p', name: 'P', conceptType: 'BusinessActor' },
    NO_MODEL,
  ],
  setProfile: [{ type: 'setProfile', target: profile, name: 'P', expected: 'any' }, NO_MODEL],
  deleteProfile: [{ type: 'deleteProfile', target: profile, expected: 'any' }, NO_MODEL],
  changePropertyKeys: [{ type: 'changePropertyKeys', renames: [], deletes: ['k'] }, NO_MODEL],
  setPropertyLists: [
    {
      type: 'setPropertyLists',
      lists: [{ target: concept, properties: [], expected: 'any' }],
    },
    NO_MODEL,
  ],
  importModel: [{ type: 'importModel', file: FILE, update: false, updateAll: false }, NO_MODEL],
  importCsv: [{ type: 'importCsv', elements: '' }, NO_MODEL],
  replaceModel: [
    {
      type: 'replaceModel',
      expected: 'any',
      model: createModel('Next') as unknown as Record<string, unknown>,
      images: { add: [], remove: [] },
    },
    NO_MODEL,
  ],
  changeId: [
    { type: 'changeId', target: { kind: 'concept', id: 'a b' }, id: 'c', expected: 'any' },
    NO_MODEL,
  ],
  compound: [
    { type: 'compound', operations: [{ type: 'setPurpose', purpose: 'P', expected: 'any' }] },
    NO_MODEL,
  ],
};

describe('an operation on a model that is gone', () => {
  let built: OperationsApp;
  beforeAll(async () => {
    built = await operationsApp([['m1', createModel('Stored')]], { grantedButGone: ['none'] });
  });
  afterAll(() => built.app.close());

  it.each(Object.entries(OPERATIONS))('%s', async (_type, [operation, words]) => {
    const response = await operate(built.app, operation, { modelId: 'none' });
    const { code, message } = response.json<OperationErrorResponse>();
    expect(`${String(response.statusCode)} ${code}: ${message}`).toBe(words);
    const gone = modelIri(BASE_IRI, 'none');
    expect(built.healthyData.stored().filter(({ triple }) => triple.subject === gone)).toEqual([]);
  });
});

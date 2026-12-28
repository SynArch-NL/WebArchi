// The round trip of every operation (acceptance of iteration 9): after one operation of every type
// of the contract, the model exports as a file that Archi's checker accepts, and that file reads as
// the stored model. A new type of operation fails this test until it is added here. Each answer
// gives every object whose version the operation changed, as a client follows its own change
// (ADR-0014, issue #365), and recorded as the client records its own edit, every such object is
// followed, but after an inverse, which the client sends as an undo or a redo and after which it
// forgets the objects that the answer names. This holds what each operation here changes: a type
// that changes objects only in a case that no operation here makes is held by the contract runs of
// `own-versions.test.ts` where it has one, and by the review. And each operation here that adds an
// object to a view that exists, or nests one in another container, is one that the editing package
// takes for one (`addsObjects`, and `mayBringObjects` for another tab, which knows only its types;
// issue #506). That holds what the operations here do too: none of the restores and imports here brings
// an object into a view that exists, which `adds-objects.test.ts` holds. In the same way it holds which
// operations change a relationship (issue #609, `changes-relationships.test.ts`). After each operation the
// model says that the signed-in user made the change, at the time of the request, and with which
// operation (issue #315): each builder of the editor writes that last change itself.

import { readFileSync } from 'node:fs';

import { loadArchimateFile } from '@webarchi/archimate-io';
import {
  circularConnectionBendpoints,
  ARCHI_MODEL_VERSION,
  compareModels,
  createObject,
  visitModel,
  type ArchimateModel,
  type ModelObject,
} from '@webarchi/core';
import { addsObjects, mayBringObjects, relationshipsChangedBy } from '@webarchi/editing';
import { modelIri, triplesToModel } from '@webarchi/model-rdf';
import { describe, expect, it } from 'vitest';

import type { AppInstance } from '../src/app-instance.ts';
import { operationTypes } from '../src/models/changes.ts';
import {
  SingleOperation,
  type ConceptTarget,
  type CopySnapshot,
  type Operation,
  type OperationResult,
} from '../src/models/operations-contract.ts';
import {
  BASE_IRI,
  OWNER,
  broughtIntoViews,
  objectsOfViews,
  operate,
  operationsApp,
  relationshipsOf,
  storedLastChange,
  unansweredChanges,
  unfollowedChanges,
  versionOf,
  versionsOfEveryObject,
  withChildOfView,
} from './operations-app.ts';

const ARCHISURANCE = new URL(
  '../../../archi-master/tests/com.archimatetool.testsupport/testdata/models/Archisurance.archimate',
  import.meta.url,
);
const archisurance = loadArchimateFile(new Uint8Array(readFileSync(ARCHISURANCE))).model;
// The "Goal and Principle View" with its group "Products & Services Goals", and a note in it.
const GOAL_VIEW = '16fe3cf9';
const GROUP = 'ecc8b6ec';
const NOTE = 'id-note';
const model = withChildOfView(
  {
    ...archisurance,
    profiles: [
      { eClass: 'Profile', id: 'p-customer', name: 'Customer', conceptType: 'BusinessActor' },
    ],
  } as unknown as ArchimateModel,
  GOAL_VIEW,
  createObject('DiagramModelNote', {
    id: NOTE,
    content: 'A note',
    bounds: createObject('Bounds', { x: 600, y: 12, width: 185, height: 80 }),
  }),
);

function firstOf(className: string): string {
  let found = '';
  visitModel(archisurance, (object: ModelObject) => {
    if (found === '' && object.eClass === className) {
      found = (object as unknown as { id: string }).id;
    }
  });
  return found;
}

const topFolder = (type: string) =>
  (archisurance.folders.find((folder) => folder.type === type) as { id: string } | undefined)?.id ??
  '';
const concept = (id: string): ConceptTarget => ({ kind: 'concept', id });
const actor = concept(firstOf('BusinessActor'));
const role = concept(firstOf('BusinessRole'));
const access = concept(firstOf('AccessRelationship'));
const association = concept(firstOf('AssociationRelationship'));
const node = concept(firstOf('Node'));
/** A triggering's connection that three views show, and an object in its view to move it to. */
const TRIGGERING_CONNECTION = '3798';
const TRIGGERING_OTHER_END = '3776';

const SVG_PATH = 'images/_roundTripRoundTripRoundTr.svg';
const SVG = new TextEncoder().encode(
  '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"/>',
);
/** The smallest PNG file: one transparent pixel. */
const PNG = Uint8Array.from(
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
    'base64',
  ),
);

/** The version of a specialization, from the versions route. */
async function profileVersion(app: AppInstance, id: string): Promise<string> {
  const response = await app.inject({ url: `/api/models/m1/versions?ids=${id}` });
  return response.json<{ items: { version: string }[] }>().items[0]?.version ?? '';
}

/** The types of the contract: every single operation, and the compound. */
const CONTRACT_TYPES = [
  ...SingleOperation.anyOf.map((schema) => schema.properties.type.const),
  'compound',
].sort();

/** One operation of every type, each built against the versions read just before it. */
const steps: ((app: AppInstance) => Promise<Operation>)[] = [
  async (app) => ({
    type: 'rename',
    target: actor,
    name: 'Round trip',
    expected: await versionOf(app, actor),
  }),
  async (app) => ({
    type: 'setDocumentation',
    target: actor,
    documentation: 'Documented',
    expected: await versionOf(app, actor),
  }),
  async (app) => ({
    type: 'setPurpose',
    purpose: 'A purpose',
    expected: await versionOf(app, { kind: 'model' }),
  }),
  // The diagram components with attributes of their own: a group's name and properties, and a
  // note's text.
  async (app) => ({
    type: 'rename',
    target: { kind: 'component', id: GROUP },
    name: 'Goals',
    expected: await versionOf(app, { kind: 'component', id: GROUP }),
  }),
  async (app) => ({
    type: 'addProperty',
    target: { kind: 'component', id: GROUP },
    key: 'owner',
    value: 'Sales',
    expected: await versionOf(app, { kind: 'component', id: GROUP }),
  }),
  async (app) => ({
    type: 'setContent',
    target: { kind: 'component', id: NOTE },
    content: 'Round trip',
    expected: await versionOf(app, { kind: 'component', id: NOTE }),
  }),
  // The view operations: an object for the actor in the view, moved and resized, moved into the
  // group, and brought to the front of the group.
  () =>
    Promise.resolve({
      type: 'addComponents',
      components: [
        {
          container: { kind: 'view', id: GOAL_VIEW },
          object: {
            eClass: 'DiagramModelArchimateObject',
            id: 'id-object',
            archimateElement: actor.id,
            bounds: { x: 500, y: 500, width: 120, height: 55 },
          },
        },
      ],
    }),
  async (app) => ({
    type: 'setBounds',
    changes: [
      {
        target: { kind: 'component', id: 'id-object' },
        expected: await versionOf(app, { kind: 'component', id: 'id-object' }),
        bounds: { x: 520, y: 510, width: 160, height: 60 },
      },
    ],
  }),
  async (app) => ({
    type: 'reparentComponents',
    moves: [
      {
        target: { kind: 'component', id: 'id-object' },
        expected: await versionOf(app, { kind: 'component', id: 'id-object' }),
        container: { kind: 'component', id: GROUP },
        bounds: { x: 20, y: 130, width: 160, height: 60 },
      },
    ],
  }),
  async (app) => ({
    type: 'reorderComponents',
    changes: [
      {
        target: { kind: 'component', id: 'id-object' },
        expected: await versionOf(app, { kind: 'component', id: 'id-object' }),
        position: 4,
      },
    ],
  }),
  // The connection operations: a plain connection from the note to the object and a circular
  // one on the note, with their bendpoints, and Manhattan routing for the view.
  () =>
    Promise.resolve({
      type: 'addComponents',
      components: [
        {
          container: { kind: 'component', id: NOTE },
          object: {
            eClass: 'DiagramModelConnection',
            id: 'id-connection',
            source: NOTE,
            target: 'id-object',
          },
        },
        {
          container: { kind: 'component', id: NOTE },
          object: {
            eClass: 'DiagramModelConnection',
            id: 'id-loop',
            source: NOTE,
            target: NOTE,
            bendpoints: circularConnectionBendpoints(185, 80).map((bendpoint) => ({
              eClass: 'DiagramModelBendpoint',
              ...bendpoint,
            })),
          },
        },
      ],
    }),
  async (app) => ({
    type: 'setBendpoints',
    changes: [
      {
        target: { kind: 'component', id: 'id-connection' },
        expected: await versionOf(app, { kind: 'component', id: 'id-connection' }),
        bendpoints: [{ startX: 40, startY: -30, endX: -60, endY: 20 }],
      },
    ],
  }),
  async (app) => ({
    type: 'setConnectionRouter',
    target: { kind: 'view', id: GOAL_VIEW },
    connectionRouterType: 2,
    expected: await versionOf(app, { kind: 'view', id: GOAL_VIEW }),
  }),
  // The connection operations of the model: the plain connection to the group and back, a
  // triggering's connection to another object, which moves the triggering's end and its connections
  // in the other views, an association turned round in every view, and the model's ARM settings.
  async (app) => ({
    type: 'reconnect',
    target: { kind: 'component', id: 'id-connection' },
    expected: await versionOf(app, { kind: 'component', id: 'id-connection' }),
    end: 'target',
    component: GROUP,
  }),
  async (app) => ({
    type: 'reconnect',
    target: { kind: 'component', id: TRIGGERING_CONNECTION },
    expected: await versionOf(app, { kind: 'component', id: TRIGGERING_CONNECTION }),
    end: 'target',
    component: TRIGGERING_OTHER_END,
  }),
  async (app) => ({
    type: 'setConnectionEnds',
    relationships: [],
    connections: [
      {
        target: { kind: 'component', id: 'id-connection' },
        expected: await versionOf(app, { kind: 'component', id: 'id-connection' }),
        ends: { source: NOTE, target: 'id-object' },
        bendpoints: [{ startX: 10, startY: 20, endX: 30, endY: 40 }],
      },
    ],
  }),
  async (app) => ({
    type: 'invertRelationships',
    targets: [{ target: association, expected: await versionOf(app, association) }],
  }),
  async (app) => ({
    type: 'setArmSettings',
    settings: {
      useNestedConnections: true,
      createRelationWhenAddingNewElement: true,
      createRelationWhenAddingModelTreeElement: false,
      createRelationWhenMovingElement: true,
      newRelationsTypes: ['CompositionRelationship', 'AggregationRelationship'],
      newReverseRelationsTypes: ['ServingRelationship'],
      hiddenRelationsTypes: ['CompositionRelationship', 'AggregationRelationship'],
    },
    expected: await versionOf(app, { kind: 'model' }),
  }),
  // An image added and deleted again, and an SVG image that the component below shows.
  () =>
    Promise.resolve({
      type: 'addImage',
      path: 'images/_unusedUnusedUnusedUnused.png',
      data: Buffer.from(PNG).toString('base64'),
    }),
  () => Promise.resolve({ type: 'deleteImage', path: 'images/_unusedUnusedUnusedUnused.png' }),
  () =>
    Promise.resolve({
      type: 'addImage',
      path: SVG_PATH,
      data: Buffer.from(SVG).toString('base64'),
    }),
  // Specializations: one created with the SVG image, renamed, given to the actor, and one
  // created, given to a node, and deleted again, which takes it from the node.
  () =>
    Promise.resolve({
      type: 'createProfile',
      id: 'id-profile',
      name: 'Supplier',
      conceptType: 'BusinessActor',
      imagePath: SVG_PATH,
    }),
  async (app) => ({
    type: 'setProfile',
    target: { kind: 'profile', id: 'id-profile' },
    name: 'Client',
    expected: await profileVersion(app, 'id-profile'),
  }),
  async (app) => ({
    type: 'setSpecialization',
    target: actor,
    profile: 'id-profile',
    expected: await versionOf(app, actor),
  }),
  () =>
    Promise.resolve({
      type: 'createProfile',
      id: 'id-gone',
      name: 'Gone',
      conceptType: 'Node',
    }),
  async (app) => ({
    type: 'setSpecialization',
    target: node,
    profile: 'id-gone',
    expected: await versionOf(app, node),
  }),
  async (app) => ({
    type: 'deleteProfile',
    target: { kind: 'profile', id: 'id-gone' },
    expected: await profileVersion(app, 'id-gone'),
  }),
  // The formats of a component, a label expression, and the model's appearance defaults.
  async (app) => ({
    type: 'setFormat',
    target: { kind: 'component', id: 'id-object' },
    formats: {
      fillColor: '#ABCDEF',
      gradient: 2,
      alpha: 200,
      lineColor: '#123456',
      deriveElementLineColor: false,
      lineWidth: 3,
      lineAlpha: 100,
      lineStyle: 1,
      iconColor: '#ff0000',
      textAlignment: 4,
      textPosition: 2,
      font: '1|Arial|11.0|1|',
      fontColor: '#00008b',
      figure: 1,
      iconVisible: 1,
      imageSource: 1,
      imagePath: SVG_PATH,
      imagePosition: 9,
    },
    expected: await versionOf(app, { kind: 'component', id: 'id-object' }),
  }),
  async (app) => ({
    type: 'setLabelExpression',
    target: { kind: 'component', id: NOTE },
    expression: '${content} (${type})',
    expected: await versionOf(app, { kind: 'component', id: NOTE }),
  }),
  async (app) => ({
    type: 'setAppearanceDefaults',
    defaults: {
      fillColours: { BusinessActor: '#eeeeee', DiagramModelLegend: '#ffffcc' },
      elementLineColour: '#333333',
      connectionLineColour: null,
      deriveElementLineColours: false,
      figures: { Goal: 1 },
    },
    expected: await versionOf(app, { kind: 'model' }),
  }),
  async (app) => ({
    type: 'addProperty',
    target: actor,
    key: 'b',
    value: '2',
    expected: await versionOf(app, actor),
  }),
  async (app) => ({
    type: 'addProperty',
    target: actor,
    key: 'a',
    value: '1',
    expected: await versionOf(app, actor),
  }),
  async (app) => ({
    type: 'setProperty',
    target: actor,
    index: 0,
    value: 'two',
    expected: await versionOf(app, actor),
  }),
  async (app) => ({ type: 'sortProperties', target: actor, expected: await versionOf(app, actor) }),
  async (app) => ({
    type: 'moveProperty',
    target: actor,
    from: 1,
    to: 0,
    expected: await versionOf(app, actor),
  }),
  async (app) => ({
    type: 'setProperties',
    target: actor,
    properties: [
      { key: 'k', value: 'v' },
      { key: 'x', value: 'y' },
    ],
    expected: await versionOf(app, actor),
  }),
  async (app) => ({
    type: 'removeProperty',
    target: actor,
    index: 1,
    expected: await versionOf(app, actor),
  }),
  // The Properties Manager: the key of the actor's property renamed, deleted, and set back by the
  // inverse of the delete.
  () =>
    Promise.resolve({
      type: 'changePropertyKeys',
      renames: [{ key: 'k', newKey: 'renamed' }],
      deletes: [],
    }),
  async (app) => {
    const deleted = await operate(app, {
      type: 'changePropertyKeys',
      renames: [],
      deletes: ['renamed'],
    });
    return deleted.json<OperationResult>().inverse;
  },
  () =>
    Promise.resolve({
      type: 'createFolder',
      parent: topFolder('business'),
      id: 'id-folder',
      name: 'Folder',
    }),
  () =>
    Promise.resolve({
      type: 'createElement',
      folder: 'id-folder',
      elementType: 'BusinessActor',
      id: 'id-new',
    }),
  () =>
    Promise.resolve({
      type: 'createView',
      folder: topFolder('diagrams'),
      viewType: 'ArchimateDiagramModel',
      id: 'id-view',
    }),
  () =>
    Promise.resolve({
      type: 'createView',
      folder: topFolder('diagrams'),
      viewType: 'SketchModel',
      id: 'id-sketch',
    }),
  () =>
    Promise.resolve({
      type: 'createRelationship',
      relationshipType: 'AssignmentRelationship',
      source: actor.id,
      target: role.id,
      id: 'id-assignment',
    }),
  () =>
    Promise.resolve({
      type: 'createElement',
      folder: topFolder('motivation'),
      elementType: 'Goal',
      id: 'id-goal-1',
    }),
  () =>
    Promise.resolve({
      type: 'createElement',
      folder: topFolder('motivation'),
      elementType: 'Goal',
      id: 'id-goal-2',
    }),
  () =>
    Promise.resolve({
      type: 'createRelationship',
      relationshipType: 'InfluenceRelationship',
      source: 'id-goal-1',
      target: 'id-goal-2',
      id: 'id-influence',
    }),
  async (app) => ({
    type: 'setStrength',
    target: concept('id-influence'),
    strength: '+',
    expected: await versionOf(app, concept('id-influence')),
  }),
  async (app) => ({
    type: 'setAccessType',
    target: access,
    accessType: 'read',
    expected: await versionOf(app, access),
  }),
  async (app) => ({
    type: 'setDirected',
    target: association,
    directed: true,
    expected: await versionOf(app, association),
  }),
  () =>
    Promise.resolve({
      type: 'createElement',
      folder: topFolder('other'),
      elementType: 'Junction',
      id: 'id-junction',
    }),
  async (app) => ({
    type: 'setJunctionType',
    target: concept('id-junction'),
    junctionType: 'or',
    expected: await versionOf(app, concept('id-junction')),
  }),
  async (app) => ({
    type: 'setSpecialization',
    target: actor,
    profile: 'p-customer',
    expected: await versionOf(app, actor),
  }),
  () =>
    Promise.resolve({
      type: 'createElement',
      folder: topFolder('business'),
      elementType: 'BusinessActor',
      id: 'id-new-customer',
      profile: 'p-customer',
    }),
  async (app) => ({
    type: 'setViewpoint',
    target: { kind: 'view', id: 'id-view' },
    viewpoint: 'layered',
    expected: await versionOf(app, { kind: 'view', id: 'id-view' }),
  }),
  async (app) => ({
    type: 'move',
    moves: [{ target: actor, expected: await versionOf(app, actor), folder: 'id-folder' }],
  }),
  () =>
    Promise.resolve({
      type: 'duplicate',
      targets: [
        { target: actor },
        { target: { kind: 'view', id: firstOf('ArchimateDiagramModel') } },
      ],
    }),
  // A view generated for the actor, with every connection between its elements.
  () =>
    Promise.resolve({
      type: 'generateView',
      elements: [actor.id],
      viewpoint: '',
      name: 'Generated View for the actor',
      allConnections: true,
    }),
  // A copy of the group with what it holds, pasted into its own view: copies of its concepts.
  async (app) => {
    const response = await app.inject({
      method: 'POST',
      url: `/api/models/m1/views/${GOAL_VIEW}/snapshot`,
      payload: { components: [GROUP] },
    });
    return {
      type: 'paste',
      view: GOAL_VIEW,
      snapshot: response.json<CopySnapshot>(),
      offset: { x: 10, y: 10 },
    };
  },
  async (app) => ({
    type: 'compound',
    operations: [
      { type: 'rename', target: role, name: 'Compound', expected: await versionOf(app, role) },
      {
        type: 'createElement',
        folder: 'id-folder',
        elementType: 'BusinessRole',
        id: 'id-in-compound',
      },
    ],
  }),
  async (app) => ({
    type: 'delete',
    targets: [{ target: concept('id-new'), expected: await versionOf(app, concept('id-new')) }],
  }),
  // A new ID for the role (issue #372), in the form that restores, which any ID takes.
  async (app) => ({
    type: 'changeId',
    target: role,
    id: 'id-role',
    expected: await versionOf(app, role),
    restore: true,
  }),
];

describe('the round trip of every operation', { timeout: 60_000 }, () => {
  it('exports the model after every type of operation as the stored model', async () => {
    let clock = Date.UTC(2026, 9, 11);
    const { app, healthyData } = await operationsApp([['m1', model]], {
      now: () => new Date(clock),
    });
    const applied = new Set<string>();
    /**
     * Operates, and holds the answer to every object whose version the operation changed: given
     * with its version, and followed as the client follows its own edit unless it is an inverse.
     * The last change that the model holds after it is that of this request.
     */
    const operated = async (operation: Operation, inverse = false): Promise<OperationResult> => {
      clock += 1000;
      const before = versionsOfEveryObject(healthyData);
      const held = objectsOfViews(healthyData);
      const related = relationshipsOf(healthyData).join();
      const response = await operate(app, operation);
      expect(response.statusCode, `${operation.type}: ${response.body}`).toBe(200);
      const answer = response.json<OperationResult>();
      expect(answer.changed, operation.type).toBe(true);
      const after = versionsOfEveryObject(healthyData);
      expect(unansweredChanges(before, after, operation, answer), operation.type).toEqual([]);
      expect(storedLastChange(healthyData), operation.type).toEqual({
        by: [OWNER],
        at: [new Date(clock).toISOString()],
        operation: [operation.type],
      });
      const came = broughtIntoViews(held, objectsOfViews(healthyData));
      const sent = operation as Parameters<typeof addsObjects>[0];
      if (came.added.length > 0) {
        expect(addsObjects(sent), operation.type).toBe(true);
      }
      if (came.brought.length > 0) {
        expect(mayBringObjects(operationTypes(operation)), operation.type).toBe(true);
      }
      if (relationshipsOf(healthyData).join() !== related) {
        expect(relationshipsChangedBy(sent), operation.type).not.toEqual([]);
      }
      if (!inverse) {
        expect(unfollowedChanges(before, after, operation, answer), operation.type).toEqual([]);
      }
      applied.add(operation.type);
      return answer;
    };
    let lastDelete: Operation | undefined;
    for (const step of steps) {
      const operation = await step(app);
      const answer = await operated(operation);
      if (operation.type === 'delete') {
        lastDelete = answer.inverse;
      }
    }
    // The restore, as the inverse of the delete.
    if (lastDelete !== undefined) {
      await operated(lastDelete, true);
    }
    // The import of Archi's importer test model, with the model's settings, and its inverse,
    // which puts the model back.
    const imported = await operated({
      type: 'importModel',
      file: readFileSync(
        new URL(
          '../../../archi-master/tests/com.archimatetool.modelimporter.tests/testdata/test.archimate',
          import.meta.url,
        ),
      ).toString('base64'),
      update: true,
      updateAll: true,
    });
    await operated(imported.inverse, true);
    const csvImported = await operated({
      type: 'importCsv',
      elements:
        '"ID","Type","Name","Documentation","Specialization"\r\n"csv-actor","BusinessActor","From CSV","",""',
    });
    await operated(csvImported.inverse, true);
    expect([...applied].sort()).toEqual(CONTRACT_TYPES);

    const exported = await app.inject({ url: '/api/models/m1/export' });
    expect(exported.statusCode).toBe(200);
    const file = loadArchimateFile(new Uint8Array(exported.rawPayload));
    expect(file.modelCheck).toEqual([]);
    // The image in use, and only that one, is in the archive.
    expect([...file.images.keys()]).toEqual([SVG_PATH]);
    expect(file.images.get(SVG_PATH)).toEqual(SVG);
    const stored = triplesToModel(
      healthyData.stored().map(({ triple }) => triple),
      modelIri(BASE_IRI, 'm1'),
    );
    expect(compareModels({ ...file.model, version: ARCHI_MODEL_VERSION }, stored.model)).toEqual(
      [],
    );
  });
});

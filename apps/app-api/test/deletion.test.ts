// Deleting from the model (ADR-0014), as Archi's DeleteCommandHandlerTests check it on their model
// testDeleteHandler.archimate: what a delete takes along, the impact of a dry run, the top-level
// folders that stay, and the restore that undoes a delete. A second copy of the model shows that a
// delete stays within its model, as Archi's test of two models does.

import { readFileSync } from 'node:fs';

import { loadArchimateFile } from '@webarchi/archimate-io';
import {
  RDF_FEATURES,
  RDF_TERMS,
  relationshipsMatrix,
  VIEWPOINTS,
  mapModel,
  type ModelObject,
} from '@webarchi/core';
import { modelIri, modelToTriples, resourceIri, type RdfTriple } from '@webarchi/model-rdf';
import { describe, expect, it } from 'vitest';

import type { AppInstance } from '../src/app-instance.ts';
import { buildApp } from '../src/app.ts';
import { createHealthyDataClient } from '../src/healthydata/client.ts';
import { createMetamodelService } from '../src/metamodel/service.ts';
import { createModelCatalog } from '../src/models/catalog.ts';
import { createModelStore } from '../src/models/model-store.ts';
import type {
  Operation,
  OperationErrorResponse,
  OperationResult,
  RestoreOperation,
} from '../src/models/operations-contract.ts';
import { createModelEditor } from '../src/models/operations.ts';
import { createModelReader } from '../src/models/reader.ts';
import { memoryHealthyData, type MemoryHealthyData } from '@webarchi/healthydata-client/testing';
import { UNUSED_IMPORTER, UNUSED_TEMPLATES } from './unused-editor.ts';

const BASE_IRI = 'https://synarch.nl/id/';
const M1 = modelIri(BASE_IRI, 'm1');
const DELETE_HANDLER = new URL(
  '../../../archi-master/tests/com.archimatetool.editor.tests/testdata/models/testDeleteHandler.archimate',
  import.meta.url,
);
const model = loadArchimateFile(new Uint8Array(readFileSync(DELETE_HANDLER))).model;

function predicateOf(feature: string): string {
  const mapping = RDF_FEATURES[feature];
  if (mapping === undefined || !('predicate' in mapping)) {
    throw new Error(feature);
  }
  return mapping.predicate;
}
const ELEMENT = predicateOf('DiagramModelArchimateObject.archimateElement');
const RELATIONSHIP = predicateOf('DiagramModelArchimateConnection.archimateRelationship');
const LAST_CHANGE = new Set<string>([
  RDF_TERMS.lastChangedBy,
  RDF_TERMS.lastChangedAt,
  RDF_TERMS.lastOperation,
]);

/** The IDs of the fixture, named as in DeleteCommandHandlerTests. */
const ID = {
  businessActor: '31a27739',
  businessRole: '8ab84e91',
  contract: 'd856464a',
  assessment: '46d0abd5',
  driver: '8ecabfc2',
  folderWithElements: '0bd99416',
  subfolder: '02460ff1',
  applicationCollaboration: 'e836c6be',
  dataObject: 'd1247cf1',
  applicationComponent: 'b5742e18',
  assignment: '3bede7f0',
  influence: 'bfb084f7',
  access: 'd934bb5f',
  specialization: 'ff805459',
  businessFolder: '272c8c4d',
  view2: '12917bec',
  viewReference: '99a52921',
  roleObjectInView2: '3d225d7c',
  assessmentObjectInView2: 'e6a69516',
  driverObjectInView2: '9fb7222b',
  influenceConnection: '8cb15a1c',
} as const;

interface Setup {
  readonly app: AppInstance;
  readonly healthyData: MemoryHealthyData;
}

async function setUp(): Promise<Setup> {
  const healthyData = memoryHealthyData([
    ...modelToTriples(model, { baseIri: BASE_IRI, modelId: 'm1' }),
    ...modelToTriples(model, { baseIri: BASE_IRI, modelId: 'm2' }),
  ]);
  const client = createHealthyDataClient({
    baseUrl: new URL('http://healthydata.test'),
    timeoutMs: 1000,
    fetch: healthyData.fetch,
  });
  const store = createModelStore(client, {
    writeTimeoutMs: 1000,
    maxBodyBytes: 64 * 1024 * 1024,
    tripleBudget: 200_000,
  });
  const app = await buildApp({
    config: { logLevel: 'silent', revision: 'test', importMaxBytes: 32 * 1024 * 1024 },
    healthyData: client,
    metamodel: createMetamodelService(() => Promise.reject(new Error('unused'))),
    models: UNUSED_IMPORTER,
    catalog: createModelCatalog({ client, store, baseIri: BASE_IRI }),
    reader: createModelReader({ client, baseIri: BASE_IRI }),
    editor: createModelEditor({
      client,
      store,
      baseIri: BASE_IRI,
      maxUnpackedBytes: 32 * 1024 * 1024,
      rules: () => Promise.resolve(relationshipsMatrix),
      viewpoints: () => Promise.resolve(VIEWPOINTS.map((viewpoint) => viewpoint.id)),
    }),
    templates: UNUSED_TEMPLATES,
  });
  return { app, healthyData };
}

type Kind = 'concept' | 'folder' | 'view';

const routeOf = (kind: Kind, id: string, modelId = 'm1') =>
  kind === 'concept'
    ? `/api/models/${modelId}/concepts/${id}`
    : kind === 'folder'
      ? `/api/models/${modelId}/tree/${id}`
      : `/api/models/${modelId}/views/${id}`;

async function exists(app: AppInstance, kind: Kind, id: string, modelId = 'm1') {
  const { statusCode } = await app.inject({ url: routeOf(kind, id, modelId) });
  expect([200, 404], `${kind} ${id}`).toContain(statusCode);
  return statusCode === 200;
}

async function versionOf(app: AppInstance, kind: Kind, id: string): Promise<string> {
  return (await app.inject({ url: routeOf(kind, id) })).json<{ version: string }>().version;
}

async function operate(app: AppInstance, operation: Operation, dryRun?: boolean) {
  return app.inject({
    method: 'POST',
    url: '/api/models/m1/operations',
    payload: { operation, ...(dryRun === undefined ? {} : { dryRun }) },
  });
}

async function remove(app: AppInstance, ...targets: (readonly [Kind, string])[]) {
  return operate(app, {
    type: 'delete',
    targets: await Promise.all(
      targets.map(async ([kind, id]) => ({
        target: { kind, id },
        expected: await versionOf(app, kind, id),
      })),
    ),
  });
}

/** Whether a diagram component of model m1 shows the concept. */
function referenced(healthyData: MemoryHealthyData, conceptId: string): boolean {
  const concept = resourceIri(M1, 'concept', conceptId);
  return healthyData
    .stored()
    .some(
      ({ triple }) =>
        (triple.predicate === ELEMENT || triple.predicate === RELATIONSHIP) &&
        triple.object.value === concept,
    );
}

/** The stored triples of a model, without its last change, as comparable keys. */
function contentOf(healthyData: MemoryHealthyData, modelIriOf = M1): string[] {
  const inModel = (triple: RdfTriple) =>
    triple.subject === modelIriOf || triple.subject.startsWith(`${modelIriOf}/`);
  return healthyData
    .stored()
    .map(({ triple }) => triple)
    .filter((triple) => inModel(triple) && !LAST_CHANGE.has(triple.predicate))
    .map((triple) => JSON.stringify(triple))
    .sort();
}

describe('deleting from the model, as DeleteCommandHandlerTests', { timeout: 20_000 }, () => {
  it('deletes elements with what shows them, and one restore brings everything back', async () => {
    const { app, healthyData } = await setUp();
    const before = contentOf(healthyData);
    const elements = [ID.businessActor, ID.businessRole, ID.assessment, ID.driver];
    for (const id of elements) {
      expect(referenced(healthyData, id), id).toBe(true);
    }

    const response = await remove(app, ...elements.map((id) => ['concept', id] as const));

    expect(response.statusCode).toBe(200);
    for (const id of elements) {
      expect(await exists(app, 'concept', id), id).toBe(false);
      expect(referenced(healthyData, id), id).toBe(false);
    }
    const restored = await operate(app, response.json<OperationResult>().inverse);
    expect(restored.statusCode).toBe(200);
    for (const id of elements) {
      expect(await exists(app, 'concept', id), id).toBe(true);
      expect(referenced(healthyData, id), id).toBe(true);
    }
    expect(contentOf(healthyData)).toEqual(before);
  });

  it('deletes a folder with its subfolders and their elements, which views show no longer', async () => {
    const { app, healthyData } = await setUp();
    const response = await remove(app, ['folder', ID.folderWithElements]);
    expect(response.statusCode).toBe(200);
    expect(await exists(app, 'folder', ID.folderWithElements)).toBe(false);
    expect(await exists(app, 'folder', ID.subfolder)).toBe(false);
    for (const id of [ID.applicationCollaboration, ID.applicationComponent, ID.dataObject]) {
      expect(await exists(app, 'concept', id), id).toBe(false);
      expect(referenced(healthyData, id), id).toBe(false);
    }
    // The specialization between two deleted elements goes with them.
    expect(await exists(app, 'concept', ID.specialization)).toBe(false);
  });

  it('deletes the relationships attached to deleted elements', async () => {
    const { app, healthyData } = await setUp();
    await remove(app, ['concept', ID.businessActor], ['concept', ID.businessRole]);
    expect(await exists(app, 'concept', ID.assignment)).toBe(false);
    expect(referenced(healthyData, ID.assignment)).toBe(false);
  });

  it('deletes a relationship with its diagram connections, and keeps its ends', async () => {
    const { app, healthyData } = await setUp();
    expect(referenced(healthyData, ID.assignment)).toBe(true);
    await remove(app, ['concept', ID.assignment]);
    expect(await exists(app, 'concept', ID.assignment)).toBe(false);
    expect(referenced(healthyData, ID.assignment)).toBe(false);
    expect(await exists(app, 'concept', ID.businessActor)).toBe(true);
    expect(await exists(app, 'concept', ID.businessRole)).toBe(true);
  });

  it('deletes a view with the view references to it', async () => {
    const { app, healthyData } = await setUp();
    const reference = resourceIri(M1, 'component', ID.viewReference);
    expect(healthyData.stored().some(({ triple }) => triple.subject === reference)).toBe(true);
    await remove(app, ['view', ID.view2]);
    expect(await exists(app, 'view', ID.view2)).toBe(false);
    expect(healthyData.stored().some(({ triple }) => triple.subject === reference)).toBe(false);
  });

  it('keeps the top-level folders', async () => {
    const { app, healthyData } = await setUp();
    const before = contentOf(healthyData);
    const response = await remove(app, ['folder', ID.businessFolder]);
    expect(response.statusCode).toBe(400);
    expect(response.json<OperationErrorResponse>().code).toBe('FixedFolder');
    expect(contentOf(healthyData)).toEqual(before);
  });

  it('reports in a dry run what a delete takes along, and whether views show it', async () => {
    const { app, healthyData } = await setUp();
    const before = healthyData.stored();
    const shown = await operate(
      app,
      {
        type: 'delete',
        targets: [
          {
            target: { kind: 'concept', id: ID.businessActor },
            expected: await versionOf(app, 'concept', ID.businessActor),
          },
        ],
      },
      true,
    );
    expect(shown.statusCode).toBe(200);
    const impact = shown.json<OperationResult>().impact;
    expect(impact?.concepts.map(({ id }) => id).sort()).toEqual(
      [ID.businessActor, ID.assignment].sort(),
    );
    expect(impact?.components.length).toBeGreaterThan(0);
    expect(healthyData.stored()).toEqual(before);

    const hidden = await operate(
      app,
      {
        type: 'delete',
        targets: [
          {
            target: { kind: 'concept', id: ID.contract },
            expected: await versionOf(app, 'concept', ID.contract),
          },
        ],
      },
      true,
    );
    expect(hidden.json<OperationResult>().impact).toMatchObject({
      concepts: [
        { id: ID.contract, type: 'Contract' },
        { id: ID.access, type: 'AccessRelationship' },
      ].sort((a, b) => (a.id < b.id ? -1 : 1)),
      components: [],
    });
  });

  it('deletes the diagram objects nested in a deleted one, whose concepts stay', async () => {
    const { app, healthyData } = await setUp();
    await remove(app, ['concept', ID.businessRole]);
    for (const component of [
      ID.roleObjectInView2,
      ID.assessmentObjectInView2,
      ID.driverObjectInView2,
      ID.influenceConnection,
    ]) {
      const subject = resourceIri(M1, 'component', component);
      expect(
        healthyData.stored().some(({ triple }) => triple.subject === subject),
        component,
      ).toBe(false);
    }
    expect(await exists(app, 'concept', ID.assessment)).toBe(true);
    expect(await exists(app, 'concept', ID.influence)).toBe(true);
  });

  it('deletes within its own model only', async () => {
    const { app, healthyData } = await setUp();
    const other = contentOf(healthyData, modelIri(BASE_IRI, 'm2'));
    await remove(app, ['folder', ID.folderWithElements], ['concept', ID.businessActor]);
    expect(contentOf(healthyData, modelIri(BASE_IRI, 'm2'))).toEqual(other);
    expect(await exists(app, 'concept', ID.businessActor, 'm2')).toBe(true);
  });

  it('answers 409 for an outdated version of a target, and deletes nothing', async () => {
    const { app, healthyData } = await setUp();
    const before = contentOf(healthyData);
    const response = await operate(app, {
      type: 'delete',
      targets: [{ target: { kind: 'concept', id: ID.businessActor }, expected: 'outdated' }],
    });
    expect(response.statusCode).toBe(409);
    expect(response.json<OperationErrorResponse>().conflicts).toHaveLength(1);
    expect(contentOf(healthyData)).toEqual(before);
  });

  it('redoes a delete with the inverse of its restore', async () => {
    const { app } = await setUp();
    const deleted = await remove(app, ['concept', ID.businessActor]);
    const restored = await operate(app, deleted.json<OperationResult>().inverse);
    expect(restored.json<OperationResult>().inverse.type).toBe('delete');

    const redone = await operate(app, restored.json<OperationResult>().inverse);

    expect(redone.statusCode).toBe(200);
    expect(await exists(app, 'concept', ID.businessActor)).toBe(false);
  });

  it('refuses to restore what is stored already', async () => {
    const { app } = await setUp();
    const deleted = await remove(app, ['concept', ID.contract]);
    const restore = deleted.json<OperationResult>().inverse;
    expect((await operate(app, restore)).statusCode).toBe(200);
    const again = await operate(app, restore);
    expect(again.statusCode).toBe(409);
    expect(again.json<OperationErrorResponse>().code).toBe('ObjectExists');
  });

  it('refuses to restore a text that an .archimate file cannot hold', async () => {
    const { app } = await setUp();
    const deleted = await remove(app, ['concept', ID.contract]);
    const restore = deleted.json<OperationResult>().inverse as RestoreOperation;
    const [first, ...rest] = restore.objects;
    const response = await operate(app, {
      ...restore,
      objects: [
        { ...first, object: { ...first?.object, documentation: 'Bell \u0007' } },
        ...rest,
      ] as RestoreOperation['objects'],
    });
    expect(response.statusCode).toBe(400);
    expect(response.json<OperationErrorResponse>().code).toBe('InvalidText');
  });

  it('refuses a restore without targets, whose inverse would delete nothing (#361)', async () => {
    const { app, healthyData } = await setUp();
    const deleted = await remove(app, ['concept', ID.contract]);
    const restore = deleted.json<OperationResult>().inverse as RestoreOperation;
    const before = contentOf(healthyData);
    const untargeted: RestoreOperation = { ...restore, targets: [] };
    for (const operation of [
      untargeted,
      { type: 'compound', operations: [untargeted] },
    ] as Operation[]) {
      const response = await operate(app, operation);
      expect(response.statusCode, JSON.stringify(response.json())).toBe(400);
      expect(response.json<OperationErrorResponse>().code).toBe('InvalidRequest');
      expect(contentOf(healthyData)).toEqual(before);
    }
  });

  it('refuses to restore into a container that is gone', async () => {
    const { app } = await setUp();
    const deleted = await remove(app, ['concept', ID.applicationComponent]);
    await remove(app, ['folder', ID.folderWithElements]);
    const response = await operate(app, deleted.json<OperationResult>().inverse);
    expect(response.statusCode).toBe(409);
    expect(response.json<OperationErrorResponse>().code).toBe('ConflictingChange');
  });

  it('refuses a restore when another delete removed a relationship endpoint', async () => {
    const { app, healthyData } = await setUp();
    const deleted = await remove(app, ['concept', ID.businessActor]);
    await remove(app, ['concept', ID.businessRole]);
    const before = contentOf(healthyData);
    const inverse = deleted.json<OperationResult>().inverse;
    for (const operation of [inverse, { type: 'compound', operations: [inverse] }] as Operation[]) {
      const response = await operate(app, operation);
      expect(response.statusCode).toBe(409);
      expect(response.json<OperationErrorResponse>().code).toBe('ConflictingChange');
      expect(contentOf(healthyData)).toEqual(before);
    }
    expect((await app.inject({ url: '/api/models/m1/export' })).statusCode).toBe(200);
  });

  it('refuses to restore a view whose referenced concept is gone', async () => {
    const { app, healthyData } = await setUp();
    const deleted = await remove(app, ['view', ID.view2]);
    await remove(app, ['concept', ID.businessRole]);
    const before = contentOf(healthyData);
    const response = await operate(app, deleted.json<OperationResult>().inverse);
    expect(response.statusCode).toBe(409);
    expect(response.json<OperationErrorResponse>().code).toBe('ConflictingChange');
    expect(contentOf(healthyData)).toEqual(before);
    expect((await app.inject({ url: '/api/models/m1/export' })).statusCode).toBe(200);
  });

  it.each([
    ['concept', ID.contract, 'Contract', 'profiles', ['id-missing']],
    ['view', ID.view2, 'DiagramModelReference', 'referencedModel', 'id-missing'],
    ['view', ID.view2, 'DiagramModelArchimateConnection', 'target', 'id-missing'],
  ] as const)(
    'checks %s restore references in %s (%s.%s)',
    async (kind, id, className, feature, value) => {
      const { app, healthyData } = await setUp();
      const deleted = await remove(app, [kind, id]);
      const inverse = deleted.json<OperationResult>().inverse as RestoreOperation;
      let changed = false;
      const objects = inverse.objects.map((item) => ({
        ...item,
        object: mapModel(item.object as unknown as ModelObject, (object) => {
          if (object.eClass !== className) {
            return object;
          }
          changed = true;
          return { ...object, [feature]: value };
        }) as unknown as Record<string, unknown>,
      }));
      expect(changed).toBe(true);
      const before = contentOf(healthyData);
      const response = await operate(app, { ...inverse, objects });
      expect(response.statusCode).toBe(409);
      expect(response.json<OperationErrorResponse>().code).toBe('ConflictingChange');
      expect(contentOf(healthyData)).toEqual(before);
    },
  );

  it('keeps the model exportable after a delete', async () => {
    const { app } = await setUp();
    await remove(app, ['view', ID.view2], ['concept', ID.businessRole]);
    const exported = await app.inject({ url: '/api/models/m1/export' });
    expect(exported.statusCode).toBe(200);
    const after = loadArchimateFile(new Uint8Array(exported.rawPayload)).model;
    expect(JSON.stringify(after)).not.toContain(ID.businessRole);
  });
});

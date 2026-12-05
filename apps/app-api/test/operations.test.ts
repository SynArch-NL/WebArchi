// The operations route through Fastify (ADR-0014): renaming and documenting concepts, folders,
// views, and the model; versions per object, 409 for an outdated one, the inverse that undoes an
// operation, the dry run, the last change of the model, and the export after an edit.

import { readFileSync } from 'node:fs';

import { loadArchimateFile } from '@webarchi/archimate-io';
import {
  RDF_FEATURES,
  RDF_TERMS,
  relationshipsMatrix,
  VIEWPOINTS,
  visitModel,
  type ModelObject,
} from '@webarchi/core';
import type { ClientCertificate } from '@webarchi/healthydata-client';
import { modelIri, modelToTriples } from '@webarchi/model-rdf';
import { Value } from 'typebox/value';
import { describe, expect, it, vi } from 'vitest';

import type { AppInstance } from '../src/app-instance.ts';
import { buildApp } from '../src/app.ts';
import { STORAGE_FAILURE_MESSAGES } from '../src/errors.ts';
import { createHealthyDataClient } from '../src/healthydata/client.ts';
import { createMetamodelService } from '../src/metamodel/service.ts';
import { createModelCatalog } from '../src/models/catalog.ts';
import { createModelStore } from '../src/models/model-store.ts';
import {
  OperationResult,
  type Operation,
  type OperationErrorResponse,
  type Target,
} from '../src/models/operations-contract.ts';
import { createModelEditor } from '../src/models/operations.ts';
import type { ConceptDetails, ModelDetails } from '../src/models/read-contract.ts';
import { createModelReader } from '../src/models/reader.ts';
import {
  memoryCertificate,
  memoryHealthyData,
  type MemoryHealthyData,
  type MemoryHealthyDataOptions,
} from '@webarchi/healthydata-client/testing';
import { UNUSED_IMPORTER, UNUSED_TEMPLATES } from './unused-editor.ts';

const BASE_IRI = 'https://synarch.nl/id/';
const MODEL = modelIri(BASE_IRI, 'm1');
const ARCHI_ID = (RDF_FEATURES['Identifier.id'] as { readonly predicate: string }).predicate;
const NOW = new Date('2026-10-11T12:00:00.000Z');
const ARCHISURANCE = new URL(
  '../../../archi-master/tests/com.archimatetool.testsupport/testdata/models/Archisurance.archimate',
  import.meta.url,
);

const archisurance = loadArchimateFile(new Uint8Array(readFileSync(ARCHISURANCE))).model;

/** The objects of Archisurance by their class. */
function objectsOf(className: string): ModelObject[] {
  const found: ModelObject[] = [];
  visitModel(archisurance, (object) => {
    if (object.eClass === className) {
      found.push(object);
    }
  });
  return found;
}

const idOf = (object: ModelObject | undefined) => (object as { id?: string } | undefined)?.id ?? '';
const nameOf = (object: ModelObject | undefined) =>
  (object as { name?: string } | undefined)?.name ?? '';

const [actor, role] = objectsOf('BusinessActor');
const [view] = objectsOf('ArchimateDiagramModel');
const folders = objectsOf('Folder');
const topFolder = folders.find((folder) => (folder as { type?: string }).type === 'business');
const userFolder = folders.find(
  (folder) => ((folder as { type?: string }).type ?? 'user') === 'user',
);

interface Setup {
  readonly app: AppInstance;
  readonly healthyData: MemoryHealthyData;
}

async function setUp(
  options: {
    /** The app-api's client certificate (ADR-0015); none by default. */
    readonly clientCertificate?: ClientCertificate;
  } & MemoryHealthyDataOptions = {},
): Promise<Setup> {
  const { clientCertificate, ...memoryOptions } = options;
  const healthyData = memoryHealthyData(
    modelToTriples(archisurance, { baseIri: BASE_IRI, modelId: 'm1' }),
    memoryOptions,
  );
  const client = createHealthyDataClient({
    baseUrl: new URL('http://healthydata.test'),
    timeoutMs: 1000,
    fetch: healthyData.fetch,
    ...(clientCertificate === undefined ? {} : { clientCertificate }),
  });
  const store = createModelStore(client, {
    writeTimeoutMs: 1000,
    maxBodyBytes: 64 * 1024 * 1024,
    tripleBudget: 200_000,
  });
  const app = await buildApp({
    config: { logLevel: 'silent', revision: 'test', importMaxBytes: 1024 * 1024 },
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
      now: () => NOW,
      rules: () => Promise.resolve(relationshipsMatrix),
      viewpoints: () => Promise.resolve(VIEWPOINTS.map((viewpoint) => viewpoint.id)),
    }),
    templates: UNUSED_TEMPLATES,
  });
  return { app, healthyData };
}

async function operate(app: AppInstance, operation: Operation, dryRun?: boolean) {
  return app.inject({
    method: 'POST',
    url: '/api/models/m1/operations',
    payload: { operation, ...(dryRun === undefined ? {} : { dryRun }) },
  });
}

async function concept(app: AppInstance, id: string): Promise<ConceptDetails> {
  return (await app.inject({ url: `/api/models/m1/concepts/${id}` })).json<ConceptDetails>();
}

async function versionOf(app: AppInstance, target: Target): Promise<string> {
  const url =
    target.kind === 'model'
      ? '/api/models/m1'
      : target.kind === 'concept'
        ? `/api/models/m1/concepts/${target.id}`
        : target.kind === 'folder'
          ? `/api/models/m1/tree/${target.id}`
          : `/api/models/m1/views/${target.id}`;
  const response = await app.inject({ url });
  expect(response.statusCode, url).toBe(200);
  return response.json<{ version: string }>().version;
}

// Every test builds an app over Archisurance, which takes a few seconds under the load of the full
// check.
describe('the operations route', { timeout: 20_000 }, () => {
  const actorTarget: Target = { kind: 'concept', id: idOf(actor) };

  it('renames a concept: a new version, the inverse, and the last change of the model', async () => {
    const { app } = await setUp();
    const before = await versionOf(app, actorTarget);

    const response = await operate(app, {
      type: 'rename',
      target: actorTarget,
      name: 'Insurant',
      expected: before,
    });

    expect(response.statusCode).toBe(200);
    const result = response.json<OperationResult>();
    const after = await versionOf(app, actorTarget);
    expect(after).not.toBe(before);
    expect(result).toEqual({
      dryRun: false,
      changed: true,
      valid: true,
      violations: [],
      versions: [{ target: actorTarget, version: after }],
      inverse: { type: 'rename', target: actorTarget, name: nameOf(actor), expected: after },
      lastChange: { by: `${BASE_IRI}actor/system`, at: NOW.toISOString(), operation: 'rename' },
    });
    expect((await concept(app, idOf(actor))).name).toBe('Insurant');
    const details = (await app.inject({ url: '/api/models/m1' })).json<ModelDetails>();
    expect(details.lastChange).toEqual(result.lastChange);
  });

  it('answers an applied operation as JSON that conforms to the contract, compound and inverse included (#76)', async () => {
    // The route writes the result with JSON.stringify, past the schema's serializer, whose union
    // of operations cost about half a second at its first use.
    const { app } = await setUp();
    const roleTarget: Target = { kind: 'concept', id: idOf(role) };
    const written = vi.spyOn(JSON, 'stringify');
    const response = await operate(app, {
      type: 'compound',
      operations: [
        {
          type: 'rename',
          target: actorTarget,
          name: 'Insurant',
          expected: await versionOf(app, actorTarget),
        },
        {
          type: 'rename',
          target: roleTarget,
          name: 'Insured',
          expected: await versionOf(app, roleTarget),
        },
      ],
    });
    expect(response.statusCode).toBe(200);
    // The serializer of the schema would have written it without JSON.stringify.
    const answers = written.mock.calls.filter(
      ([value]) => typeof value === 'object' && value !== null && 'inverse' in value,
    );
    written.mockRestore();
    expect(answers).toHaveLength(1);
    expect(response.headers['content-type']).toBe('application/json; charset=utf-8');
    const result: unknown = response.json();
    expect(Value.Check(OperationResult, result)).toBe(true);
    expect(result).toMatchObject({ changed: true, inverse: { type: 'compound' } });
  });

  it("replaces the model's Archi ID, not its class, at the first edit of a model", async () => {
    // Every resource refers to the model with sh:class mdl:Model, so a new class triple of the
    // model makes HealthyData validate the whole model again (iteration 10, workset 6).
    const { app, healthyData } = await setUp();
    const own = (predicate: string) =>
      healthyData
        .stored()
        .filter(({ triple }) => triple.subject === MODEL && triple.predicate === predicate);
    const [classBefore] = own(RDF_TERMS.type);
    const [idBefore] = own(ARCHI_ID);
    expect(own(RDF_TERMS.lastOperation)).toHaveLength(0);
    const response = await operate(app, {
      type: 'rename',
      target: actorTarget,
      name: 'First edit',
      expected: await versionOf(app, actorTarget),
    });
    expect(response.statusCode).toBe(200);
    expect(own(RDF_TERMS.type)).toEqual([classBefore]);
    const ids = own(ARCHI_ID);
    expect(ids).toHaveLength(1);
    expect(ids[0]?.triple).toEqual(idBefore?.triple);
    expect(ids[0]?.id).not.toBe(idBefore?.id);
    // The next edit replaces the last change, and leaves both alone.
    await operate(app, {
      type: 'rename',
      target: actorTarget,
      name: 'Second edit',
      expected: await versionOf(app, actorTarget),
    });
    expect(own(RDF_TERMS.type)).toEqual([classBefore]);
    expect(own(ARCHI_ID)).toEqual(ids);
  });

  it('undoes an operation with its inverse, which gives the earlier version back', async () => {
    const { app } = await setUp();
    const before = await versionOf(app, actorTarget);
    const renamed = await operate(app, {
      type: 'rename',
      target: actorTarget,
      name: 'Insurant',
      expected: before,
    });

    const undone = await operate(app, renamed.json<OperationResult>().inverse);

    expect(undone.statusCode).toBe(200);
    expect((await concept(app, idOf(actor))).name).toBe(nameOf(actor));
    expect(await versionOf(app, actorTarget)).toBe(before);
  });

  it('answers 409 ConflictingChange to the second of two edits of one concept', async () => {
    const { app, healthyData } = await setUp();
    const read = await versionOf(app, actorTarget);
    expect(
      (await operate(app, { type: 'rename', target: actorTarget, name: 'First', expected: read }))
        .statusCode,
    ).toBe(200);
    const stored = healthyData.stored().length;

    const second = await operate(app, {
      type: 'setDocumentation',
      target: actorTarget,
      documentation: 'Second',
      expected: read,
    });

    expect(second.statusCode).toBe(409);
    const body = second.json<OperationErrorResponse>();
    expect(body.code).toBe('ConflictingChange');
    expect(body.conflicts).toEqual([
      { target: actorTarget, expected: read, version: await versionOf(app, actorTarget) },
    ]);
    expect((await concept(app, idOf(actor))).documentation).toBe(
      (actor as { documentation?: string }).documentation ?? '',
    );
    expect(healthyData.stored()).toHaveLength(stored);
  });

  it('lets two clients edit different concepts of one model', async () => {
    const { app } = await setUp();
    const roleTarget: Target = { kind: 'concept', id: idOf(role) };
    const [actorVersion, roleVersion] = await Promise.all([
      versionOf(app, actorTarget),
      versionOf(app, roleTarget),
    ]);
    const renamed = await operate(app, {
      type: 'rename',
      target: actorTarget,
      name: 'A',
      expected: actorVersion,
    });
    const other = await operate(app, {
      type: 'rename',
      target: roleTarget,
      name: 'B',
      expected: roleVersion,
    });
    expect([renamed.statusCode, other.statusCode]).toEqual([200, 200]);
  });

  it('validates in a dry run without writing', async () => {
    const { app, healthyData } = await setUp();
    const stored = healthyData.stored();
    const response = await operate(
      app,
      {
        type: 'rename',
        target: actorTarget,
        name: 'Dry',
        expected: await versionOf(app, actorTarget),
      },
      true,
    );
    expect(response.statusCode).toBe(200);
    expect(response.json<OperationResult>()).toMatchObject({
      dryRun: true,
      changed: true,
      valid: true,
      violations: [],
    });
    expect(response.json<OperationResult>()).not.toHaveProperty('lastChange');
    expect(healthyData.stored()).toEqual(stored);
  });

  it('writes nothing for a value that does not change', async () => {
    const { app, healthyData } = await setUp();
    const stored = healthyData.stored();
    const version = await versionOf(app, actorTarget);
    const response = await operate(app, {
      type: 'rename',
      target: actorTarget,
      name: nameOf(actor),
      expected: version,
    });
    expect(response.json<OperationResult>()).toMatchObject({
      changed: false,
      versions: [{ target: actorTarget, version }],
    });
    expect(healthyData.stored()).toEqual(stored);
  });

  it('renames a user folder, but not a top-level folder', async () => {
    const { app } = await setUp();
    const top: Target = { kind: 'folder', id: idOf(topFolder) };
    const refused = await operate(app, {
      type: 'rename',
      target: top,
      name: 'Other',
      expected: await versionOf(app, top),
    });
    expect(refused.statusCode).toBe(400);
    expect(refused.json<OperationErrorResponse>().code).toBe('FixedFolder');

    const user: Target = { kind: 'folder', id: idOf(userFolder) };
    const renamed = await operate(app, {
      type: 'rename',
      target: user,
      name: 'Renamed folder',
      expected: await versionOf(app, user),
    });
    expect(renamed.statusCode).toBe(200);
  });

  it('documents a view and a folder, and changes the name and purpose of the model', async () => {
    const { app } = await setUp();
    const viewTarget: Target = { kind: 'view', id: idOf(view) };
    const folderTarget: Target = { kind: 'folder', id: idOf(topFolder) };
    const model: Target = { kind: 'model' };
    for (const operation of [
      {
        type: 'setDocumentation',
        target: viewTarget,
        documentation: 'About the view',
        expected: await versionOf(app, viewTarget),
      },
      {
        type: 'setDocumentation',
        target: folderTarget,
        documentation: 'About the folder',
        expected: await versionOf(app, folderTarget),
      },
      { type: 'rename', target: model, name: 'Renamed', expected: await versionOf(app, model) },
    ] as const) {
      expect((await operate(app, operation)).statusCode, operation.type).toBe(200);
    }
    const purpose = await operate(app, {
      type: 'setPurpose',
      purpose: 'A purpose',
      expected: await versionOf(app, model),
    });
    expect(purpose.statusCode).toBe(200);
    const details = (await app.inject({ url: '/api/models/m1' })).json<ModelDetails>();
    expect(details).toMatchObject({ name: 'Renamed', purpose: 'A purpose' });
    expect(details.lastChange?.operation).toBe('setPurpose');
  });

  it('refuses text that an .archimate file cannot hold', async () => {
    const { app } = await setUp();
    const response = await operate(app, {
      type: 'rename',
      target: actorTarget,
      name: `bad${String.fromCharCode(1)}`,
      expected: await versionOf(app, actorTarget),
    });
    expect(response.statusCode).toBe(400);
    expect(response.json<OperationErrorResponse>().code).toBe('InvalidText');
  });

  it('answers 404 for a model or an object that is not stored', async () => {
    const { app } = await setUp();
    const rename = (target: Target) =>
      ({ type: 'rename', target, name: 'X', expected: 'any' }) as const;
    const missingModel = await app.inject({
      method: 'POST',
      url: '/api/models/other/operations',
      payload: { operation: rename(actorTarget) },
    });
    expect(missingModel.statusCode).toBe(404);
    expect(missingModel.json<OperationErrorResponse>().code).toBe('ModelNotFound');

    for (const target of [
      { kind: 'concept', id: 'missing' },
      // A view by the ID of a concept: the kind does not match.
      { kind: 'view', id: idOf(actor) },
    ] as const) {
      const response = await operate(app, rename(target));
      expect(response.statusCode, target.id).toBe(404);
      expect(response.json<OperationErrorResponse>().code).toBe('ObjectNotFound');
    }
  });

  it('refuses an operation that the contract does not know', async () => {
    const { app } = await setUp();
    const response = await app.inject({
      method: 'POST',
      url: '/api/models/m1/operations',
      payload: { operation: { type: 'explode', target: actorTarget } },
    });
    expect(response.statusCode).toBe(400);
  });

  it('answers 503 WritesDisabled without the scope when the client may only read (#308)', async () => {
    const { app, healthyData } = await setUp({
      clients: [{ id: 'reader', scopes: ['triples:read', 'validation:read'] }],
      clientCertificate: memoryCertificate('reader'),
    });
    const before = healthyData.stored().length;
    const response = await operate(app, {
      type: 'rename',
      target: actorTarget,
      name: 'X',
      expected: await versionOf(app, actorTarget),
    });
    expect(response.statusCode).toBe(503);
    // The scope that HealthyData names is in the log (failure-answers.test.ts), not in the answer.
    expect(response.json<OperationErrorResponse>()).toMatchObject({
      code: 'WritesDisabled',
      message: STORAGE_FAILURE_MESSAGES.WritesDisabled,
    });
    expect(response.body).not.toContain('triples:transaction');
    expect(healthyData.stored()).toHaveLength(before);
  });

  it('answers 503 StorageUnavailable on reads when HealthyData refuses the certificate', async () => {
    const { app } = await setUp({
      clients: [{ id: 'webarchi-app-api', scopes: ['triples:read'] }],
      clientCertificate: memoryCertificate('webarchi-intruder'),
    });
    const response = await app.inject({ url: `/api/models/m1/concepts/${idOf(actor)}` });
    expect(response.statusCode).toBe(503);
    expect(response.json<{ code: string }>().code).toBe('StorageUnavailable');
    // What HealthyData answered is in the log, not in the answer (#308).
    expect(response.body).not.toContain('HTTP 401');
    expect(response.body).not.toContain('certificate');
  });

  it('answers 400 ValidationFailed with the violations when the shapes refuse the result', async () => {
    const violation = { message: 'Less than 1 values', focusNode: MODEL };
    const { app } = await setUp({ validate: () => [violation] });
    const response = await operate(app, {
      type: 'rename',
      target: actorTarget,
      name: 'X',
      expected: await versionOf(app, actorTarget),
    });
    expect(response.statusCode).toBe(400);
    expect(response.json<OperationErrorResponse>()).toMatchObject({
      code: 'ValidationFailed',
      violations: [violation],
    });
  });

  it('builds the change again when another write touched the model in between', async () => {
    let collisions = 1;
    const setup: Setup = await setUp({
      afterDryRun: () => {
        if (collisions-- > 0) {
          // Another client changes the model resource, as every edit does with its last change.
          setup.healthyData.insert([
            {
              subject: MODEL,
              predicate: 'https://example.org/touched',
              object: { termType: 'iri', value: 'https://example.org/yes' },
            },
          ]);
        }
      },
    });
    const response = await operate(setup.app, {
      type: 'rename',
      target: actorTarget,
      name: 'After a collision',
      expected: await versionOf(setup.app, actorTarget),
    });
    expect(response.statusCode).toBe(200);
    expect((await concept(setup.app, idOf(actor))).name).toBe('After a collision');
  });

  it('keeps the model exportable after an edit', async () => {
    const { app } = await setUp();
    await operate(app, {
      type: 'rename',
      target: actorTarget,
      name: 'Exported name',
      expected: await versionOf(app, actorTarget),
    });
    const exported = await app.inject({ url: '/api/models/m1/export' });
    expect(exported.statusCode).toBe(200);
    const model = loadArchimateFile(new Uint8Array(exported.rawPayload)).model;
    const names: string[] = [];
    visitModel(model, (object) => {
      if (idOf(object) === idOf(actor)) {
        names.push(nameOf(object));
      }
    });
    expect(names).toEqual(['Exported name']);
  });
});

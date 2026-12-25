// Creating and deleting models: a new model as Archi creates one (EditorModelManager.createNewModel,
// ArchimateModel.setDefaults), and the delete of a model with everything it holds, in one
// transaction.

import { readFileSync } from 'node:fs';

import { loadArchimateFile } from '@webarchi/archimate-io';
import { modelIri } from '@webarchi/model-rdf';
import { describe, expect, it } from 'vitest';

import type { ModelImportResponse, ModelListResponse } from '../src/models/contract.ts';
import type { OperationErrorResponse } from '../src/models/operations-contract.ts';
import type { FolderResponse, TreeResponse } from '../src/models/read-contract.ts';
import { grantGone, lookUpOwner } from './fixed-owner.ts';
import { APP_API_CLIENT, BASE_IRI, operate, operationsApp } from './operations-app.ts';

const ARCHISURANCE = new URL(
  '../../../archi-master/tests/com.archimatetool.testsupport/testdata/models/Archisurance.archimate',
  import.meta.url,
);
const archisurance = loadArchimateFile(new Uint8Array(readFileSync(ARCHISURANCE))).model;

describe('creating a model', { timeout: 20_000 }, () => {
  it('creates a model with the nine top-level folders and "Default View", as Archi does', async () => {
    const { app } = await operationsApp([]);
    const response = await app.inject({ method: 'POST', url: '/api/models', payload: {} });
    expect(response.statusCode, response.body).toBe(201);
    const created = response.json<ModelImportResponse>();
    expect(response.headers.location).toBe(`/api/models/${created.id}`);
    expect(created).toMatchObject({ name: '(new model)', counts: { views: 1, images: 0 } });
    expect(created).not.toHaveProperty('source');

    const tree = (await app.inject({ url: `/api/models/${created.id}/tree` })).json<TreeResponse>();
    // ArchimateModel.addDefaultFolders, in its order, with the labels of FolderType.
    expect(tree.items.map((item) => [item.folderType, item.name])).toEqual([
      ['strategy', 'Strategy'],
      ['business', 'Business'],
      ['application', 'Application'],
      ['technology', 'Technology & Physical'],
      ['motivation', 'Motivation'],
      ['implementation_migration', 'Implementation & Migration'],
      ['other', 'Other'],
      ['relations', 'Relations'],
      ['diagrams', 'Views'],
    ]);
    const views = tree.items.find((item) => item.folderType === 'diagrams');
    const content = (
      await app.inject({ url: `/api/models/${created.id}/tree/${views?.id ?? ''}` })
    ).json<FolderResponse>();
    expect(content.items.map((item) => [item.type, item.name])).toEqual([
      ['ArchimateDiagramModel', 'Default View'],
    ]);

    const list = (await app.inject({ url: '/api/models' })).json<ModelListResponse>();
    expect(list.items.map((item) => item.id)).toContain(created.id);
  });

  it('creates a model with a given name, and refuses a name that a file cannot hold', async () => {
    const { app } = await operationsApp([]);
    const named = await app.inject({
      method: 'POST',
      url: '/api/models',
      payload: { name: 'Landscape' },
    });
    expect(named.json<ModelImportResponse>().name).toBe('Landscape');
    const refused = await app.inject({
      method: 'POST',
      url: '/api/models',
      payload: { name: 'Bell \u0007' },
    });
    expect(refused.statusCode).toBe(400);
    expect(refused.json<{ code: string }>().code).toBe('InvalidValue');
  });

  it('takes operations, and exports as a model that Archi opens', async () => {
    const { app } = await operationsApp([]);
    const { id } = (
      await app.inject({ method: 'POST', url: '/api/models', payload: {} })
    ).json<ModelImportResponse>();
    const tree = (await app.inject({ url: `/api/models/${id}/tree` })).json<TreeResponse>();
    const business = tree.items.find((item) => item.folderType === 'business')?.id ?? '';
    const created = await operate(
      app,
      { type: 'createElement', folder: business, elementType: 'BusinessActor' },
      { modelId: id },
    );
    expect(created.statusCode).toBe(200);

    const exported = await app.inject({ url: `/api/models/${id}/export` });
    expect(exported.statusCode).toBe(200);
    const file = loadArchimateFile(new Uint8Array(exported.rawPayload));
    expect(file.modelCheck).toEqual([]);
    expect(file.model.name).toBe('(new model)');
    expect(file.model.folders).toHaveLength(9);
  });
});

describe('deleting a model', { timeout: 20_000 }, () => {
  it('deletes a model with everything it holds, and leaves the other models', async () => {
    const { app, healthyData } = await operationsApp([
      ['m1', archisurance],
      ['m2', archisurance],
    ]);
    // An edit first, so that the model has a last change too.
    const tree = (await app.inject({ url: '/api/models/m1/tree' })).json<TreeResponse>();
    const business = tree.items.find((item) => item.folderType === 'business')?.id ?? '';
    await operate(app, { type: 'createElement', folder: business, elementType: 'BusinessActor' });
    const m2 = modelIri(BASE_IRI, 'm2');
    const ofM2 = () =>
      healthyData
        .stored()
        .filter(({ triple }) => triple.subject === m2 || triple.subject.startsWith(`${m2}/`))
        .length;
    const before = ofM2();

    const response = await app.inject({ method: 'DELETE', url: '/api/models/m1' });
    expect(response.statusCode, response.body).toBe(204);

    const m1 = modelIri(BASE_IRI, 'm1');
    const left = healthyData
      .stored()
      .filter(
        ({ triple }) =>
          triple.subject === m1 ||
          triple.subject.startsWith(`${m1}/`) ||
          triple.object.value === m1 ||
          triple.object.value.startsWith(`${m1}/`),
      );
    expect(left).toEqual([]);
    expect(ofM2()).toBe(before);
    // The owner's grant went with the model; with one that was given meanwhile, it is not found.
    grantGone(healthyData, BASE_IRI, 'm1');
    expect((await app.inject({ url: '/api/models/m1' })).statusCode).toBe(404);
    const list = (await app.inject({ url: '/api/models' })).json<ModelListResponse>();
    expect(list.items.map((item) => item.id)).toEqual(['m2']);
  });

  it('answers 404 for a model that is not stored', async () => {
    const { app, healthyData } = await operationsApp([['m1', archisurance]], {
      grantedButGone: ['missing', 'm3'],
    });
    for (const url of ['/api/models/missing', '/api/models/m3']) {
      const response = await app.inject({ method: 'DELETE', url });
      expect(response.statusCode, url).toBe(404);
      expect(response.json<OperationErrorResponse>().code).toBe('ModelNotFound');
    }
    expect((await app.inject({ method: 'DELETE', url: '/api/models/m1' })).statusCode).toBe(204);
    grantGone(healthyData, BASE_IRI, 'm1');
    expect((await app.inject({ method: 'DELETE', url: '/api/models/m1' })).statusCode).toBe(404);
  });

  it('answers 503 when Trilibre refuses the client certificate at the read before the delete', async () => {
    const clients = [APP_API_CLIENT];
    const { app, healthyData, handled } = await operationsApp([['m1', archisurance]], { clients });
    // The owner is looked up while Trilibre still knows the client, so that its refusal meets the
    // delete and not the read of the user or the role before it.
    await lookUpOwner(app);
    clients.length = 0;
    const [callsBefore, handledBefore] = [healthyData.audit().length, handled.length];
    const response = await app.inject({ method: 'DELETE', url: '/api/models/m1' });
    expect(handled.slice(handledBefore)).toEqual(['DELETE /api/models/:modelId']);
    expect(response.statusCode).toBe(503);
    expect(response.json<OperationErrorResponse>().code).toBe('StorageUnavailable');
    // HealthyData's 401 on the read is what the app-api reports, not something before the call.
    const audit = healthyData.audit().slice(callsBefore);
    expect(audit.length).toBeGreaterThan(0);
    expect(audit[0]?.route).toMatch(/^(GET \/triples|POST \/triples\/subjects\/search)/);
    expect(audit.every((line) => line.status === 401)).toBe(true);
  });

  it('deletes with the client certificate alone', async () => {
    const { app } = await operationsApp([['m1', archisurance]]);
    expect((await app.inject({ method: 'DELETE', url: '/api/models/m1' })).statusCode).toBe(204);
  });
});

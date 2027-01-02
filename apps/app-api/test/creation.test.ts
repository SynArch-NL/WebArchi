// Creating elements, folders, and views (ADR-0014), as Archi's model tree creates them
// (NewElementCommand, NewFolderCommand, NewDiagramCommand, TreeModelViewActionFactory): Archi's
// default names, the end of the folder, the top-level folder of the layer, the client's Archi ID
// for a stable redo, and a delete as the inverse.

import { readFileSync } from 'node:fs';

import { loadArchimateFile } from '@webarchi/archimate-io';
import { RDF_TERMS, visitModel, type ModelObject } from '@webarchi/core';
import { modelIri, resourceIri } from '@webarchi/model-rdf';
import { describe, expect, it } from 'vitest';

import type {
  Operation,
  OperationErrorResponse,
  OperationResult,
} from '../src/models/operations-contract.ts';
import type { ConceptDetails, FolderResponse, ViewContent } from '../src/models/read-contract.ts';
import { BASE_IRI, exists, operate, operationsApp, versionOf } from './operations-app.ts';

const ARCHISURANCE = new URL(
  '../../../archi-master/tests/com.archimatetool.testsupport/testdata/models/Archisurance.archimate',
  import.meta.url,
);
const archisurance = loadArchimateFile(new Uint8Array(readFileSync(ARCHISURANCE))).model;
const M1 = modelIri(BASE_IRI, 'm1');

/** The folders of Archisurance with the type of their top-level folder. */
const folders: { readonly id: string; readonly type?: string; readonly top: string }[] = [];
visitModel(archisurance, (object, parent) => {
  if (object.eClass !== 'Folder') {
    return;
  }
  const { id, type } = object as unknown as { id: string; type?: string };
  const parentId = (parent as { id?: string } | undefined)?.id;
  const top =
    type !== undefined && type !== 'user'
      ? type
      : (folders.find((folder) => folder.id === parentId)?.top ?? '');
  folders.push({ id, ...(type === undefined ? {} : { type }), top });
});
const topFolder = (type: string) => folders.find((folder) => folder.type === type)?.id ?? '';
const userFolderIn = (top: string) =>
  folders.find((folder) => folder.top === top && (folder.type ?? 'user') === 'user')?.id ?? '';
const idOf = (object: ModelObject) => (object as { id?: string }).id ?? '';

const setUp = () => operationsApp([['m1', archisurance]]);

async function create(
  app: Awaited<ReturnType<typeof setUp>>['app'],
  operation: Operation,
): Promise<OperationResult> {
  const response = await operate(app, operation);
  expect(response.statusCode, JSON.stringify(response.json())).toBe(200);
  return response.json<OperationResult>();
}

describe('creating', () => {
  it("creates an element with Archi's default name at the end of its folder", async () => {
    const { app, healthyData } = await setUp();
    const business = topFolder('business');
    const result = await create(app, {
      type: 'createElement',
      folder: business,
      elementType: 'BusinessActor',
    });

    const [created] = result.versions;
    expect(created?.target.kind).toBe('concept');
    const id = created?.target.kind === 'concept' ? created.target.id : '';
    expect(id).toMatch(/^id-[0-9a-f]{32}$/);
    const details = (
      await app.inject({ url: `/api/models/m1/concepts/${id}` })
    ).json<ConceptDetails>();
    expect(details).toMatchObject({ name: 'Business Actor', folderId: business });
    expect(details.version).toBe(created?.version);
    // Archi appends to the folder's elements (NewElementCommand).
    const positionOf = (subject: string) =>
      Number(
        healthyData
          .stored()
          .find(
            ({ triple }) => triple.subject === subject && triple.predicate === RDF_TERMS.position,
          )?.triple.object.value,
      );
    const elementsBefore = (
      archisurance.folders.find((folder) => folder.id === business) as unknown as {
        elements: ModelObject[];
      }
    ).elements;
    expect(positionOf(resourceIri(M1, 'concept', id))).toBe(elementsBefore.length);
    expect(result.inverse).toEqual({
      type: 'delete',
      targets: [{ target: { kind: 'concept', id }, expected: created?.version }],
    });
    expect(result.lastChange?.operation).toBe('createElement');
  });

  it("undoes a create with its inverse, and a redo with the client's ID creates it again", async () => {
    const { app } = await setUp();
    const operation = {
      type: 'createElement',
      folder: topFolder('business'),
      elementType: 'BusinessRole',
      id: 'id-from-the-client',
      name: 'Customer',
    } as const;
    const created = await create(app, operation);
    await create(app, created.inverse);
    expect(await exists(app, { kind: 'concept', id: 'id-from-the-client' })).toBe(false);

    await create(app, operation);

    expect(
      (
        await app.inject({ url: '/api/models/m1/concepts/id-from-the-client' })
      ).json<ConceptDetails>().name,
    ).toBe('Customer');
  });

  it('answers 409 ObjectExists for an ID that the model has', async () => {
    const { app } = await setUp();
    const actors: string[] = [];
    visitModel(archisurance, (object) => {
      if (object.eClass === 'BusinessActor') {
        actors.push(idOf(object));
      }
    });
    const response = await operate(app, {
      type: 'createElement',
      folder: topFolder('business'),
      elementType: 'BusinessActor',
      id: actors[0] ?? '',
    });
    expect(response.statusCode).toBe(409);
    expect(response.json<OperationErrorResponse>().code).toBe('ObjectExists');
  });

  it('creates an element in a user folder within the top-level folder of its layer', async () => {
    const { app } = await setUp();
    const folder = userFolderIn('business');
    expect(folder).not.toBe('');
    const result = await create(app, {
      type: 'createElement',
      folder,
      elementType: 'BusinessProcess',
    });
    const id = result.versions[0]?.target.kind === 'concept' ? result.versions[0].target.id : '';
    expect(
      (await app.inject({ url: `/api/models/m1/concepts/${id}` })).json<ConceptDetails>().folderId,
    ).toBe(folder);
  });

  it('creates junctions and groupings in the Other folder, not elements of another layer', async () => {
    const { app } = await setUp();
    for (const elementType of ['Junction', 'Grouping', 'Location']) {
      await create(app, { type: 'createElement', folder: topFolder('other'), elementType });
    }
    const wrong = await operate(app, {
      type: 'createElement',
      folder: topFolder('business'),
      elementType: 'ApplicationComponent',
    });
    expect(wrong.statusCode).toBe(400);
    expect(wrong.json<OperationErrorResponse>().code).toBe('WrongFolder');
  });

  it('refuses a relationship or an unknown class as an element', async () => {
    const { app } = await setUp();
    for (const elementType of ['AssignmentRelationship', 'NoSuchType', 'Folder']) {
      const response = await operate(app, {
        type: 'createElement',
        folder: topFolder('relations'),
        elementType,
      });
      expect(response.statusCode, elementType).toBe(400);
      expect(response.json<OperationErrorResponse>().code).toBe('UnknownType');
    }
  });

  it('creates a folder, named New Folder, in any folder', async () => {
    const { app } = await setUp();
    for (const type of ['relations', 'diagrams', 'business']) {
      const result = await create(app, { type: 'createFolder', parent: topFolder(type) });
      const id = result.versions[0]?.target.kind === 'folder' ? result.versions[0].target.id : '';
      const folder = (
        await app.inject({ url: `/api/models/m1/tree/${id}` })
      ).json<FolderResponse>();
      expect(folder.folder.name).toBe('New Folder');
      expect(folder.version).toBe(result.versions[0]?.version);
    }
  });

  it('creates an ArchiMate view and a sketch in the Views folder only', async () => {
    const { app } = await setUp();
    for (const [viewType, name] of [
      ['ArchimateDiagramModel', 'New ArchiMate View'],
      ['SketchModel', 'New Sketch'],
    ] as const) {
      const result = await create(app, {
        type: 'createView',
        folder: topFolder('diagrams'),
        viewType,
      });
      const id = result.versions[0]?.target.kind === 'view' ? result.versions[0].target.id : '';
      const view = (await app.inject({ url: `/api/models/m1/views/${id}` })).json<ViewContent>();
      expect(view.view).toMatchObject({ eClass: viewType, name });
      expect(await versionOf(app, { kind: 'view', id })).toBe(result.versions[0]?.version);
    }
    const wrong = await operate(app, {
      type: 'createView',
      folder: topFolder('business'),
      viewType: 'ArchimateDiagramModel',
    });
    expect(wrong.statusCode).toBe(400);
    expect(wrong.json<OperationErrorResponse>().code).toBe('WrongFolder');
  });

  it('creates an ArchiMate view with its viewpoint as one edit, which its inverse takes back (#307)', async () => {
    const { app } = await setUp();
    const view = {
      type: 'createView',
      folder: topFolder('diagrams'),
      viewType: 'ArchimateDiagramModel',
      id: 'id-new-view',
    } as const;
    const url = '/api/models/m1/views/id-new-view';
    const { versions, inverse } = await create(app, { ...view, viewpoint: 'layered' });
    expect((await app.inject({ url })).json<ViewContent>().view).toMatchObject({
      name: 'New ArchiMate View',
      viewpoint: 'layered',
    });
    expect(versions).toEqual([
      {
        target: { kind: 'view', id: 'id-new-view' },
        version: await versionOf(app, { kind: 'view', id: 'id-new-view' }),
      },
    ]);
    await create(app, inverse);
    expect((await app.inject({ url })).statusCode).toBe(404);
    // An empty one is none, as for the operation that sets it.
    await create(app, { ...view, viewpoint: '' });
    const { view: plain } = (await app.inject({ url })).json<ViewContent>();
    expect(plain.viewpoint ?? '').toBe('');
  });

  it('refuses a viewpoint that is not installed, and one for a sketch, and creates nothing', async () => {
    const { app } = await setUp();
    for (const { viewType, viewpoint, code } of [
      {
        viewType: 'ArchimateDiagramModel',
        viewpoint: 'no-such-viewpoint',
        code: 'UnknownViewpoint',
      },
      { viewType: 'SketchModel', viewpoint: 'layered', code: 'NotApplicable' },
    ] as const) {
      const response = await operate(app, {
        type: 'createView',
        folder: topFolder('diagrams'),
        viewType,
        viewpoint,
        id: 'id-refused',
      });
      expect(response.statusCode).toBe(400);
      expect(response.json<OperationErrorResponse>().code).toBe(code);
      expect((await app.inject({ url: '/api/models/m1/views/id-refused' })).statusCode).toBe(404);
    }
  });

  it('answers 404 for a folder that the model does not have', async () => {
    const { app } = await setUp();
    const response = await operate(app, {
      type: 'createElement',
      folder: 'no-such-folder',
      elementType: 'BusinessActor',
    });
    expect(response.statusCode).toBe(404);
    expect(response.json<OperationErrorResponse>().code).toBe('ObjectNotFound');
  });

  it('keeps the model exportable with what it created', async () => {
    const { app } = await setUp();
    await create(app, {
      type: 'createElement',
      folder: topFolder('strategy'),
      elementType: 'Capability',
      id: 'id-new-capability',
    });
    await create(app, {
      type: 'createView',
      folder: topFolder('diagrams'),
      viewType: 'SketchModel',
    });
    const exported = await app.inject({ url: '/api/models/m1/export' });
    expect(exported.statusCode).toBe(200);
    const model = loadArchimateFile(new Uint8Array(exported.rawPayload)).model;
    const ids: string[] = [];
    visitModel(model, (object) => {
      ids.push(idOf(object));
    });
    expect(ids).toContain('id-new-capability');
  });
});

// The viewpoint of a view (ADR-0014), as Archi's ViewpointSection sets it: an installed viewpoint
// or none, stored as absent, on an ArchiMate view only, undone by its inverse.

import { readFileSync } from 'node:fs';

import { loadArchimateFile } from '@webarchi/archimate-io';
import { RDF_FEATURES, visitModel, type ArchimateModel, type ModelObject } from '@webarchi/core';
import { resourceIri, modelIri } from '@webarchi/model-rdf';
import { describe, expect, it } from 'vitest';

import type { AppInstance } from '../src/app-instance.ts';
import type {
  Operation,
  OperationErrorResponse,
  OperationResult,
} from '../src/models/operations-contract.ts';
import type { ViewContent } from '../src/models/read-contract.ts';
import { BASE_IRI, operate, operationsApp, versionOf } from './operations-app.ts';

const ARCHISURANCE = new URL(
  '../../../archi-master/tests/com.archimatetool.testsupport/testdata/models/Archisurance.archimate',
  import.meta.url,
);
const archisurance = loadArchimateFile(new Uint8Array(readFileSync(ARCHISURANCE))).model;

/** Archisurance with a sketch beside its views. */
const model = {
  ...archisurance,
  folders: archisurance.folders.map((folder) =>
    folder.type === 'diagrams'
      ? {
          ...folder,
          elements: [
            ...folder.elements,
            { eClass: 'SketchModel', id: 'id-sketch', name: 'Sketch', children: [] },
          ],
        }
      : folder,
  ),
} as unknown as ArchimateModel;

function firstOf(className: string): string {
  let found = '';
  visitModel(archisurance, (object: ModelObject) => {
    if (found === '' && object.eClass === className) {
      found = (object as unknown as { id: string }).id;
    }
  });
  return found;
}

const view = { kind: 'view', id: firstOf('ArchimateDiagramModel') } as const;
const sketch = { kind: 'view', id: 'id-sketch' } as const;

const setViewpoint =
  (viewpoint: string, target: { kind: 'view'; id: string } = view) =>
  (expected: string): Operation => ({ type: 'setViewpoint', target, viewpoint, expected });

async function apply(app: AppInstance, operation: Operation): Promise<OperationResult> {
  const response = await operate(app, operation);
  expect(response.statusCode, response.body).toBe(200);
  return response.json<OperationResult>();
}

async function viewpointOf(app: AppInstance): Promise<unknown> {
  return (await app.inject({ url: `/api/models/m1/views/${view.id}` })).json<ViewContent>().view
    .viewpoint;
}

describe('the viewpoint of a view', { timeout: 20_000 }, () => {
  it('sets a viewpoint and none, each undone by its inverse', async () => {
    const { app, healthyData } = await operationsApp([['m1', model]]);
    const start = await viewpointOf(app);
    const before = await versionOf(app, view);
    const result = await apply(app, setViewpoint('layered')(before));
    expect(result.changed).toBe(true);
    expect(await viewpointOf(app)).toBe('layered');
    expect(result.versions).toEqual([{ target: view, version: await versionOf(app, view) }]);
    expect(result.inverse).toEqual({
      type: 'setViewpoint',
      target: view,
      viewpoint: typeof start === 'string' ? start : '',
      expected: await versionOf(app, view),
      restore: true,
    });
    expect(result.lastChange).toMatchObject({ operation: 'setViewpoint' });

    // None is stored as absent.
    await apply(app, setViewpoint('')(await versionOf(app, view)));
    const predicate = (RDF_FEATURES['ArchimateDiagramModel.viewpoint'] as { predicate: string })
      .predicate;
    const subject = resourceIri(modelIri(BASE_IRI, 'm1'), 'view', view.id);
    expect(
      healthyData
        .stored()
        .some(({ triple }) => triple.subject === subject && triple.predicate === predicate),
    ).toBe(false);

    await apply(app, setViewpoint('layered')(await versionOf(app, view)));
    await apply(app, result.inverse);
    expect(await versionOf(app, view)).toBe(before);
  });

  it('changes nothing for the viewpoint the view has', async () => {
    const { app } = await operationsApp([['m1', model]]);
    await apply(app, setViewpoint('organization')(await versionOf(app, view)));
    expect(
      (await apply(app, setViewpoint('organization')(await versionOf(app, view)))).changed,
    ).toBe(false);
  });

  it('refuses a viewpoint that is not installed, a sketch, a missing view, and a stale version', async () => {
    const { app } = await operationsApp([['m1', model]]);
    const cases: [Operation, number, string][] = [
      [setViewpoint('unknown')(await versionOf(app, view)), 400, 'UnknownViewpoint'],
      [setViewpoint('layered', sketch)(await versionOf(app, sketch)), 400, 'NotApplicable'],
      [setViewpoint('layered', { kind: 'view', id: 'nope' })('x'), 404, 'ObjectNotFound'],
      [setViewpoint('layered')('stale'), 409, 'ConflictingChange'],
    ];
    const before = await versionOf(app, view);
    for (const [operation, status, code] of cases) {
      const response = await operate(app, operation);
      expect(response.statusCode, code).toBe(status);
      expect(response.json<OperationErrorResponse>().code).toBe(code);
    }
    expect(await versionOf(app, view)).toBe(before);
  });

  it('exports the view with its viewpoint', async () => {
    const { app } = await operationsApp([['m1', model]]);
    await apply(app, setViewpoint('motivation')(await versionOf(app, view)));
    const exported = await app.inject({ url: '/api/models/m1/export' });
    expect(exported.statusCode).toBe(200);
    const saved = loadArchimateFile(new Uint8Array(exported.rawPayload)).model;
    let viewpoint: unknown;
    visitModel(saved, (object) => {
      if ((object as { id?: string }).id === view.id) {
        viewpoint = (object as { viewpoint?: unknown }).viewpoint;
      }
    });
    expect(viewpoint).toBe('motivation');
  });
});

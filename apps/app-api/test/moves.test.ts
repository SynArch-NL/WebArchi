// Moving concepts, views, and folders (ADR-0014), as Archi's model tree moves them on a drop
// (TreeModelViewerDragDropHandler, MoveObjectCommand, MoveFolderCommand; mirrors
// TreeModelViewerDragDropHandlerTests): to the end of a folder in the order of the selection, only
// within the same top-level folder, never a folder into itself or below itself, and an object that
// is in the folder already stays where it is.

import { readFileSync } from 'node:fs';

import { loadArchimateFile } from '@webarchi/archimate-io';
import { RDF_TERMS, visitModel, type ModelObject } from '@webarchi/core';
import { modelIri, resourceIri } from '@webarchi/model-rdf';
import { describe, expect, it } from 'vitest';

import type { AppInstance } from '../src/app-instance.ts';
import type {
  ObjectTarget,
  Operation,
  OperationErrorResponse,
  OperationResult,
} from '../src/models/operations-contract.ts';
import type { ConceptDetails, FolderResponse } from '../src/models/read-contract.ts';
import { BASE_IRI, operate, operationsApp, routeOf, versionOf } from './operations-app.ts';

const ARCHISURANCE = new URL(
  '../../../archi-master/tests/com.archimatetool.testsupport/testdata/models/Archisurance.archimate',
  import.meta.url,
);
const archisurance = loadArchimateFile(new Uint8Array(readFileSync(ARCHISURANCE))).model;
const M1 = modelIri(BASE_IRI, 'm1');

const topFolder = (type: string) =>
  (archisurance.folders.find((folder) => folder.type === type) as { id: string } | undefined)?.id ??
  '';

function firstOf(className: string): string {
  let found = '';
  visitModel(archisurance, (object: ModelObject) => {
    if (found === '' && object.eClass === className) {
      found = (object as unknown as { id: string }).id;
    }
  });
  return found;
}

async function apply(app: AppInstance, operation: Operation): Promise<OperationResult> {
  const response = await operate(app, operation);
  expect(response.statusCode, JSON.stringify(response.json())).toBe(200);
  return response.json<OperationResult>();
}

/** Creates an object and answers its target. */
async function create(app: AppInstance, operation: Operation): Promise<ObjectTarget> {
  const [created] = (await apply(app, operation)).versions;
  if (
    created === undefined ||
    created.target.kind === 'model' ||
    created.target.kind === 'profile'
  ) {
    throw new Error('The create answered no object');
  }
  return created.target;
}

const folderIn = (app: AppInstance, parent: string, name: string) =>
  create(app, { type: 'createFolder', parent, name }).then((target) => target.id);

const actorIn = (app: AppInstance, folder: string, name: string) =>
  create(app, { type: 'createElement', folder, elementType: 'BusinessActor', name });

/** A move of the targets to a folder, with the versions read just before. */
async function moveOf(
  app: AppInstance,
  targets: readonly ObjectTarget[],
  folder: string,
): Promise<Operation> {
  return {
    type: 'move',
    moves: await Promise.all(
      targets.map(async (target) => ({ target, expected: await versionOf(app, target), folder })),
    ),
  };
}

async function itemsOf(app: AppInstance, folder: string): Promise<string[]> {
  const response = await app.inject({ url: routeOf({ kind: 'folder', id: folder }) });
  return response.json<FolderResponse>().items.map((item) => item.id);
}

describe('moving', { timeout: 20_000 }, () => {
  it('moves elements to the end of another folder in the order of the selection', async () => {
    const { app, healthyData } = await operationsApp([['m1', archisurance]]);
    const business = topFolder('business');
    const source = await folderIn(app, business, 'Source');
    const target = await folderIn(app, business, 'Target');
    await actorIn(app, target, 'Already there');
    const first = await actorIn(app, source, 'First');
    const second = await actorIn(app, source, 'Second');

    const result = await apply(app, await moveOf(app, [second, first], target));

    expect(result.changed).toBe(true);
    expect(await itemsOf(app, source)).toEqual([]);
    expect(await itemsOf(app, target)).toHaveLength(3);
    const positionOf = (id: string) =>
      healthyData
        .stored()
        .find(
          ({ triple }) =>
            triple.subject === resourceIri(M1, 'concept', id) &&
            triple.predicate === RDF_TERMS.position,
        )?.triple.object.value;
    // Archi appends in the order of the selection (MoveObjectCommand).
    expect([positionOf(second.id), positionOf(first.id)]).toEqual(['1', '2']);
    const details = (
      await app.inject({ url: `/api/models/m1/concepts/${first.id}` })
    ).json<ConceptDetails>();
    expect(details.folderId).toBe(target);
    expect(result.versions).toContainEqual({ target: first, version: details.version });
    expect(result.lastChange?.operation).toBe('move');
  });

  it('undoes a move with its inverse, back to the earlier places and versions', async () => {
    const { app } = await operationsApp([['m1', archisurance]]);
    const business = topFolder('business');
    const source = await folderIn(app, business, 'Source');
    const target = await folderIn(app, business, 'Target');
    const objects = [
      await actorIn(app, source, 'One'),
      await actorIn(app, source, 'Two'),
      await actorIn(app, source, 'Three'),
    ];
    const folder = { kind: 'folder', id: await folderIn(app, source, 'Inner') } as const;
    const moved = [objects[1], folder, objects[0]].filter((item) => item !== undefined);
    const before = await Promise.all(moved.map((item) => versionOf(app, item)));

    const result = await apply(app, await moveOf(app, moved, target));
    const undone = await apply(app, result.inverse);

    expect(undone.changed).toBe(true);
    expect(await Promise.all(moved.map((item) => versionOf(app, item)))).toEqual(before);
    expect((await itemsOf(app, source)).sort()).toEqual(
      [...objects.map((item) => item.id), folder.id].sort(),
    );
    expect(await itemsOf(app, target)).toEqual([]);
  });

  it('leaves objects in their folder when they are dropped onto it', async () => {
    const { app } = await operationsApp([['m1', archisurance]]);
    const business = topFolder('business');
    const parent = await folderIn(app, business, 'Parent');
    const child = { kind: 'folder', id: await folderIn(app, parent, 'Child') } as const;
    const element = await actorIn(app, parent, 'Element');
    const before = await Promise.all([versionOf(app, child), versionOf(app, element)]);

    const result = await apply(app, await moveOf(app, [child, element], parent));

    expect(result.changed).toBe(false);
    expect(result.versions.map(({ version }) => version)).toEqual(before);
    expect(await itemsOf(app, parent)).toEqual([child.id, element.id]);
  });

  it('undoes and redoes moves that reverse the nesting of two folders', async () => {
    const { app } = await operationsApp([['m1', archisurance]]);
    const business = topFolder('business');
    const parent = { kind: 'folder', id: await folderIn(app, business, 'Parent') } as const;
    const child = { kind: 'folder', id: await folderIn(app, parent.id, 'Child') } as const;
    const before = await Promise.all([versionOf(app, parent), versionOf(app, child)]);
    const moved = await apply(app, {
      type: 'move',
      moves: [
        { target: child, expected: before[1], folder: business },
        { target: parent, expected: before[0], folder: child.id },
      ],
    });

    const undone = await apply(app, moved.inverse);
    expect(await Promise.all([versionOf(app, parent), versionOf(app, child)])).toEqual(before);
    expect(await itemsOf(app, parent.id)).toEqual([child.id]);
    const redone = await apply(app, undone.inverse);
    expect(redone.versions).toEqual(moved.versions);
    expect(await itemsOf(app, child.id)).toEqual([parent.id]);
    const exported = await app.inject({ url: '/api/models/m1/export' });
    expect(exported.statusCode).toBe(200);
    expect(loadArchimateFile(new Uint8Array(exported.rawPayload)).modelCheck).toEqual([]);
  });

  it('moves a folder with its contents', async () => {
    const { app } = await operationsApp([['m1', archisurance]]);
    const business = topFolder('business');
    const folder = { kind: 'folder', id: await folderIn(app, business, 'Moved') } as const;
    const inner = await folderIn(app, folder.id, 'Inner');
    const element = await actorIn(app, inner, 'Deep');
    const target = await folderIn(app, business, 'Target');

    await apply(app, await moveOf(app, [folder], target));

    expect(await itemsOf(app, target)).toEqual([folder.id]);
    expect(await itemsOf(app, folder.id)).toEqual([inner]);
    expect(await itemsOf(app, inner)).toEqual([element.id]);
  });

  it('moves views, and relationships within their own folders', async () => {
    const { app } = await operationsApp([['m1', archisurance]]);
    const view = { kind: 'view', id: firstOf('ArchimateDiagramModel') } as const;
    const relationship = { kind: 'concept', id: firstOf('ServingRelationship') } as const;
    const views = await folderIn(app, topFolder('diagrams'), 'Views');
    const relations = await folderIn(app, topFolder('relations'), 'Relations');

    await apply(app, await moveOf(app, [view], views));
    await apply(app, await moveOf(app, [relationship], relations));

    expect(await itemsOf(app, views)).toEqual([view.id]);
    expect(await itemsOf(app, relations)).toEqual([relationship.id]);
  });

  it('answers 400 WrongFolder for a folder within another top-level folder', async () => {
    const { app } = await operationsApp([['m1', archisurance]]);
    const element = await actorIn(app, topFolder('business'), 'Actor');
    for (const folder of [topFolder('application'), await folderIn(app, topFolder('other'), 'X')]) {
      const response = await operate(app, await moveOf(app, [element], folder));
      expect(response.statusCode).toBe(400);
      expect(response.json<OperationErrorResponse>().code).toBe('WrongFolder');
    }
  });

  it('answers 400 IntoOwnSubtree for a folder into itself or a folder below it', async () => {
    const { app } = await operationsApp([['m1', archisurance]]);
    const folder = {
      kind: 'folder',
      id: await folderIn(app, topFolder('business'), 'Top'),
    } as const;
    const child = await folderIn(app, folder.id, 'Child');
    const grandchild = await folderIn(app, child, 'Grandchild');
    for (const destination of [folder.id, child, grandchild]) {
      const response = await operate(app, await moveOf(app, [folder], destination));
      expect(response.statusCode).toBe(400);
      expect(response.json<OperationErrorResponse>().code).toBe('IntoOwnSubtree');
    }
  });

  it('answers 400 IntoOwnSubtree when moves of one operation would nest folders in each other', async () => {
    const { app } = await operationsApp([['m1', archisurance]]);
    const business = topFolder('business');
    const first = { kind: 'folder', id: await folderIn(app, business, 'First') } as const;
    const second = { kind: 'folder', id: await folderIn(app, business, 'Second') } as const;
    const below = await folderIn(app, first.id, 'Below the first');
    const cases = [
      // Each into the other.
      [
        [first, second.id],
        [second, first.id],
      ],
      // The second into a folder below the first, after the first moved into the second.
      [
        [first, second.id],
        [second, below],
      ],
    ] as const;
    for (const moves of cases) {
      const response = await operate(app, {
        type: 'move',
        moves: await Promise.all(
          moves.map(async ([target, folder]) => ({
            target,
            expected: await versionOf(app, target),
            folder,
          })),
        ),
      });
      expect(response.statusCode).toBe(400);
      expect(response.json<OperationErrorResponse>().code).toBe('IntoOwnSubtree');
    }
    expect(await itemsOf(app, business)).toEqual(expect.arrayContaining([first.id, second.id]));
  });

  it('answers 400 FixedFolder for a top-level folder, and rejects the whole selection', async () => {
    const { app } = await operationsApp([['m1', archisurance]]);
    const business = topFolder('business');
    const target = await folderIn(app, business, 'Target');
    const element = await actorIn(app, business, 'Stays');
    const response = await operate(
      app,
      await moveOf(app, [element, { kind: 'folder', id: business }], target),
    );
    expect(response.statusCode).toBe(400);
    expect(response.json<OperationErrorResponse>().code).toBe('FixedFolder');
    expect(await itemsOf(app, target)).toEqual([]);
  });

  it('answers 404, 409, and 400 for a missing folder, a stale version, and a target twice', async () => {
    const { app } = await operationsApp([['m1', archisurance]]);
    const business = topFolder('business');
    const element = await actorIn(app, business, 'Actor');
    const target = await folderIn(app, business, 'Target');

    const missing = await operate(app, await moveOf(app, [element], 'id-missing'));
    expect(missing.statusCode).toBe(404);
    expect(missing.json<OperationErrorResponse>().code).toBe('ObjectNotFound');

    const stale = await moveOf(app, [element], target);
    await apply(app, {
      type: 'rename',
      target: element,
      name: 'Renamed',
      expected: await versionOf(app, element),
    });
    const conflict = await operate(app, stale);
    expect(conflict.statusCode).toBe(409);
    expect(conflict.json<OperationErrorResponse>().conflicts?.[0]?.target).toEqual(element);

    const twice = await moveOf(app, [element, element], target);
    const answer = await operate(app, twice);
    expect(answer.statusCode).toBe(400);
    expect(answer.json<OperationErrorResponse>().code).toBe('InvalidObject');
  });

  it('writes nothing on a dry run', async () => {
    const { app } = await operationsApp([['m1', archisurance]]);
    const business = topFolder('business');
    const element = await actorIn(app, business, 'Actor');
    const target = await folderIn(app, business, 'Target');
    const response = await operate(app, await moveOf(app, [element], target), { dryRun: true });
    expect(response.statusCode).toBe(200);
    expect(response.json<OperationResult>()).toMatchObject({ dryRun: true, changed: true });
    expect(await itemsOf(app, target)).toEqual([]);
  });

  it('keeps the model exportable after a move', async () => {
    const { app } = await operationsApp([['m1', archisurance]]);
    const business = topFolder('business');
    const element = await actorIn(app, business, 'Exported');
    const target = await folderIn(app, business, 'Target');
    await apply(app, await moveOf(app, [element], target));
    const exported = await app.inject({ url: '/api/models/m1/export' });
    expect(exported.statusCode).toBe(200);
    const model = loadArchimateFile(new Uint8Array(exported.rawPayload)).model;
    let parentOf = '';
    visitModel(model, (object, parent) => {
      if ((object as { id?: string }).id === element.id) {
        parentOf = (parent as { id?: string } | undefined)?.id ?? '';
      }
    });
    expect(parentOf).toBe(target);
  });
});

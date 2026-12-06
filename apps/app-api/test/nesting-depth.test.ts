// A stored model nests no deeper than a model file may (issue #360): an edit that would leave an
// object deeper in the model's file than `MAX_OBJECT_DEPTH`, one level above the 256 at which the
// readers stop, is refused with `400` `NestingTooDeep` and writes nothing, whichever way it puts
// the object there: a create, a move of what contains it, a restore, a move into another diagram
// object, a reconnect, or an import that moves a stored folder. And the export of the deepest model
// that the edits build opens again.

import {
  MAX_OBJECT_DEPTH,
  MAX_XML_DEPTH,
  deepestObject,
  loadArchimateFile,
  serializeArchimateXml,
} from '@webarchi/archimate-io';
import {
  createObject,
  topFolder,
  type ArchimateModel,
  type Folder,
  type ModelObject,
} from '@webarchi/core';
import { nestedFoldersModel } from '@webarchi/core/testing';
import { afterEach, describe, expect, it } from 'vitest';

import type { Operation, Target } from '../src/models/operations-contract.ts';
import { exists, operate, operationsApp, versionOf, type OperationsApp } from './operations-app.ts';

/** The folders inside one another in Other: `nested-k` lies k + 2 deep, the innermost 254. */
const FOLDERS = MAX_OBJECT_DEPTH - 3;
/** The groups inside one another in the view: `g-k` lies k + 3 deep, the innermost 254. */
const GROUPS = MAX_OBJECT_DEPTH - 4;

const bounds = () => createObject('Bounds', { x: 10, y: 10, width: 120, height: 55 });

/** A diagram object of the view: a group, or the object of an element. */
function component(
  eClass: 'DiagramModelGroup' | 'DiagramModelArchimateObject',
  id: string,
  values: Record<string, unknown> = {},
): ModelObject {
  return createObject(eClass, { id, bounds: bounds(), ...values });
}

/**
 * The model of the tests. Other holds the folders inside one another, and `shallow` (3 deep) with
 * `sub` and `subsub` below it. The view (3 deep) holds the groups inside one another, the object
 * `oa3` of the actor in `g-250` (254 deep) and `oa4` in `g-249` (253 deep), the group `h` with `h2`
 * inside it, and the objects `oa` and `ob` of the actor and the role, with the connection `c1` of
 * their assignment from `oa` (5 deep) and the plain connection `c2` from `c1` to `h` (6 deep).
 */
function deepModel(): ArchimateModel {
  const model = nestedFoldersModel(FOLDERS);
  const folderOf = (type: Parameters<typeof topFolder>[1]) =>
    topFolder(model, type) as Folder & { elements: ModelObject[] };
  const other = folderOf('other') as unknown as { folders: Folder[] };
  other.folders.push(
    createObject('Folder', {
      id: 'shallow',
      name: 'Shallow',
      folders: [
        createObject('Folder', {
          id: 'sub',
          name: 'Sub',
          folders: [createObject('Folder', { id: 'subsub', name: 'Subsub' })],
        }),
      ],
    }),
  );
  folderOf('business').elements.push(
    createObject('BusinessActor', { id: 'a', name: 'Actor' }),
    createObject('BusinessRole', { id: 'b', name: 'Role' }),
  );
  folderOf('relations').elements.push(
    createObject('AssignmentRelationship', { id: 'r', source: 'a', target: 'b' }),
  );
  const c2 = createObject('DiagramModelConnection', { id: 'c2', source: 'c1', target: 'h' });
  const c1 = createObject('DiagramModelArchimateConnection', {
    id: 'c1',
    archimateRelationship: 'r',
    source: 'oa',
    target: 'ob',
    sourceConnections: [c2],
  });
  let inner: ModelObject | undefined;
  for (let level = GROUPS; level >= 1; level -= 1) {
    const children: ModelObject[] = inner === undefined ? [] : [inner];
    if (level === GROUPS - 1) {
      children.push(component('DiagramModelArchimateObject', 'oa3', { archimateElement: 'a' }));
    }
    if (level === GROUPS - 2) {
      children.push(component('DiagramModelArchimateObject', 'oa4', { archimateElement: 'a' }));
    }
    inner = component('DiagramModelGroup', `g-${String(level)}`, { name: 'G', children });
  }
  folderOf('diagrams').elements.push(
    createObject('ArchimateDiagramModel', {
      id: 'v',
      name: 'Deep',
      children: [
        ...(inner === undefined ? [] : [inner]),
        component('DiagramModelGroup', 'h', {
          name: 'H',
          targetConnections: ['c2'],
          children: [component('DiagramModelGroup', 'h2', { name: 'H2' })],
        }),
        component('DiagramModelArchimateObject', 'oa', {
          archimateElement: 'a',
          sourceConnections: [c1],
        }),
        component('DiagramModelArchimateObject', 'ob', {
          archimateElement: 'b',
          targetConnections: ['c1'],
        }),
      ] as never,
    }),
  );
  return model;
}

let opened: OperationsApp | undefined;

async function fresh(): Promise<OperationsApp> {
  opened = await operationsApp([['m1', deepModel()]]);
  return opened;
}

afterEach(async () => {
  await opened?.app.close();
  opened = undefined;
});

/** Expects the operation to be refused for the object, and nothing to be written. */
async function expectRefused(
  edited: OperationsApp,
  operation: Operation,
  object: string,
  depth: number,
): Promise<void> {
  const before = edited.healthyData.stored().length;
  const response = await operate(edited.app, operation);
  expect(response.statusCode, response.body).toBe(400);
  expect(response.json()).toMatchObject({ code: 'NestingTooDeep' });
  expect(response.json<{ message: string }>().message).toBe(
    `The ${object} would lie ${String(depth)} levels deep in a model file, deeper than the 255 ` +
      'at which an object still holds its parts within the 256 levels that a model file may nest.',
  );
  expect(edited.healthyData.stored()).toHaveLength(before);
}

async function expectDone(edited: OperationsApp, operation: Operation) {
  const response = await operate(edited.app, operation);
  expect(response.statusCode, response.body).toBe(200);
  return response.json<{ inverse: Operation }>();
}

const folder = (id: string) => ({ kind: 'folder', id }) as const;
const part = (id: string) => ({ kind: 'component', id }) as const;

/** The depth of the deepest object of a model's export, which opens again. */
async function exportedDepth(edited: OperationsApp): Promise<number> {
  const exported = await edited.app.inject({ url: '/api/models/m1/export' });
  expect(exported.statusCode).toBe(200);
  const reimported = await edited.app.inject({
    method: 'POST',
    url: '/api/models/import',
    headers: { 'content-type': 'application/octet-stream' },
    payload: exported.rawPayload,
  });
  expect(reimported.statusCode, reimported.body.slice(0, 300)).toBe(201);
  return deepestObject(loadArchimateFile(new Uint8Array(exported.rawPayload)).model)?.depth ?? 0;
}

describe(
  'the depth at which an edit leaves the objects of a model (#360)',
  { timeout: 60_000 },
  () => {
    it('refuses a create below the deepest place, and creates at it', async () => {
      const edited = await fresh();
      const innermost = `nested-${String(FOLDERS)}`;
      await expectDone(edited, { type: 'createFolder', parent: innermost, id: 'f255' });
      await expectRefused(
        edited,
        { type: 'createFolder', parent: 'f255', id: 'f256' },
        'folder f256',
        MAX_XML_DEPTH,
      );
      // Also in a compound, against the state that the operations before it leave.
      await expectRefused(
        edited,
        {
          type: 'compound',
          operations: [
            { type: 'createFolder', parent: innermost, id: 'f255b' },
            { type: 'createFolder', parent: 'f255b', id: 'f256b' },
          ],
        },
        'folder f256b',
        MAX_XML_DEPTH,
      );
      expect(await exists(edited.app, folder('f255b'))).toBe(false);
    });

    it('refuses a move that takes what a folder holds too deep, and moves it where it fits', async () => {
      const edited = await fresh();
      const move = async (into: number): Promise<Operation> => ({
        type: 'move',
        moves: [
          {
            target: folder('shallow'),
            expected: await versionOf(edited.app, folder('shallow')),
            folder: `nested-${String(into)}`,
          },
        ],
      });
      // The folder would lie 254 deep, and the folder inside the folder inside it 256.
      await expectRefused(edited, await move(FOLDERS - 1), 'folder subsub', MAX_XML_DEPTH);
      const { inverse } = await expectDone(edited, await move(FOLDERS - 2));
      // Its undo moves it back, higher up.
      await expectDone(edited, inverse);
    });

    it('refuses a restore whose objects would lie too deep, and restores one that fits', async () => {
      const edited = await fresh();
      const restore = (object: Record<string, unknown>): Operation => ({
        type: 'restore',
        targets: [folder('r1')],
        objects: [{ container: folder(`nested-${String(FOLDERS)}`), object }],
        targetPositions: {},
      });
      const r2 = { eClass: 'Folder', id: 'r2', name: 'R2' };
      await expectRefused(
        edited,
        restore({ eClass: 'Folder', id: 'r1', name: 'R1', folders: [r2] }),
        'folder r2',
        MAX_XML_DEPTH,
      );
      await expectDone(edited, restore({ eClass: 'Folder', id: 'r1', name: 'R1' }));
    });

    it('refuses a move into a diagram object that takes what it holds too deep', async () => {
      const edited = await fresh();
      const reparent = async (into: string): Promise<Operation> => ({
        type: 'reparentComponents',
        moves: [
          {
            target: part('h'),
            expected: await versionOf(edited.app, part('h')),
            container: part(into),
            bounds: { x: 10, y: 10, width: 120, height: 55 },
          },
        ],
      });
      // The group would lie 255 deep in `g-251`, and the group inside it 256.
      await expectRefused(
        edited,
        await reparent(`g-${String(GROUPS)}`),
        'component h2',
        MAX_XML_DEPTH,
      );
      await expectDone(edited, await reparent(`g-${String(GROUPS - 1)}`));
    });

    it('refuses a reconnect that takes the connections from a connection too deep', async () => {
      const edited = await fresh();
      const reconnect = async (component: string): Promise<Operation> => ({
        type: 'reconnect',
        target: part('c1'),
        expected: await versionOf(edited.app, part('c1')),
        end: 'source',
        component,
      });
      // The connection lies in its source: 255 deep in `oa3`, and the connection from it 256.
      await expectRefused(edited, await reconnect('oa3'), 'component c2', MAX_XML_DEPTH);
      await expectDone(edited, await reconnect('oa4'));
    });

    it('refuses an import that moves a stored folder deeper with what it holds', async () => {
      const edited = await fresh();
      // The file holds the folders down to `nested-251`, 253 deep, with `shallow` inside it, without
      // the folders that `shallow` holds in the model: the file itself nests no deeper than it may.
      const source = nestedFoldersModel(FOLDERS - 1);
      let innermost = topFolder(source, 'other')?.folders[0];
      while (innermost?.folders[0] !== undefined) {
        innermost = innermost.folders[0];
      }
      expect(innermost?.id).toBe(`nested-${String(FOLDERS - 1)}`);
      (innermost as unknown as { folders: Folder[] }).folders.push(
        createObject('Folder', { id: 'shallow', name: 'Shallow' }),
      );
      const file = new TextEncoder().encode(serializeArchimateXml(source));
      const importInto = (query: string) =>
        edited.app.inject({
          method: 'POST',
          url: `/api/models/m1/import${query}`,
          headers: { 'content-type': 'application/octet-stream' },
          payload: Buffer.from(file),
        });
      const before = edited.healthyData.stored().length;
      // With update, the stored folder moves to the place of the file's, 254 deep, with `sub` and
      // `subsub` inside it.
      const updated = await importInto('?update=true');
      expect(updated.statusCode).toBe(400);
      expect(updated.json()).toMatchObject({
        code: 'NestingTooDeep',
        message:
          'Object subsub would lie 256 levels deep in a model file, deeper than the 255 at which ' +
          'an object still holds its parts within the 256 levels that a model file may nest.',
      });
      expect(edited.healthyData.stored()).toHaveLength(before);
      // Without, the stored folder stays where it is.
      const kept = await importInto('');
      expect(kept.statusCode, kept.body.slice(0, 300)).toBe(200);
    });

    it('tells the deep objects of a deleted view from those of the views that stay', async () => {
      const edited = await fresh();
      const view: Target = { kind: 'view', id: 'v' };
      const response = await operate(
        edited.app,
        {
          type: 'delete',
          targets: [{ target: view, expected: await versionOf(edited.app, view) }],
        },
        { dryRun: true },
      );
      expect(response.statusCode, response.body.slice(0, 300)).toBe(200);
      // Its objects lie in the deleted view, also those 250 groups deep: no view that stays loses
      // a component.
      expect(response.json()).toMatchObject({ impact: { views: [{ id: 'v' }], components: [] } });
    });

    it('builds a model whose export opens again, at the deepest that the edits take', async () => {
      const edited = await fresh();
      await expectDone(edited, {
        type: 'createFolder',
        parent: `nested-${String(FOLDERS)}`,
        id: 'f255',
      });
      // Its documentation lies a level deeper, as deep as a model file may nest.
      await expectDone(edited, {
        type: 'setDocumentation',
        target: folder('f255'),
        documentation: 'At the deepest place',
        expected: await versionOf(edited.app, folder('f255')),
      });
      await expectDone(edited, {
        type: 'reconnect',
        target: part('c1'),
        expected: await versionOf(edited.app, part('c1')),
        end: 'source',
        component: 'oa4',
      });
      expect(await exportedDepth(edited)).toBe(MAX_OBJECT_DEPTH);
    });
  },
);

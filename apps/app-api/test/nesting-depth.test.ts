// A stored model nests no deeper than a model file may (issue #360): an edit that would leave an
// object deeper in the model's file than `MAX_OBJECT_DEPTH`, the depth at which its parts still fit
// within the 256 levels at which the readers stop, in a model file and in an Open Exchange file, is
// refused with `400` `NestingTooDeep` and writes nothing, whichever way it puts the object there: a
// create, a move of what contains it, a restore, a move into another diagram object, a reconnect,
// or an import that moves a stored folder. And the export of the deepest model that the edits
// build opens again, in both formats.

import {
  MAX_OBJECT_DEPTH,
  MAX_XML_DEPTH,
  deepestObject,
  loadArchimateFile,
  serializeArchimateXml,
} from '@webarchi/archimate-io';
import {
  createModel,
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

/** The folders inside one another in Other: `nested-k` lies k + 2 deep, the innermost a level above the deepest place. */
const FOLDERS = MAX_OBJECT_DEPTH - 3;
/** The groups inside one another in the view: `g-k` lies k + 3 deep, the innermost a level above the deepest place. */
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
 * `oa3` of the actor a level above the deepest place, in the group around the innermost, and `oa4` a level higher, the group `h` with `h2`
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
  expect(response.json<{ message: string }>().message).toBe(tooDeep(`The ${object}`, depth));
  expect(edited.healthyData.stored()).toHaveLength(before);
}

/** The sentence of an object that would lie too deep. */
function tooDeep(what: string, depth = MAX_OBJECT_DEPTH + 1): string {
  return (
    `${what} would lie ${String(depth)} levels deep in a model file, deeper than the ` +
    `${String(MAX_OBJECT_DEPTH)} at which an object and its parts still fit within the ` +
    `${String(MAX_XML_DEPTH)} levels that a model file or an Open Exchange file may nest.`
  );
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

/**
 * The depth of the deepest element of a model's Open Exchange export, validated against the
 * schemas as the export does by default, which imports again as a new model.
 */
async function exchangeDepth(edited: OperationsApp): Promise<number> {
  const exported = await edited.app.inject({ url: '/api/models/m1/export?format=exchange' });
  expect(exported.statusCode, exported.body.slice(0, 300)).toBe(200);
  const reimported = await edited.app.inject({
    method: 'POST',
    url: '/api/models/import?format=exchange',
    headers: { 'content-type': 'application/octet-stream' },
    payload: exported.rawPayload,
  });
  expect(reimported.statusCode, reimported.body.slice(0, 300)).toBe(201);
  let depth = 0;
  let deepest = 0;
  for (const [tag] of exported.body.matchAll(/<[^>]*>/g)) {
    if (tag.startsWith('<?') || tag.startsWith('<!')) {
      continue;
    }
    if (tag.startsWith('</')) {
      depth -= 1;
    } else {
      depth += 1;
      deepest = Math.max(deepest, depth);
      if (tag.endsWith('/>')) {
        depth -= 1;
      }
    }
  }
  return deepest;
}

describe(
  'the depth at which an edit leaves the objects of a model (#360)',
  { timeout: 60_000 },
  () => {
    it('refuses a create below the deepest place, and creates at it', async () => {
      const edited = await fresh();
      const innermost = `nested-${String(FOLDERS)}`;
      await expectDone(edited, { type: 'createFolder', parent: innermost, id: 'deepest' });
      await expectRefused(
        edited,
        { type: 'createFolder', parent: 'deepest', id: 'deeper' },
        'folder deeper',
        MAX_OBJECT_DEPTH + 1,
      );
      // Also in a compound, against the state that the operations before it leave.
      await expectRefused(
        edited,
        {
          type: 'compound',
          operations: [
            { type: 'createFolder', parent: innermost, id: 'deepest-b' },
            { type: 'createFolder', parent: 'deepest-b', id: 'deeper-b' },
          ],
        },
        'folder deeper-b',
        MAX_OBJECT_DEPTH + 1,
      );
      expect(await exists(edited.app, folder('deepest-b'))).toBe(false);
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
      // The folder would lie a level above the deepest place, and the folder inside the folder
      // inside it a level below it.
      await expectRefused(edited, await move(FOLDERS - 1), 'folder subsub', MAX_OBJECT_DEPTH + 1);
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
        MAX_OBJECT_DEPTH + 1,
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
      // The group would lie at the deepest place in the innermost group, and the group inside it
      // a level below it.
      await expectRefused(
        edited,
        await reparent(`g-${String(GROUPS)}`),
        'component h2',
        MAX_OBJECT_DEPTH + 1,
      );
      await expectDone(edited, await reparent(`g-${String(GROUPS - 1)}`));
    });

    it('leaves out what the same move takes out of a moved diagram object', async () => {
      const edited = await fresh();
      // The group would lie at the deepest place, but the group inside it moves to the view.
      await expectDone(edited, {
        type: 'reparentComponents',
        moves: [
          {
            target: part('h'),
            expected: await versionOf(edited.app, part('h')),
            container: part(`g-${String(GROUPS)}`),
            bounds: { x: 10, y: 10, width: 120, height: 55 },
          },
          {
            target: part('h2'),
            expected: await versionOf(edited.app, part('h2')),
            container: { kind: 'view', id: 'v' },
            bounds: { x: 300, y: 10, width: 120, height: 55 },
          },
        ],
      });
    });

    it('follows a move one level deeper whose chain passes another moved object', async () => {
      const edited = await fresh();
      const nested = (level: number) => `nested-${String(level)}`;
      // `p` lies as deep as the folder around the innermost but one, two levels above `deepest`,
      // and `c` inside it as deep as that folder, which lies a level higher than `deepest` does.
      // `q`, around `p`, lies beside the folder around it.
      await expectDone(edited, {
        type: 'compound',
        operations: [
          { type: 'createFolder', parent: nested(FOLDERS), id: 'deepest' },
          { type: 'createFolder', parent: nested(FOLDERS - 4), id: 'q' },
          { type: 'createFolder', parent: 'q', id: 'p' },
          { type: 'createFolder', parent: 'p', id: 'c' },
        ],
      });
      const move = async (into: string): Promise<Operation> => ({
        type: 'move',
        moves: [
          // `p` moves beside where it was, no deeper, so its check reads nothing below it.
          {
            target: folder('p'),
            expected: await versionOf(edited.app, folder('p')),
            folder: nested(FOLDERS - 3),
          },
          // The folder around the innermost moves into a folder that `p` holds: the chains of its
          // two containers meet only through `p`, which moves too.
          {
            target: folder(nested(FOLDERS - 1)),
            expected: await versionOf(edited.app, folder(nested(FOLDERS - 1))),
            folder: into,
          },
        ],
      });
      // Into `c`, one level deeper than it lay, which takes `deepest` a level too deep.
      await expectRefused(edited, await move('c'), 'folder deepest', MAX_OBJECT_DEPTH + 1);
      // Into `p`, as deep as it lay.
      await expectDone(edited, await move('p'));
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
      // The connection lies in its source: at the deepest place in `oa3`, and the connection from
      // it a level below.
      await expectRefused(edited, await reconnect('oa3'), 'component c2', MAX_OBJECT_DEPTH + 1);
      await expectDone(edited, await reconnect('oa4'));
    });

    it('refuses an import that moves a stored folder deeper with what it holds', async () => {
      const edited = await fresh();
      // The file holds the folders down to the one around the innermost, two levels above the
      // deepest place, with `shallow` inside it, without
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
      // With update, the stored folder moves to the place of the file's, a level above the deepest
      // place, with `sub` and `subsub` inside it.
      const updated = await importInto('?update=true');
      expect(updated.statusCode).toBe(400);
      expect(updated.json()).toMatchObject({
        code: 'NestingTooDeep',
        message: tooDeep('Object subsub'),
      });
      expect(edited.healthyData.stored()).toHaveLength(before);
      // Without, the stored folder stays where it is.
      const kept = await importInto('');
      expect(kept.statusCode, kept.body.slice(0, 300)).toBe(200);
    });

    it('refuses in a model stored deeper before only what an import makes deeper', async () => {
      // A model stored before the limit, whose innermost folder lies a few levels too deep.
      const stored = nestedFoldersModel(MAX_OBJECT_DEPTH + 2);
      opened = await operationsApp([['m1', stored]]);
      const edited = opened;
      const importInto = (model: ArchimateModel, query = '') =>
        edited.app.inject({
          method: 'POST',
          url: `/api/models/m1/import${query}`,
          headers: { 'content-type': 'application/octet-stream' },
          payload: Buffer.from(serializeArchimateXml(model)),
        });
      // A file that leaves the deep folders where they are, and its undo, which puts back the
      // whole model.
      const other = createModel('Other');
      (topFolder(other, 'other') as unknown as { folders: Folder[] }).folders.push(
        createObject('Folder', { id: 'shallow-import', name: 'Shallow' }),
      );
      const added = await importInto(other);
      expect(added.statusCode, added.body.slice(0, 300)).toBe(200);
      await expectDone(edited, added.json<{ inverse: Operation }>().inverse);
      // A file that puts a folder inside the innermost one, which it holds at the top and the
      // import leaves where it is stored.
      const deeper = createModel('Deeper');
      const innermost = `nested-${String(MAX_OBJECT_DEPTH + 2)}`;
      (topFolder(deeper, 'other') as unknown as { folders: Folder[] }).folders.push(
        createObject('Folder', {
          id: innermost,
          name: 'Innermost',
          folders: [createObject('Folder', { id: 'below', name: 'Below' })],
        }),
      );
      const before = edited.healthyData.stored().length;
      const refused = await importInto(deeper);
      expect(refused.statusCode, refused.body.slice(0, 300)).toBe(400);
      expect(refused.json()).toMatchObject({
        code: 'NestingTooDeep',
        message: tooDeep('Object below', MAX_OBJECT_DEPTH + 5),
      });
      expect(edited.healthyData.stored()).toHaveLength(before);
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
      // Its objects lie in the deleted view, also those hundreds of groups deep: no view that stays loses
      // a component.
      expect(response.json()).toMatchObject({ impact: { views: [{ id: 'v' }], components: [] } });
    });

    it('builds a model whose exports open again, at the deepest that the edits take', async () => {
      const edited = await fresh();
      await expectDone(edited, {
        type: 'createFolder',
        parent: `nested-${String(FOLDERS)}`,
        id: 'deepest',
      });
      // Its documentation lies a level deeper.
      await expectDone(edited, {
        type: 'setDocumentation',
        target: folder('deepest'),
        documentation: 'At the deepest place',
        expected: await versionOf(edited.app, folder('deepest')),
      });
      // A group at the deepest place of the view, in a folder at the top: the Open Exchange file
      // writes it as a node a level deeper, with its style three levels below that, as deep as a
      // file may nest.
      await expectDone(edited, {
        type: 'addComponents',
        components: [
          {
            container: part(`g-${String(GROUPS)}`),
            object: {
              eClass: 'DiagramModelGroup',
              id: 'deepest-group',
              name: 'Deepest',
              bounds: { x: 10, y: 10, width: 120, height: 55 },
            },
          },
        ],
      });
      await expectDone(edited, {
        type: 'reconnect',
        target: part('c1'),
        expected: await versionOf(edited.app, part('c1')),
        end: 'source',
        component: 'oa4',
      });
      expect(await exportedDepth(edited)).toBe(MAX_OBJECT_DEPTH);
      expect(await exchangeDepth(edited)).toBe(MAX_XML_DEPTH);
    });
  },
);

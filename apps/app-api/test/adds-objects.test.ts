// The operations that bring objects into a container of a view that exists (`addsObjects` and
// `mayBringObjects` of the editing package, issue #506), with the inverses that the app-api answers for
// them: a client sends these as the Undo and the Redo of an edit, and a view that is open in another tab
// has to know, by their types, which of them may bring objects. For each kind of edit that adds objects to a view, takes them from
// it, or nests them in another container, the edit, its Undo, and its Redo are held to what they do to
// the views that the stored model has. The round trip of every operation (`round-trip.test.ts`) holds
// the other types to the same, as far as its one run of each goes: that a type adds objects only in a
// case that neither runs is left to the review.

import { readFileSync } from 'node:fs';

import { loadArchimateFile, serializeArchimateXml } from '@webarchi/archimate-io';
import { createObject, visitModel } from '@webarchi/core';
import { addsObjects, mayBringObjects } from '@webarchi/editing';
import { describe, expect, it } from 'vitest';

import type { AppInstance } from '../src/app-instance.ts';
import { operationTypes } from '../src/models/changes.ts';
import type {
  CopySnapshot,
  Operation,
  OperationResult,
  Target,
} from '../src/models/operations-contract.ts';
import {
  broughtIntoViews,
  objectsOfViews,
  operate,
  operationsApp,
  versionOf,
  withChildOfView,
} from './operations-app.ts';

const archisurance = loadArchimateFile(
  new Uint8Array(
    readFileSync(
      new URL(
        '../../../archi-master/tests/com.archimatetool.testsupport/testdata/models/Archisurance.archimate',
        import.meta.url,
      ),
    ),
  ),
).model;
/** The "Goal and Principle View" with a group that holds objects, and an actor in other views. */
const VIEW = '16fe3cf9';
const GROUP = 'ecc8b6ec';
const ACTOR = '1337';
/** The model's folder Business. */
const FOLDER = '8c90fdfa';
/** The objects that the group holds. */
const IN_GROUP: string[] = [];
visitModel(archisurance, (object) => {
  const item = object as { id?: string; children?: { id: string }[] };
  if (item.id === GROUP) {
    IN_GROUP.push(...(item.children ?? []).map(({ id }) => id));
  }
});
const NOTE = createObject('DiagramModelNote', {
  id: 'id-note',
  bounds: createObject('Bounds', { x: 900, y: 900, width: 120, height: 55 }),
});

const deleteOf = async (app: AppInstance, target: Exclude<Target, { kind: 'model' }>) => ({
  type: 'delete' as const,
  targets: [{ target, expected: await versionOf(app, target) }],
});
/** A move of the objects that the group holds to the view itself, as the edits that nest send it. */
const outOfGroup = async (app: AppInstance): Promise<Operation> => {
  expect(IN_GROUP).not.toEqual([]);
  return {
    type: 'reparentComponents',
    moves: await Promise.all(
      IN_GROUP.map(async (id, index) => ({
        target: { kind: 'component' as const, id },
        expected: await versionOf(app, { kind: 'component', id }),
        container: { kind: 'view' as const, id: VIEW },
        bounds: { x: 200 * index, y: 900, width: 120, height: 55 },
      })),
    ),
  };
};
/** Whether the edit, its Undo, and its Redo each do so to a view that exists. */
type Steps = readonly [edit: boolean, undo: boolean, redo: boolean];
interface Does {
  /** Add objects to it. */
  readonly adds: Steps;
  /** Bring objects into a container of it, when it differs: they also nest objects of the view. */
  readonly brings?: Steps;
}

describe('the operations that bring objects into a view, with their inverses', () => {
  it.each<readonly [string, Does, (app: AppInstance) => Operation | Promise<Operation>]>([
    [
      'a new object',
      { adds: [true, false, true] },
      () => ({
        type: 'addComponents',
        components: [{ container: { kind: 'component', id: GROUP }, object: { ...NOTE } }],
      }),
    ],
    [
      'a paste',
      { adds: [true, false, true] },
      async (app) => {
        const snapshot = await app.inject({
          method: 'POST',
          url: `/api/models/m1/views/${VIEW}/snapshot`,
          payload: { components: [GROUP] },
        });
        return {
          type: 'paste',
          view: VIEW,
          snapshot: snapshot.json<CopySnapshot>(),
          offset: { x: 10, y: 10 },
        };
      },
    ],
    [
      'a new element with its object',
      { adds: [true, false, true] },
      () => ({
        type: 'compound',
        operations: [
          {
            type: 'createElement',
            folder: FOLDER,
            elementType: 'BusinessActor',
            id: 'id-new-actor',
          },
          {
            type: 'addComponents',
            components: [
              {
                container: { kind: 'view', id: VIEW },
                object: {
                  ...createObject('DiagramModelArchimateObject', {
                    id: 'id-new-object',
                    archimateElement: 'id-new-actor',
                    bounds: createObject('Bounds', { x: 900, y: 900, width: 120, height: 55 }),
                  }),
                },
              },
            ],
          },
        ],
      }),
    ],
    ['a nesting', { adds: [false, false, false], brings: [true, true, true] }, outOfGroup],
    // The children go to the container above, and back.
    [
      'Delete from View (keep children)',
      { adds: [false, true, false], brings: [true, true, true] },
      async (app) => ({
        type: 'compound',
        operations: [
          (await outOfGroup(app)) as Exclude<Operation, { type: 'compound' }>,
          await deleteOf(app, { kind: 'component', id: GROUP }),
        ],
      }),
    ],
    [
      'Delete from View',
      { adds: [false, true, false] },
      (app) => deleteOf(app, { kind: 'component', id: GROUP }),
    ],
    [
      'a delete of an element that views show',
      { adds: [false, true, false] },
      (app) => deleteOf(app, { kind: 'concept', id: ACTOR }),
    ],
    // Its Undo brings back the reference to it that another view held.
    [
      'a delete of a view that another view refers to',
      { adds: [false, true, false] },
      (app) => deleteOf(app, { kind: 'view', id: VIEW }),
    ],
    // A whole view, which no view that exists holds.
    [
      'a generated view',
      { adds: [false, false, false] },
      () => ({
        type: 'generateView',
        elements: [ACTOR],
        viewpoint: '',
        name: 'Generated',
        allConnections: true,
      }),
    ],
    [
      'an import that updates a view',
      { adds: [true, false, true] },
      () => ({
        type: 'importModel',
        file: Buffer.from(
          serializeArchimateXml(withChildOfView(archisurance, VIEW, NOTE)),
        ).toString('base64'),
        update: true,
        updateAll: false,
      }),
    ],
  ])('%s', async (_name, { adds, brings = adds }, edit) => {
    const { app, healthyData } = await operationsApp([['m1', archisurance]]);
    let operation = await edit(app);
    const done = { adds: [] as boolean[], brings: [] as boolean[] };
    const taken: boolean[] = [];
    for (const step of ['the edit', 'its Undo', 'its Redo']) {
      const before = objectsOfViews(healthyData);
      const response = await operate(app, operation);
      expect(response.statusCode, `${step}: ${response.body}`).toBe(200);
      taken.push(addsObjects(operation as Parameters<typeof addsObjects>[0]));
      const came = broughtIntoViews(before, objectsOfViews(healthyData));
      // Another tab knows its types only, which may be those of one that brings nothing.
      expect(mayBringObjects(operationTypes(operation)) || came.brought.length === 0, step).toBe(
        true,
      );
      done.adds.push(came.added.length > 0);
      done.brings.push(came.brought.length > 0);
      operation = response.json<OperationResult>().inverse;
    }
    expect(done).toEqual({ adds, brings });
    // The Undo of an import sets the whole content back, which does not tell what it brings: it is
    // taken for one that adds objects also when it only takes the import's away.
    expect(taken).toEqual(operation.type === 'replaceModel' ? [true, true, true] : adds);
  });

  // The Undo of a CSV import is a `replaceModel` too, which counts although no view is changed.
  it('an import of a CSV file brings no object, and its Undo is taken for one that does', async () => {
    const { app, healthyData } = await operationsApp([['m1', archisurance]]);
    const before = objectsOfViews(healthyData);
    const importCsv = {
      type: 'importCsv' as const,
      elements:
        '"ID","Type","Name","Documentation","Specialization"\r\n' +
        '"csv-actor","BusinessActor","From CSV","",""',
    };
    const response = await operate(app, importCsv);
    expect(response.statusCode, response.body).toBe(200);
    expect(addsObjects(importCsv)).toBe(false);
    const { inverse } = response.json<OperationResult>();
    expect(addsObjects(inverse as Parameters<typeof addsObjects>[0])).toBe(true);
    expect((await operate(app, inverse)).statusCode).toBe(200);
    expect(broughtIntoViews(before, objectsOfViews(healthyData)).brought).toEqual([]);
  });
});

// The operations that add objects to a view that exists (`addsObjects` of the editing package,
// issue #506), with the inverses that the app-api answers for them: a client sends these as the
// Undo and the Redo of an edit, and a view that is open has to know which of them bring objects
// back. For each kind of edit that adds objects to a view or takes them from it, the edit, its Undo,
// and its Redo are held to what they do to the views that the stored model has. That no other type
// of operation adds objects is held by the round trip of every operation (`round-trip.test.ts`).

import { readFileSync } from 'node:fs';

import { loadArchimateFile, serializeArchimateXml } from '@webarchi/archimate-io';
import { createObject } from '@webarchi/core';
import { addsObjects } from '@webarchi/editing';
import { describe, expect, it } from 'vitest';

import type { AppInstance } from '../src/app-instance.ts';
import type {
  CopySnapshot,
  Operation,
  OperationResult,
  Target,
} from '../src/models/operations-contract.ts';
import {
  addedToViews,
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
/** The "Goal and Principle View" with a group, which holds objects, and an actor in other views. */
const VIEW = '16fe3cf9';
const GROUP = 'ecc8b6ec';
const ACTOR = '1337';
const NOTE = createObject('DiagramModelNote', {
  id: 'id-note',
  bounds: createObject('Bounds', { x: 900, y: 900, width: 120, height: 55 }),
});

const deleteOf = async (app: AppInstance, target: Exclude<Target, { kind: 'model' }>) => ({
  type: 'delete' as const,
  targets: [{ target, expected: await versionOf(app, target) }],
});
/** Whether the edit, its Undo, and its Redo each add objects to a view that exists. */
type Adds = readonly [edit: boolean, undo: boolean, redo: boolean];

describe('the operations that add objects to a view, with their inverses', () => {
  it.each<readonly [string, Adds, (app: AppInstance) => Operation | Promise<Operation>]>([
    [
      'a new object',
      [true, false, true],
      () => ({
        type: 'addComponents',
        components: [{ container: { kind: 'component', id: GROUP }, object: { ...NOTE } }],
      }),
    ],
    [
      'a paste',
      [true, false, true],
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
      'Delete from View',
      [false, true, false],
      (app) => deleteOf(app, { kind: 'component', id: GROUP }),
    ],
    [
      'a delete of an element that views show',
      [false, true, false],
      (app) => deleteOf(app, { kind: 'concept', id: ACTOR }),
    ],
    // Its Undo brings back the reference to it that another view held.
    [
      'a delete of a view that another view refers to',
      [false, true, false],
      (app) => deleteOf(app, { kind: 'view', id: VIEW }),
    ],
    // A whole view, which no view that exists holds.
    [
      'a generated view',
      [false, false, false],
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
      [true, false, true],
      () => ({
        type: 'importModel',
        file: Buffer.from(
          serializeArchimateXml(withChildOfView(archisurance, VIEW, NOTE)),
        ).toString('base64'),
        update: true,
        updateAll: false,
      }),
    ],
  ])('%s', async (_name, adds, edit) => {
    const { app, healthyData } = await operationsApp([['m1', archisurance]]);
    let operation = await edit(app);
    const taken: boolean[] = [];
    const added: boolean[] = [];
    for (const step of ['the edit', 'its Undo', 'its Redo']) {
      const before = objectsOfViews(healthyData);
      const response = await operate(app, operation);
      expect(response.statusCode, `${step}: ${response.body}`).toBe(200);
      taken.push(addsObjects(operation as Parameters<typeof addsObjects>[0]));
      added.push(addedToViews(before, objectsOfViews(healthyData)).length > 0);
      operation = response.json<OperationResult>().inverse;
    }
    expect(added).toEqual(adds);
    // The Undo of an import sets the whole content back, which does not tell what it brings: it is
    // taken for one that adds objects also when it only takes the import's away.
    expect(taken).toEqual(operation.type === 'replaceModel' ? [true, true, true] : adds);
  });
});

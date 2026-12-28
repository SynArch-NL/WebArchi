// The operations that change a relationship (`relationshipsChangedBy` of the editing package, issue #609),
// for which a gesture that goes by relationships waits: each kind that the round trip of every operation
// (`round-trip.test.ts`) does not hold to what it does to the stored model, with the inverses that a client
// sends as its Undo and its Redo.

import { readFileSync } from 'node:fs';

import { loadArchimateFile } from '@webarchi/archimate-io';
import { relationshipsChangedBy } from '@webarchi/editing';
import { describe, expect, it } from 'vitest';

import type { AppInstance } from '../src/app-instance.ts';
import type {
  CopySnapshot,
  Operation,
  OperationResult,
} from '../src/models/operations-contract.ts';
import { operate, operationsApp, relationshipsOf, versionOf } from './operations-app.ts';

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
/** An actor with relationships, and a triggering between two processes. */
const [CLIENT, TRIGGERING] = ['1337', '657'];
/** The triggering's connection in a view, and an object there to move its end to. */
const [CONNECTION, OTHER_END] = ['3798', '3776'];
/** The Layered View, with two of its objects: Client's, and one with a connection to it. */
const [LAYERED, CLIENT_OBJECT, CONNECTED] = ['4056', '4071', '4072'];

const concept = (id: string) => ({ kind: 'concept' as const, id });
const component = (id: string) => ({ kind: 'component' as const, id });
const deleteOf = async (
  app: AppInstance,
  target: ReturnType<typeof concept> | ReturnType<typeof component>,
): Promise<Operation> => ({
  type: 'delete',
  targets: [{ target, expected: await versionOf(app, target) }],
});

describe('the operations that change a relationship, with their inverses', () => {
  it.each<
    readonly [string, changes: boolean, (app: AppInstance) => Operation | Promise<Operation>]
  >([
    ['a delete of a relationship', true, (app) => deleteOf(app, concept(TRIGGERING))],
    ['a delete of an element that has some', true, (app) => deleteOf(app, concept(CLIENT))],
    ['Delete from View', false, (app) => deleteOf(app, component(CLIENT_OBJECT))],
    [
      'a turn',
      true,
      async (app) => ({
        type: 'invertRelationships',
        targets: [
          { target: concept(TRIGGERING), expected: await versionOf(app, concept(TRIGGERING)) },
        ],
      }),
    ],
    [
      'a reconnect',
      true,
      async (app) => ({
        type: 'reconnect',
        target: component(CONNECTION),
        expected: await versionOf(app, component(CONNECTION)),
        end: 'target',
        component: OTHER_END,
      }),
    ],
    [
      'a paste of two objects with their connection, as copies',
      true,
      async (app) => {
        const response = await app.inject({
          method: 'POST',
          url: `/api/models/m1/views/${LAYERED}/snapshot`,
          payload: { components: [CLIENT_OBJECT, CONNECTED] },
        });
        return {
          type: 'paste',
          view: LAYERED,
          snapshot: response.json<CopySnapshot>(),
          offset: { x: 10, y: 10 },
          special: 'duplicate',
        };
      },
    ],
    [
      'an import of a CSV file',
      true,
      () => ({
        type: 'importCsv',
        elements:
          '"ID","Type","Name","Documentation","Specialization"\r\n"csv-a","BusinessActor","A","",""\r\n"csv-b","BusinessActor","B","",""',
        relations:
          '"ID","Type","Name","Documentation","Source","Target","Specialization"\r\n"csv-r","AssociationRelationship","","","csv-a","csv-b",""',
      }),
    ],
  ])('%s', async (_name, changes, edit) => {
    const { app, healthyData } = await operationsApp([['m1', archisurance]]);
    let operation = await edit(app);
    for (const step of ['the edit', 'its Undo', 'its Redo']) {
      const before = relationshipsOf(healthyData);
      const response = await operate(app, operation);
      expect(response.statusCode, `${step}: ${response.body}`).toBe(200);
      expect(relationshipsOf(healthyData).join() !== before.join(), step).toBe(changes);
      const told = relationshipsChangedBy(
        operation as Parameters<typeof relationshipsChangedBy>[0],
      );
      expect(told.length > 0, step).toBe(changes);
      operation = response.json<OperationResult>().inverse;
    }
  });
});

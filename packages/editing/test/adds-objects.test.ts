// Which operations add objects to a view that exists (#476, #506): the view's own edits, and the
// forms in which an Undo or a Redo brings objects back, which the app-api answers as inverses. That
// these are the forms it answers, and that no type of the contract is missing, is held in the
// app-api (`apps/app-api/test/adds-objects.test.ts` and `round-trip.test.ts`).

import type { Operation } from '@webarchi/app-api-client';
import { describe, expect, it } from 'vitest';

import { addsObjects, mayAddObjects } from '../src/adds-objects.ts';

type Restore = Extract<Operation, { type: 'restore' }>;

const inView = { kind: 'view', id: 'v1' } as const;
const inGroup = { kind: 'component', id: 'g1' } as const;
const inFolder = { kind: 'folder', id: 'f1' } as const;
const note = { eClass: 'DiagramModelNote', id: 'n1' };
const connection = { eClass: 'DiagramModelConnection', id: 'c1' };
const shown = { eClass: 'DiagramModelArchimateConnection', id: 'c2' };
const restore = (...objects: Restore['objects']): Restore => ({
  type: 'restore',
  targets: [{ kind: 'component', id: 'n1' }],
  objects,
  targetPositions: {},
});
const rename: Extract<Operation, { type: 'rename' }> = {
  type: 'rename',
  target: { kind: 'concept', id: 'e1' },
  name: 'New',
  expected: 'v',
};
const reparent: Extract<Operation, { type: 'reparentComponents' }> = {
  type: 'reparentComponents',
  moves: [
    {
      target: { kind: 'component', id: 'n1' },
      expected: 'v',
      container: inGroup,
      bounds: { x: 0, y: 0, width: 10, height: 10 },
    },
  ],
};

describe('the objects that an operation adds to a view that exists', () => {
  it.each<readonly [string, Operation, boolean]>([
    [
      'an addComponents of an object',
      { type: 'addComponents', components: [{ container: inView, object: note }] },
      true,
    ],
    [
      'an addComponents of connections alone',
      {
        type: 'addComponents',
        components: [
          { container: inGroup, object: connection },
          { container: inGroup, object: shown },
        ],
      },
      false,
    ],
    ['a restore of an object in a view', restore({ container: inView, object: note }), true],
    ['a restore of an object in an object', restore({ container: inGroup, object: note }), true],
    [
      'a restore of a concept with the object that shows it',
      restore(
        { container: inFolder, object: { eClass: 'BusinessActor', id: 'e1' } },
        { container: inGroup, object: { eClass: 'DiagramModelArchimateObject', id: 'o1' } },
      ),
      true,
    ],
    [
      'a restore of a relationship with its connection',
      restore(
        { container: inFolder, object: { eClass: 'FlowRelationship', id: 'r1' } },
        { container: inGroup, object: shown },
      ),
      false,
    ],
    [
      'a restore of a whole view, which is not open',
      restore({
        container: inFolder,
        object: { eClass: 'ArchimateDiagramModel', id: 'v2', children: [note] },
      }),
      false,
    ],
    [
      'a compound that restores a group and nests its children in it again',
      { type: 'compound', operations: [restore({ container: inView, object: note }), reparent] },
      true,
    ],
    [
      'a compound of a rename and a nesting',
      { type: 'compound', operations: [rename, reparent] },
      false,
    ],
    ['a rename', rename, false],
    ['a nesting', reparent, false],
    [
      'an import into the model',
      { type: 'importModel', file: '', update: true, updateAll: false },
      true,
    ],
  ])('%s: %s', (_name, operation, adds) => {
    expect(addsObjects(operation)).toBe(adds);
  });

  it.each<readonly [string, readonly string[], boolean]>([
    ['a paste', ['paste'], true],
    ['an undo of a delete', ['restore'], true],
    ['a compound with a new object', ['createElement', 'addComponents'], true],
    ['an import', ['importModel'], true],
    ['the undo of an import', ['replaceModel'], true],
    ['a type that this client does not know', ['rename', 'fromANewerAppApi'], true],
    ['an operation without its types', [], true],
    ['a move', ['setBounds'], false],
    ['a delete and a rename', ['delete', 'rename'], false],
    ['a generated view', ['generateView'], false],
  ])("another tab's operation, by its types: %s", (_name, types, may) => {
    expect(mayAddObjects(types)).toBe(may);
  });
});

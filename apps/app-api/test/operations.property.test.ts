// A property of the operations (ADR-0014): any sequence of operations, undone by their inverses in
// reverse order, leaves the stored model as it was. Operations that a rule refuses (a move into
// another top-level folder, a property beyond the list, an object that an earlier operation
// deleted) are left out of the sequence, as a client would not send them. The test counts the
// operations that were accepted (#325): a run in which everything is refused would show nothing.
// The same property over the view operations and more types, with a count per type, is in
// operations-undo.property.test.ts.

import { readFileSync } from 'node:fs';

import { loadArchimateFile } from '@webarchi/archimate-io';
import { RDF_TERMS, visitModel, type ModelObject } from '@webarchi/core';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import type { AppInstance } from '../src/app-instance.ts';
import type {
  ConceptTarget,
  Operation,
  OperationResult,
  SingleOperation,
} from '../src/models/operations-contract.ts';
import type { MemoryHealthyData } from '@webarchi/healthydata-client/testing';
import { operate, operationsApp, versionOf } from './operations-app.ts';

const ARCHISURANCE = new URL(
  '../../../archi-master/tests/com.archimatetool.testsupport/testdata/models/Archisurance.archimate',
  import.meta.url,
);
const archisurance = loadArchimateFile(new Uint8Array(readFileSync(ARCHISURANCE))).model;

/** Elements, views, and the folders of the business layer, as pools to pick from. */
const elements: ConceptTarget[] = [];
const views: string[] = [];
const businessFolders: string[] = [];
visitModel(archisurance, (object: ModelObject, parent) => {
  const id = (object as unknown as { id?: string }).id ?? '';
  if (['BusinessActor', 'BusinessRole', 'BusinessProcess'].includes(object.eClass)) {
    elements.push({ kind: 'concept', id });
  } else if (object.eClass === 'ArchimateDiagramModel' && views.length < 3) {
    views.push(id);
  } else if (object.eClass === 'Folder') {
    const values = object as unknown as { type?: string };
    const parentId = (parent as { id?: string } | undefined)?.id;
    if (
      values.type === 'business' ||
      (parentId !== undefined && businessFolders.includes(parentId))
    ) {
      businessFolders.push(id);
    }
  }
});
const pool = elements.slice(0, 8);

const LAST_CHANGE: readonly string[] = [
  RDF_TERMS.lastChangedBy,
  RDF_TERMS.lastChangedAt,
  RDF_TERMS.lastOperation,
];

/** The stored triples of the mapping, without their IDs and the model's last change. */
function stateOf(healthyData: MemoryHealthyData): string[] {
  return healthyData
    .stored()
    .filter(({ triple }) => !LAST_CHANGE.includes(triple.predicate))
    .map(({ triple }) =>
      JSON.stringify([
        triple.subject,
        triple.predicate,
        triple.object.termType,
        triple.object.value,
        triple.object.termType === 'literal' ? triple.object.datatype : null,
      ]),
    )
    .sort();
}

const text = fc.stringMatching(/^[A-Za-z0-9 ]{0,12}$/);
const element = fc.integer({ min: 0, max: pool.length - 1 });

/** A step of a sequence: the operation it becomes, built against the current versions. */
type Step = (app: AppInstance, index: number) => Promise<Operation>;

const target = (index: number) => pool[index] ?? { kind: 'concept', id: '' };
/** The version read just before, or none for an object that an earlier operation deleted. */
const expected = (app: AppInstance, index: number) =>
  versionOf(app, target(index)).catch(() => 'deleted');

const rename = fc.tuple(element, text).map(([at, name]): Step => async (app) => ({
  type: 'rename',
  target: target(at),
  name,
  expected: await expected(app, at),
}));
const document = fc.tuple(element, text).map(([at, documentation]): Step => async (app) => ({
  type: 'setDocumentation',
  target: target(at),
  documentation,
  expected: await expected(app, at),
}));
const addProperty = fc.tuple(element, text, text).map(([at, key, value]): Step => async (app) => ({
  type: 'addProperty',
  target: target(at),
  key,
  value,
  expected: await expected(app, at),
}));
const removeProperty = fc
  .tuple(element, fc.integer({ min: 0, max: 2 }))
  .map(([at, index]): Step => async (app) => ({
    type: 'removeProperty',
    target: target(at),
    index,
    expected: await expected(app, at),
  }));
const move = fc
  .tuple(element, fc.integer({ min: 0, max: Math.max(0, businessFolders.length - 1) }))
  .map(([at, folder]): Step => async (app) => ({
    type: 'move',
    moves: [
      {
        target: target(at),
        expected: await expected(app, at),
        folder: businessFolders[folder] ?? '',
      },
    ],
  }));
const create = fc.constantFrom('BusinessActor', 'BusinessRole', 'BusinessEvent').map(
  (elementType): Step =>
    (_app, index) =>
      Promise.resolve({
        type: 'createElement',
        folder: businessFolders[0] ?? '',
        elementType,
        id: `id-created-${String(index)}`,
      }),
);
const relate = fc.tuple(element, element).map(
  ([from, to]): Step =>
    () =>
      Promise.resolve({
        type: 'createRelationship',
        relationshipType: 'AssociationRelationship',
        source: target(from).id,
        target: target(to).id,
      }),
);
const remove = element.map((at): Step => async (app) => ({
  type: 'delete',
  targets: [{ target: target(at), expected: await expected(app, at) }],
}));
const duplicate = fc.constantFrom(...views).map(
  (view): Step =>
    () =>
      Promise.resolve({ type: 'duplicate', targets: [{ target: { kind: 'view', id: view } }] }),
);
const compound = fc.tuple(rename, document).map(([first, second]): Step => async (app, index) => ({
  type: 'compound',
  operations: [
    (await first(app, index)) as SingleOperation,
    (await second(app, index)) as SingleOperation,
  ],
}));

const steps = fc.array(
  fc.oneof(
    rename,
    document,
    addProperty,
    removeProperty,
    move,
    create,
    relate,
    remove,
    duplicate,
    compound,
  ),
  { minLength: 1, maxLength: 6 },
);

describe('operations and their inverses', () => {
  it('leave the stored model as it was after any sequence and its inverses in reverse order', async () => {
    expect(pool.length).toBeGreaterThan(4);
    expect(businessFolders.length).toBeGreaterThan(1);
    let accepted = 0;
    let refused = 0;
    await fc.assert(
      fc.asyncProperty(steps, async (sequence) => {
        const { app, healthyData } = await operationsApp([['m1', archisurance]]);
        const before = stateOf(healthyData);
        const inverses: Operation[] = [];
        let refusedHere = 0;
        for (const [index, step] of sequence.entries()) {
          const response = await operate(app, await step(app, index));
          if (response.statusCode === 200) {
            inverses.unshift(response.json<OperationResult>().inverse);
          } else {
            refusedHere += 1;
            // A refused operation changes nothing and is no part of the sequence.
            expect(response.statusCode).toBeGreaterThanOrEqual(400);
            expect(response.statusCode).toBeLessThan(500);
          }
        }
        for (const inverse of inverses) {
          const response = await operate(app, inverse);
          expect(response.statusCode, JSON.stringify(response.json())).toBe(200);
        }
        // The triples that differ, so that a failure names them.
        const after = stateOf(healthyData);
        const added = after.filter((item) => !before.includes(item));
        const lost = before.filter((item) => !after.includes(item));
        expect({ added, lost }).toEqual({ added: [], lost: [] });
        accepted += inverses.length;
        refused += refusedHere;
      }),
      { numRuns: 20 },
    );
    // At least one accepted operation per sequence on average, and more accepted than refused.
    expect(accepted).toBeGreaterThanOrEqual(20);
    expect(accepted).toBeGreaterThan(refused);
  }, 180_000);
});

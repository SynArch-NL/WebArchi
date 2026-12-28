// Which operations change a relationship, and of which concepts (#609): the edits that a gesture that goes
// by relationships waits for. That the operations and the inverses that the app-api answers do so to a
// stored model is held there (`changes-relationships.test.ts`).

import type { Operation } from '@webarchi/app-api-client';
import { describe, expect, it } from 'vitest';

import {
  changesOneOf,
  relationshipsChangedBy,
  type ChangedRelationships,
} from '../src/changes-relationships.ts';
import { READS_OF } from '../src/reads-of.ts';

const operationOf = (type: string, fields: Readonly<Record<string, unknown>> = {}) =>
  ({ type, ...fields }) as unknown as Operation;
const deleteOf = (kind: string) => operationOf('delete', { targets: [{ target: { kind } }] });
const restoreOf = (eClass: string) => operationOf('restore', { objects: [{ object: { eClass } }] });
const endsOf = (...relationships: object[]) =>
  operationOf('setConnectionEnds', { relationships, connections: [{}] });
const create = (source: string, target: string) =>
  operationOf('createRelationship', { source, target });
const compound = (...operations: Operation[]) => operationOf('compound', { operations });

/** The types whose operations change one, or may without telling it. */
const ALWAYS = [
  'reconnect',
  'invertRelationships',
  'paste',
  'changeId',
  'importModel',
  'importCsv',
  'replaceModel',
];
/** The types whose operations tell it. */
const TOLD = ['createRelationship', 'setConnectionEnds', 'delete', 'restore'];

describe('the relationships that an operation can change', () => {
  it.each<readonly [string, Operation, ChangedRelationships]>([
    ['a new relationship: that between its ends', create('e1', 'e2'), [['e1', 'e2']]],
    ['a delete of a concept', deleteOf('concept'), 'any'],
    ['a delete of a folder', deleteOf('folder'), 'any'],
    ['a delete of a component', deleteOf('component'), []],
    ['a restore of a relationship', restoreOf('FlowRelationship'), 'any'],
    ['a restore of a folder', restoreOf('Folder'), 'any'],
    ['a restore of an element', restoreOf('BusinessActor'), []],
    ['an Undo of a reconnect of a relationship', endsOf({}), 'any'],
    ['an Undo of a reconnect of a plain connection', endsOf(), []],
    [
      'a nesting with new ones',
      compound(create('e1', 'e2'), create('e1', 'e3')),
      [
        ['e1', 'e2'],
        ['e1', 'e3'],
      ],
    ],
    ['a new one and a delete', compound(create('e1', 'e2'), deleteOf('concept')), 'any'],
  ])('%s', (_name, operation, changed) => {
    expect(relationshipsChangedBy(operation)).toEqual(changed);
  });

  it.each(Object.keys(READS_OF).filter((type) => !TOLD.includes(type)))(
    'has a decision for %s, which does not depend on the operation',
    (type) => {
      expect(relationshipsChangedBy(operationOf(type))).toEqual(ALWAYS.includes(type) ? 'any' : []);
    },
  );

  it.each<readonly [string, ...Parameters<typeof changesOneOf>, boolean]>([
    ['one between two of the concepts', [['e1', 'e2']], ['e2', 'e1'], [], true],
    ['one between a concept and another at hand', [['e1', 'r1']], ['e1', 'e2'], ['r1'], true],
    ['one that has a single end at hand', [['e1', 'e2']], ['e1', 'e3'], [], false],
    ['one between two others at hand', [['r1', 'r2']], ['e1'], ['r1', 'r2'], false],
    ['one with any other end, when all count', [['e1', 'e2']], ['e2'], undefined, true],
    ['one between two others, when all count', [['e1', 'e2']], ['e3'], undefined, false],
    ['one that is not told', 'any', ['e1'], [], true],
    ['none', [], ['e1'], undefined, false],
  ])('%s', (_name, changed, conceptIds, others, counts) => {
    expect(changesOneOf(changed, conceptIds, others)).toBe(counts);
  });
});

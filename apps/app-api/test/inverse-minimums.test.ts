// An operation takes no fewer items in a list than the inverse that it fills from that list
// (#361): the route checks the inverse against the operations contract before it writes anything,
// so an operation that the contract takes with a shorter list than its inverse's would pass the
// request's check and fail its inverse's, as an internal error (500) where the request should
// have been refused (400 InvalidRequest). A restore without targets did that: its inverse is a
// delete, which takes one target at least.
//
// The table below names, for every list of every operation, the lists of its inverse that the
// app-api fills from it (the builders: those of `apps/app-api/src/models/operations.ts`, the parts
// in `editor/parts/` beside it, and `model-import.ts` for replaceModel). A new list in an operation
// fails here until the table knows it. Where the inverse's list is stricter on purpose, the builder
// keeps it from being short, and the table says how.

import { describe, expect, it } from 'vitest';

import { CompoundOperation, SingleOperation } from '../src/models/operations-contract.ts';

interface Schema {
  readonly type?: string;
  readonly const?: unknown;
  readonly anyOf?: readonly Schema[];
  readonly properties?: Readonly<Record<string, Schema>>;
  readonly patternProperties?: Readonly<Record<string, Schema>>;
  readonly additionalProperties?: Schema | boolean;
  readonly items?: Schema;
  readonly minItems?: number;
}

interface Fill {
  /** The lists of the inverse, as `<type>.<path>`, that the app-api fills from this list. */
  readonly fills: readonly string[];
  /**
   * Why the inverse's lists are never shorter than they take, although this list may be: the
   * builder's own guard. Without it, this list takes at least as many items as each of them.
   */
  readonly guard?: string;
}

const FILLS: Readonly<Record<string, Fill>> = {
  'delete.targets': { fills: ['restore.targets', 'restore.objects'] },
  'restore.targets': { fills: ['delete.targets'] },
  'restore.objects': { fills: [] },
  'duplicate.targets': { fills: ['delete.targets'] },
  'setProperties.properties': { fills: ['setProperties.properties'] },
  'move.moves': { fills: ['move.moves'] },
  'addComponents.components': { fills: ['delete.targets'] },
  'setBounds.changes': { fills: ['setBounds.changes'] },
  'reparentComponents.moves': { fills: ['reparentComponents.moves'] },
  'reorderComponents.changes': { fills: ['reorderComponents.changes'] },
  'setBendpoints.changes': { fills: ['setBendpoints.changes'] },
  'setBendpoints.changes[].bendpoints': { fills: ['setBendpoints.changes[].bendpoints'] },
  'invertRelationships.targets': {
    fills: ['setConnectionEnds.relationships', 'setConnectionEnds.connections'],
  },
  'setConnectionEnds.relationships': { fills: ['setConnectionEnds.relationships'] },
  'setConnectionEnds.connections': { fills: ['setConnectionEnds.connections'] },
  'setConnectionEnds.connections[].bendpoints': {
    fills: ['setConnectionEnds.connections[].bendpoints'],
  },
  'setArmSettings.settings.newRelationsTypes': {
    fills: ['setArmSettings.settings.newRelationsTypes'],
  },
  'setArmSettings.settings.newReverseRelationsTypes': {
    fills: ['setArmSettings.settings.newReverseRelationsTypes'],
  },
  'setArmSettings.settings.hiddenRelationsTypes': {
    fills: ['setArmSettings.settings.hiddenRelationsTypes'],
  },
  // A paste's inverse is a compound of the delete of the components that its addComponents step
  // adds and, when it copies concepts, the delete of the concepts that its restore step adds.
  ...Object.fromEntries(
    ['objects', 'connections'].map((list) => [
      `paste.snapshot.${list}`,
      {
        fills: ['delete.targets', 'compound.operations'],
        guard:
          'a snapshot without a top-level object that the view can take is refused (400 ' +
          'NotApplicable, canPaste; a connection comes only with its ends), so the ' +
          'addComponents step, and the delete of its inverse, hold a component at least ' +
          '(paste.test.ts, "refuses a paste that would add nothing")',
      },
    ]),
  ),
  'paste.snapshot.concepts': {
    fills: ['delete.targets'],
    guard: 'the restore step of the copied concepts runs only when the paste copies some',
  },
  'paste.snapshot.profiles': { fills: [] },
  'generateView.elements': { fills: [] },
  'createProfile.features': { fills: [] },
  'createProfile.concepts': { fills: [] },
  ...Object.fromEntries(
    ['renames', 'deletes'].map((list) => [
      `changePropertyKeys.${list}`,
      {
        fills: ['setPropertyLists.lists'],
        guard:
          'a change of keys that changes no list answers a changePropertyKeys without renames ' +
          'or deletes as its inverse, not a setPropertyLists',
      },
    ]),
  ),
  'setPropertyLists.lists': { fills: ['setPropertyLists.lists'] },
  'setPropertyLists.lists[].properties': { fills: ['setPropertyLists.lists[].properties'] },
  'replaceModel.images.add': { fills: ['replaceModel.images.add', 'replaceModel.images.remove'] },
  'replaceModel.images.remove': { fills: ['replaceModel.images.add'] },
  'compound.operations': { fills: ['compound.operations'] },
};

const typeOf = (schema: Schema): string => {
  const type = schema.properties?.type?.const;
  if (typeof type !== 'string') {
    throw new Error('An operation of the contract has no type');
  }
  return type;
};

/**
 * Every list of a schema by its path, with the fewest items it takes. The operations that a
 * compound holds are those of the contract, each with lists of its own: the walk stops there.
 */
function listsOf(schema: Schema, path: string, stop: Schema): [string, number][] {
  if (schema === stop) {
    return [];
  }
  const found: [string, number][] = [];
  if (schema.type === 'array') {
    found.push([path, schema.minItems ?? 0]);
    if (schema.items !== undefined) {
      found.push(...listsOf(schema.items, `${path}[]`, stop));
    }
  }
  for (const alternative of schema.anyOf ?? []) {
    found.push(...listsOf(alternative, path, stop));
  }
  for (const [name, property] of Object.entries(schema.properties ?? {})) {
    found.push(...listsOf(property, `${path}.${name}`, stop));
  }
  for (const property of [
    ...Object.values(schema.patternProperties ?? {}),
    ...(typeof schema.additionalProperties === 'object' ? [schema.additionalProperties] : []),
  ]) {
    found.push(...listsOf(property, `${path}{}`, stop));
  }
  return found;
}

const operations = [
  ...(SingleOperation.anyOf as unknown as readonly Schema[]),
  CompoundOperation as unknown as Schema,
];
const stop = SingleOperation as unknown as Schema;
const minimums = new Map(operations.flatMap((schema) => listsOf(schema, typeOf(schema), stop)));

describe('the lists of an operation and of its inverse', () => {
  it('names every list of every operation, and no other', () => {
    expect([...minimums.keys()].filter((list) => !(list in FILLS))).toEqual([]);
    expect(Object.keys(FILLS).filter((list) => !minimums.has(list))).toEqual([]);
    const inverses = Object.values(FILLS).flatMap(({ fills }) => fills);
    expect(inverses.filter((list) => !minimums.has(list))).toEqual([]);
  });

  it('takes no fewer items in a list than the lists of the inverse that it fills', () => {
    const shorter = Object.entries(FILLS).flatMap(([list, { fills, guard }]) =>
      guard === undefined
        ? fills
            .filter((inverse) => (minimums.get(list) ?? 0) < (minimums.get(inverse) ?? 0))
            .map((inverse) => {
              const [own, theirs] = [minimums.get(list), minimums.get(inverse)].map(String);
              return `${list} takes ${own}, ${inverse} ${theirs}`;
            })
        : [],
    );
    expect(shorter).toEqual([]);
  });

  it('keeps a guard only where the inverse is stricter', () => {
    const needless = Object.entries(FILLS)
      .filter(
        ([list, { fills, guard }]) =>
          guard !== undefined &&
          fills.every((inverse) => (minimums.get(list) ?? 0) >= (minimums.get(inverse) ?? 0)),
      )
      .map(([list]) => list);
    expect(needless).toEqual([]);
  });
});

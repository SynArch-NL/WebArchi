// The keys of user properties, as Archi's UserPropertiesManagerDialog lists and changes them (Archi
// has no tests of it), and Java's string comparisons that its lists use.

import { describe, expect, it } from 'vitest';

import {
  changesPropertyKeys,
  compareToIgnoreCase,
  createModel,
  createObject,
  equalsIgnoreCase,
  javaTrim,
  propertyKeyUsage,
  withChangedKeys,
  type ArchimateModel,
  type Property,
} from '../src/index.ts';

const property = (key: string, value = ''): Property => createObject('Property', { key, value });

function model(): ArchimateModel {
  const empty = createModel('Keys');
  const view = {
    ...createObject('ArchimateDiagramModel', { id: 'view', name: 'View' }),
    properties: [property('owner', 'v')],
    children: [
      {
        ...createObject('DiagramModelGroup', { id: 'group', name: 'Group' }),
        properties: [property('Owner'), property('status')],
      },
    ],
  };
  return {
    ...empty,
    properties: [property('owner', 'model')],
    metadata: createObject('Metadata', { entries: [property('schema'), property('owner')] }),
    folders: empty.folders.map((folder) =>
      folder.type === 'business'
        ? {
            ...folder,
            properties: [property('')],
            elements: [
              {
                ...createObject('BusinessActor', { id: 'a', name: 'A' }),
                properties: [property('owner', 'x'), property('owner', 'y'), property('Status')],
              },
            ],
          }
        : folder.type === 'diagrams'
          ? { ...folder, elements: [view] }
          : folder,
    ),
  };
}

describe('the keys of user properties', () => {
  it('counts every user property under its exact key, the empty key too, sorted without case', () => {
    expect(propertyKeyUsage(model())).toEqual([
      { key: '', count: 1 },
      { key: 'Owner', count: 1 },
      { key: 'owner', count: 4 },
      { key: 'Status', count: 1 },
      { key: 'status', count: 1 },
    ]);
  });

  it("leaves out the model's metadata entries", () => {
    expect(propertyKeyUsage(model()).some(({ key }) => key === 'schema')).toBe(false);
  });

  it('is empty for a model without properties', () => {
    expect(propertyKeyUsage(createModel('Empty'))).toEqual([]);
  });
});

describe('a change of keys', () => {
  const list = [property('a', '1'), property('b', '2'), property('a', '3'), property('c', '4')];

  it('renames every property of a key', () => {
    expect(withChangedKeys(list, { renames: new Map([['a', 'x']]), deletes: new Set() })).toEqual([
      property('x', '1'),
      property('b', '2'),
      property('x', '3'),
      property('c', '4'),
    ]);
  });

  it('deletes every property of a key, keeping the order of the rest', () => {
    expect(withChangedKeys(list, { renames: new Map(), deletes: new Set(['a']) })).toEqual([
      property('b', '2'),
      property('c', '4'),
    ]);
  });

  it('decides each property by the key it had, so that two keys swap', () => {
    expect(
      withChangedKeys(list, {
        renames: new Map([
          ['a', 'b'],
          ['b', 'a'],
        ]),
        deletes: new Set(['c']),
      }),
    ).toEqual([property('b', '1'), property('a', '2'), property('b', '3')]);
  });

  it('merges a key renamed to one that exists', () => {
    expect(withChangedKeys(list, { renames: new Map([['c', 'b']]), deletes: new Set() })).toEqual([
      property('a', '1'),
      property('b', '2'),
      property('a', '3'),
      property('b', '4'),
    ]);
  });

  it('leaves a list without the keys as it is', () => {
    const change = { renames: new Map([['z', 'y']]), deletes: new Set(['w']) };
    expect(withChangedKeys(list, change)).toBeUndefined();
    expect(withChangedKeys(list, { renames: new Map([['a', 'a']]), deletes: new Set() })).toBe(
      undefined,
    );
  });

  it('knows whether it changes anything', () => {
    expect(changesPropertyKeys({ renames: new Map(), deletes: new Set() })).toBe(false);
    expect(changesPropertyKeys({ renames: new Map([['a', 'a']]), deletes: new Set() })).toBe(false);
    expect(changesPropertyKeys({ renames: new Map([['a', 'A']]), deletes: new Set() })).toBe(true);
    expect(changesPropertyKeys({ renames: new Map(), deletes: new Set(['a']) })).toBe(true);
  });
});

describe("Java's comparisons of strings", () => {
  it('trims the characters up to the space', () => {
    expect(javaTrim('\t a b \u0000')).toBe('a b');
    expect(javaTrim(' a ')).toBe(' a ');
  });

  it('compares without case per UTF-16 unit', () => {
    expect(compareToIgnoreCase('abc', 'ABC')).toBe(0);
    expect(compareToIgnoreCase('a', 'B')).toBeLessThan(0);
    expect(compareToIgnoreCase('_', 'a')).toBeLessThan(0);
    expect(compareToIgnoreCase('ab', 'a')).toBe(1);
    expect(equalsIgnoreCase('Straße', 'STRAßE')).toBe(true);
    expect(equalsIgnoreCase('Straße', 'STRASSE')).toBe(false);
    // Java maps İ to i in lower case, by its simple mapping.
    expect(equalsIgnoreCase('İ', 'i')).toBe(true);
    expect(equalsIgnoreCase('ı', 'I')).toBe(true);
  });
});

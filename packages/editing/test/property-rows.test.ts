// The rows and the operations of the properties table (property-rows.ts), as Archi's
// UserPropertiesSection lists and edits user properties.

import { describe, expect, it } from 'vitest';

import {
  addKeys,
  addRow,
  linkOf,
  moveRows,
  propertyRows,
  removeRows,
  setRow,
  sortRows,
  type Owner,
} from '../src/property-rows.ts';

const owner = (id: string, properties: [string, string][]): Owner => ({
  target: { kind: 'concept', id },
  version: `v-${id}`,
  properties: properties.map(([key, value]) => ({ key, value })),
});

const a = owner('a', [
  ['colour', 'red'],
  ['size', 'large'],
  ['colour', 'blue'],
  ['owner', 'Ann'],
]);
const b = owner('b', [
  ['owner', 'Bob'],
  ['colour', 'red'],
]);

describe('the rows of the properties table', () => {
  it('shows the properties of one object in order, repeated keys included', () => {
    expect(propertyRows([a]).map((row) => [row.key, row.value, row.indexes])).toEqual([
      ['colour', 'red', [0]],
      ['size', 'large', [1]],
      ['colour', 'blue', [2]],
      ['owner', 'Ann', [3]],
    ]);
  });

  it('shows the keys that several objects all have, with "(multiple values)" where they differ', () => {
    expect(propertyRows([a, b]).map((row) => [row.key, row.value, row.indexes])).toEqual([
      ['colour', 'red', [0, 1]],
      ['owner', undefined, [3, 0]],
    ]);
    expect(propertyRows([])).toEqual([]);
  });
});

describe('the edits of the properties table', () => {
  const [colour, owners] = propertyRows([a, b]);
  if (colour === undefined || owners === undefined) {
    throw new Error('The rows are missing');
  }

  it('sets a key or value of one row on every object, also where it was that when it was read', () => {
    const [, size] = propertyRows([a]);
    expect(setRow([a], size ?? colour, { value: 'small' })).toEqual({
      type: 'setProperty',
      target: { kind: 'concept', id: 'a' },
      index: 1,
      value: 'small',
      expected: 'v-a',
    });
    // An own edit that waits may give the first another one, which this one then sets back (#570).
    expect(setRow([a, b], owners, { value: 'Ann' })).toEqual({
      type: 'compound',
      operations: [
        { type: 'setProperty', target: a.target, index: 3, value: 'Ann', expected: 'v-a' },
        { type: 'setProperty', target: b.target, index: 0, value: 'Ann', expected: 'v-b' },
      ],
    });
    expect(setRow([a, b], colour, { key: 'hue' })).toEqual({
      type: 'compound',
      operations: [
        { type: 'setProperty', target: a.target, index: 0, key: 'hue', expected: 'v-a' },
        { type: 'setProperty', target: b.target, index: 1, key: 'hue', expected: 'v-b' },
      ],
    });
    // An object that left since the row was shown gets nothing.
    expect(setRow([a, { ...b, properties: [] }], colour, { key: 'hue' })).toMatchObject({
      type: 'setProperty',
      target: a.target,
    });
  });

  it('adds after the selected row of one object, or at the end of every object', () => {
    const [, size] = propertyRows([a]);
    expect(addRow([a], size)).toMatchObject({ type: 'addProperty', index: 2, key: '', value: '' });
    expect(addRow([a])).not.toHaveProperty('index');
    expect(addRow([a, b])).toMatchObject({
      type: 'compound',
      operations: [
        { type: 'addProperty', target: a.target },
        { type: 'addProperty', target: b.target },
      ],
    });
  });

  it('removes one row by its place, and several rows as the list without them', () => {
    const rows = propertyRows([a]);
    expect(removeRows([a], [rows[1] ?? colour])).toEqual({
      type: 'removeProperty',
      target: a.target,
      index: 1,
      expected: 'v-a',
    });
    expect(removeRows([a], [rows[0] ?? colour, rows[3] ?? colour])).toEqual({
      type: 'setProperties',
      target: a.target,
      properties: [
        { key: 'size', value: 'large' },
        { key: 'colour', value: 'blue' },
      ],
      expected: 'v-a',
    });
    expect(removeRows([a, b], [colour])).toMatchObject({
      type: 'compound',
      operations: [
        { type: 'removeProperty', target: a.target, index: 0 },
        { type: 'removeProperty', target: b.target, index: 1 },
      ],
    });
    expect(removeRows([a], [])).toBeUndefined();
  });

  it('moves one row with moveProperty and several with their new order', () => {
    const rows = propertyRows([a]);
    // The last row before the first.
    expect(moveRows(a, [rows[3] ?? colour], 0)).toEqual({
      type: 'moveProperty',
      target: a.target,
      from: 3,
      to: 0,
      expected: 'v-a',
    });
    // The first row to the end.
    expect(moveRows(a, [rows[0] ?? colour], 4)).toMatchObject({ from: 0, to: 3 });
    // Onto itself, or just after itself: nothing.
    expect(moveRows(a, [rows[1] ?? colour], 1)).toBeUndefined();
    expect(moveRows(a, [rows[1] ?? colour], 2)).toBeUndefined();
    expect(moveRows(a, [rows[0] ?? colour, rows[2] ?? colour], 4)).toEqual({
      type: 'setProperties',
      target: a.target,
      properties: [
        { key: 'size', value: 'large' },
        { key: 'owner', value: 'Ann' },
        { key: 'colour', value: 'red' },
        { key: 'colour', value: 'blue' },
      ],
      expected: 'v-a',
    });
  });

  it('sorts by key unless the list is in order already', () => {
    expect(sortRows(a)).toEqual({ type: 'sortProperties', target: a.target, expected: 'v-a' });
    expect(
      sortRows(
        owner('c', [
          ['alpha', '1'],
          ['Beta', '2'],
          ['gamma', '3'],
        ]),
      ),
    ).toBeUndefined();
    expect(sortRows(owner('d', [['only', '1']]))).toBeUndefined();
  });

  it('adds the chosen keys with empty values, or only the ones an object has not', () => {
    expect(addKeys([a], ['owner', 'status'], false)).toMatchObject({
      type: 'setProperties',
      properties: [...a.properties, { key: 'owner', value: '' }, { key: 'status', value: '' }],
    });
    expect(addKeys([a, b], ['size', 'status'], true)).toEqual({
      type: 'compound',
      operations: [
        {
          type: 'setProperties',
          target: a.target,
          properties: [...a.properties, { key: 'status', value: '' }],
          expected: 'v-a',
        },
        {
          type: 'setProperties',
          target: b.target,
          properties: [...b.properties, { key: 'size', value: '' }, { key: 'status', value: '' }],
          expected: 'v-b',
        },
      ],
    });
    expect(addKeys([a], ['colour'], true)).toBeUndefined();
  });

  it('finds the link in a value, as Archi shows its icon, for links a browser opens', () => {
    expect(linkOf('See https://www.archimatetool.com/ for more')).toBe(
      'https://www.archimatetool.com/',
    );
    expect(linkOf('http://example.org/a?b=c#d')).toBe('http://example.org/a?b=c#d');
    expect(linkOf('file:///C:/model.archimate')).toBeUndefined();
    expect(linkOf('javascript:alert(1)')).toBeUndefined();
    expect(linkOf('no link')).toBeUndefined();
  });
});

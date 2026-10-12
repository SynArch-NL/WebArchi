// The user properties of the selection as Archi's UserPropertiesSection shows and edits them
// (archi-master/com.archimatetool.editor/src/com/archimatetool/editor/propertysections/
// UserPropertiesSection.java):
// - one object shows its properties in order, keys may repeat;
// - several objects show the keys that all of them have, in the order of the first, with the
//   value when all agree and "(multiple values)" when not; an edit of a row changes the first
//   property with that key of each object;
// - New inserts after the selected row, or at the end ("New Property"); for several objects at
//   the end of each;
// - New Multiple... adds the chosen keys with empty values ("Add Properties"), or only the keys
//   that an object does not have yet ("Add Unique");
// - Remove removes the selected rows ("Remove Properties");
// - dragging moves rows ("Move Property", "Move Properties") and the Name header sorts them by
//   key ("Sort Properties"), for one object only.
// One row of one object is one operation of its own; several rows of one object are one
// setProperties, as a compound cannot change one object twice (ADR-0014).

import type { Operation } from '@webarchi/app-api-client';

import type { Target } from '../../editing/targets.ts';

export interface KeyValue {
  readonly key: string;
  readonly value: string;
}

/** An object whose properties the table shows: its target, version as read, and properties. */
export interface Owner {
  readonly target: Target;
  readonly version: string;
  readonly properties: readonly KeyValue[];
}

/** A row of the table. */
export interface PropertyRow {
  readonly key: string;
  /** The value, or nothing when the objects have different values ("(multiple values)"). */
  readonly value: string | undefined;
  /** Per owner, the place of the property that the row shows. */
  readonly indexes: readonly number[];
}

/** The rows of the table for the owners, as Archi lists them. */
export function propertyRows(owners: readonly Owner[]): PropertyRow[] {
  const [first, ...others] = owners;
  if (first === undefined) {
    return [];
  }
  if (others.length === 0) {
    return first.properties.map((property, index) => ({
      key: property.key,
      value: property.value,
      indexes: [index],
    }));
  }
  const rows: PropertyRow[] = [];
  const seen = new Set<string>();
  first.properties.forEach((property, index) => {
    if (seen.has(property.key)) {
      return;
    }
    seen.add(property.key);
    const indexes = [index];
    let same = true;
    for (const owner of others) {
      const at = owner.properties.findIndex((each) => each.key === property.key);
      if (at < 0) {
        return;
      }
      indexes.push(at);
      same &&= owner.properties[at]?.value === property.value;
    }
    rows.push({ key: property.key, value: same ? property.value : undefined, indexes });
  });
  return rows;
}

type SingleOperation = Extract<Operation, { type: 'compound' }>['operations'][number];

/** One operation, or a compound of several, or nothing. */
function together(operations: readonly SingleOperation[]): Operation | undefined {
  const [only] = operations;
  if (operations.length <= 1) {
    return only;
  }
  return { type: 'compound', operations: [...operations] };
}

/** Sets the key or the value of a row on every owner. */
export function setRow(
  owners: readonly Owner[],
  row: PropertyRow,
  change: { readonly key: string } | { readonly value: string },
): Operation | undefined {
  return together(
    owners.flatMap((owner, at) => {
      const index = row.indexes[at];
      const current = index === undefined ? undefined : owner.properties[index];
      if (index === undefined || current === undefined) {
        return [];
      }
      const unchanged =
        'key' in change ? current.key === change.key : current.value === change.value;
      return unchanged
        ? []
        : [
            {
              type: 'setProperty',
              target: owner.target,
              index,
              ...change,
              expected: owner.version,
            },
          ];
    }),
  );
}

/** Adds an empty property after a row of one owner, or at the end of every owner. */
export function addRow(owners: readonly Owner[], after?: PropertyRow): Operation | undefined {
  const [only] = owners;
  const index = after?.indexes[0];
  if (owners.length === 1 && only !== undefined && index !== undefined) {
    return {
      type: 'addProperty',
      target: only.target,
      index: index + 1,
      key: '',
      value: '',
      expected: only.version,
    };
  }
  return together(
    owners.map((owner) => ({
      type: 'addProperty',
      target: owner.target,
      key: '',
      value: '',
      expected: owner.version,
    })),
  );
}

/** Removes rows from every owner: one row by its place, several by the list without them. */
export function removeRows(
  owners: readonly Owner[],
  rows: readonly PropertyRow[],
): Operation | undefined {
  if (rows.length === 0) {
    return undefined;
  }
  return together(
    owners.map((owner, at) => {
      const removed = new Set(rows.map((row) => row.indexes[at]));
      const [only] = rows;
      const index = only?.indexes[at];
      if (rows.length === 1 && index !== undefined) {
        return { type: 'removeProperty', target: owner.target, index, expected: owner.version };
      }
      return {
        type: 'setProperties',
        target: owner.target,
        properties: owner.properties.filter((_property, index) => !removed.has(index)),
        expected: owner.version,
      };
    }),
  );
}

/**
 * Moves rows of one owner before the row at `before` (or to the end), keeping their order: one
 * row by moveProperty, several by the list in its new order. Moving a row onto itself is nothing.
 */
export function moveRows(
  owner: Owner,
  rows: readonly PropertyRow[],
  before: number,
): Operation | undefined {
  const moving = [...new Set(rows.flatMap((row) => row.indexes.slice(0, 1)))].sort((a, b) => a - b);
  const [only] = moving;
  if (only === undefined) {
    return undefined;
  }
  const kept = owner.properties.flatMap((property, index) =>
    moving.includes(index) ? [] : [{ property, index }],
  );
  // The place among the rows that stay, before the first one at or after `before`.
  const at = kept.findIndex((each) => each.index >= before);
  const insertAt = at < 0 ? kept.length : at;
  const order = [
    ...kept.slice(0, insertAt).map((each) => each.index),
    ...moving,
    ...kept.slice(insertAt).map((each) => each.index),
  ];
  if (order.every((index, place) => index === place)) {
    return undefined;
  }
  if (moving.length === 1) {
    return {
      type: 'moveProperty',
      target: owner.target,
      from: only,
      to: order.indexOf(only),
      expected: owner.version,
    };
  }
  return {
    type: 'setProperties',
    target: owner.target,
    properties: order.flatMap((index) => {
      const property = owner.properties[index];
      return property === undefined ? [] : [property];
    }),
    expected: owner.version,
  };
}

/** Whether a list is sorted by key as Archi's Collator sorts it (SortPropertiesCommand). */
const KEY_ORDER = new Intl.Collator('en');

/** Sorts the properties of one owner by key, or nothing when they are in order already. */
export function sortRows(owner: Owner): Operation | undefined {
  const sorted = owner.properties.every(
    (property, index) =>
      index === 0 || KEY_ORDER.compare(owner.properties[index - 1]?.key ?? '', property.key) <= 0,
  );
  return owner.properties.length < 2 || sorted
    ? undefined
    : { type: 'sortProperties', target: owner.target, expected: owner.version };
}

/**
 * Adds properties with the chosen keys and empty values to every owner ("Add Properties"); with
 * `unique`, only the keys that an owner does not have yet ("Add Unique").
 */
export function addKeys(
  owners: readonly Owner[],
  keys: readonly string[],
  unique: boolean,
): Operation | undefined {
  return together(
    owners.flatMap((owner) => {
      const has = new Set(owner.properties.map((property) => property.key));
      const added = keys.filter((key) => !unique || !has.has(key));
      return added.length === 0
        ? []
        : [
            {
              type: 'setProperties',
              target: owner.target,
              properties: [...owner.properties, ...added.map((key) => ({ key, value: '' }))],
              expected: owner.version,
            },
          ];
    }),
  );
}

/** Archi's pattern of a link in a value (HTMLUtils.HTML_LINK_REGEX), for its icon. */
const LINK =
  /\b(?:(?:https?|ftps?|file):\/\/)[-a-zA-Z0-9@:%._+~#=[\]/]+(?:[-a-zA-Z0-9()@:%_+.~#?&/=![\]]+)*/i;

/** The link in a value, if it holds one that a browser opens. */
export function linkOf(value: string): string | undefined {
  const match = LINK.exec(value)?.[0];
  return match !== undefined && /^https?:\/\//i.test(match) ? match : undefined;
}

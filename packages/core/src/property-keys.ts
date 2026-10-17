// The keys of a model's user properties, as Archi's Properties Manager lists and changes them
// (archi-master/com.archimatetool.editor/src/com/archimatetool/editor/propertysections/
// UserPropertiesManagerDialog.java; Archi's own code, MIT, see THIRD_PARTY_NOTICES.md; Archi has no
// tests of it):
// - every property of the model counts once under its exact key, the empty key too, and the keys
//   are listed sorted without case (`compareToIgnoreCase`);
// - a change renames keys and deletes keys; each property is decided by the key it had: one of a
//   deleted key goes, one of a renamed key takes the new name, so that two keys can swap names,
//   and a key renamed to one that exists merges with it.
// The model's metadata entries are no user properties in WebArchi; Archi counts them too, and fails
// when one of them is deleted.

import { compareToIgnoreCase } from './java-strings.ts';
import { containedObjects } from './model.ts';
import type { ArchimateModel, Property } from './generated/model-types.ts';
import type { ModelObject } from './generated/model-types.ts';

/** A key of the user properties and how many properties have it. */
export interface PropertyKeyUsage {
  readonly key: string;
  readonly count: number;
}

/** Compares two keys as the Properties Manager lists them: without case, and then exactly. */
export function comparePropertyKeys(a: string, b: string): number {
  return compareToIgnoreCase(a, b) || (a < b ? -1 : a > b ? 1 : 0);
}

/** Every user property of a model, in the order of the model, without its metadata entries. */
function userProperties(model: ArchimateModel): Property[] {
  const result: Property[] = [];
  const visit = (object: ModelObject) => {
    if (object.eClass === 'Metadata') {
      return;
    }
    if (object.eClass === 'Property') {
      result.push(object);
      return;
    }
    for (const child of containedObjects(object)) {
      visit(child);
    }
  };
  visit(model);
  return result;
}

/** The keys of the user properties of a model with their usage, sorted without case. */
export function propertyKeyUsage(model: ArchimateModel): PropertyKeyUsage[] {
  const counts = new Map<string, number>();
  for (const property of userProperties(model)) {
    const key = property.key;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts]
    .map(([key, count]) => ({ key, count }))
    .sort((a, b) => comparePropertyKeys(a.key, b.key));
}

/** A change of keys: new names by the old ones, and the keys to delete. */
export interface PropertyKeyChange {
  readonly renames: ReadonlyMap<string, string>;
  readonly deletes: ReadonlySet<string>;
}

/** Whether a change renames or deletes anything. */
export function changesPropertyKeys(change: PropertyKeyChange): boolean {
  return change.deletes.size > 0 || [...change.renames].some(([key, newKey]) => key !== newKey);
}

/**
 * A list of properties after a change of keys, or `undefined` when the change leaves it as it is:
 * a property of a deleted key goes, and one of a renamed key takes the new name.
 */
export function withChangedKeys<T extends { readonly key: string; readonly value: string }>(
  properties: readonly T[],
  change: PropertyKeyChange,
): T[] | undefined {
  let changed = false;
  const result: T[] = [];
  for (const property of properties) {
    if (change.deletes.has(property.key)) {
      changed = true;
      continue;
    }
    const newKey = change.renames.get(property.key);
    if (newKey !== undefined && newKey !== property.key) {
      changed = true;
      result.push({ ...property, key: newKey });
    } else {
      result.push(property);
    }
  }
  return changed ? result : undefined;
}

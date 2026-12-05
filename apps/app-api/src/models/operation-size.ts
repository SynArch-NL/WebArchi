/**
 * The size of an operation in items (issue #359, ADR-0014 "The limits of an operation"). The
 * contract bounds every array that it describes, and every record, by `MAX_OPERATION_ITEMS` or a
 * smaller number of its own. The objects of the model that an operation carries (a restore, a
 * paste, an `addComponents`, a `replaceModel`; `ModelObjectJson`) are open objects, whose own
 * arrays (`children`, `properties`, `sourceConnections`, `bendpoints`, and the others) the
 * contract does not describe: the items of all of those, at any depth, count together against
 * the same limit. Within the default capacity budget a model holds fewer than that (ADR-0010: an
 * item inside an object of the model takes three triples at least, a bendpoint), so no edit of a
 * stored model carries more, nor does the inverse of one.
 */

import { MAX_OPERATION_ITEMS } from './operations-contract.ts';

/**
 * What makes the operation larger than an operation may be, as a sentence; `undefined` when it
 * is not: an array or a record with more than `MAX_OPERATION_ITEMS` items, or more than that in
 * the arrays inside the objects of the model that it carries, an object with an `eClass`. The walk
 * does not recurse, and stops at the first excess.
 */
export function operationSizeProblem(operation: unknown): string | undefined {
  const limit = String(MAX_OPERATION_ITEMS);
  let carried = 0;
  const values: unknown[] = [operation];
  const inside: boolean[] = [false];
  while (values.length > 0) {
    const value = values.pop();
    const withinObject = inside.pop() ?? false;
    if (typeof value !== 'object' || value === null) {
      continue;
    }
    let items: readonly unknown[];
    let within = withinObject;
    if (Array.isArray(value)) {
      items = value;
      if (items.length > MAX_OPERATION_ITEMS) {
        return `A list of the operation holds ${String(items.length)} items; an operation takes at most ${limit}`;
      }
      if (withinObject) {
        carried += items.length;
        if (carried > MAX_OPERATION_ITEMS) {
          return `The objects of the model that the operation carries hold more than ${limit} objects and values in their lists; an operation takes at most ${limit}`;
        }
      }
    } else {
      items = Object.values(value);
      if (items.length > MAX_OPERATION_ITEMS) {
        return `An object of the operation has ${String(items.length)} keys; an operation takes at most ${limit}`;
      }
      within ||= typeof (value as { readonly eClass?: unknown }).eClass === 'string';
    }
    for (const item of items) {
      if (typeof item === 'object' && item !== null) {
        values.push(item);
        inside.push(within);
      }
    }
  }
  return undefined;
}

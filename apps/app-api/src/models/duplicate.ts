/**
 * A copy of an object of a model with everything it contains, as Archi's DuplicateCommandHandler
 * makes it (Archi's own code, MIT; behaviour only): `EcoreUtil.copy` followed by
 * `UUIDFactory.generateNewIDs` for a view, and `ArchimateConcept.getCopy` for an element.
 *
 * - Every object with an ID within the copy gets a new ID.
 * - A reference to an object within the copy follows the copy, such as a connection between two
 *   components of a copied view; a reference to an object outside it stays, such as the concept of
 *   a component, the view of a view reference, or the specialization of an element.
 * - The copy is named as Archi names it: the name, a space, and "(copy)".
 *
 * Deviation: the IDs within a copy derive from the ID of the copy and the ID of their original, so
 * that a redo with the same ID creates the same copy again (ADR-0014). Archi's redo keeps its copy.
 */

import { createHash } from 'node:crypto';

import { allFeatures, type ModelObject } from '@webarchi/core';

/** Archi's label of a copy (DuplicateCommandHandler_3). */
export const COPY_SUFFIX = ' (copy)';

/** The ID within a copy of the object with `originalId`, from the ID of the copy. */
export function derivedId(copyId: string, originalId: string): string {
  return `id-${createHash('sha256').update(`${copyId} ${originalId}`).digest('hex').slice(0, 32)}`;
}

type Values = Record<string, unknown>;

function isObject(value: unknown): value is ModelObject {
  return typeof value === 'object' && value !== null && 'eClass' in value;
}

/** The IDs of the object and of everything it contains. */
function containedIds(object: ModelObject, ids: string[]): void {
  const values = object as unknown as Values;
  for (const feature of allFeatures(object.eClass)) {
    const value = values[feature.name];
    if (feature.kind === 'attribute' && feature.id === true && typeof value === 'string') {
      ids.push(value);
    } else if (feature.kind === 'reference' && feature.containment === true) {
      for (const item of Array.isArray(value) ? value : [value]) {
        if (isObject(item)) {
          containedIds(item, ids);
        }
      }
    }
  }
}

/**
 * A copy of `root` with everything it contains, with new IDs: `copyId` for the root, IDs derived
 * from it for the objects within, and the name of the root followed by " (copy)".
 */
export function copyObject(root: ModelObject, copyId: string): ModelObject {
  const ids: string[] = [];
  containedIds(root, ids);
  const rootId = (root as unknown as Values).id;
  const renamed = new Map(
    ids.map((id) => [id, id === rootId ? copyId : derivedId(copyId, id)] as const),
  );
  const follow = (value: unknown) =>
    typeof value === 'string' ? (renamed.get(value) ?? value) : value;

  const copy = (object: ModelObject): ModelObject => {
    const values = object as unknown as Values;
    const result: Values = { ...values };
    for (const feature of allFeatures(object.eClass)) {
      const value: unknown = values[feature.name];
      if (value === undefined) {
        continue;
      }
      if (feature.kind === 'attribute') {
        result[feature.name] =
          feature.id === true
            ? follow(value)
            : Array.isArray(value)
              ? [...(value as unknown[])]
              : value;
      } else if (feature.containment === true) {
        result[feature.name] = Array.isArray(value)
          ? (value as unknown[]).map((item) => (isObject(item) ? copy(item) : item))
          : isObject(value)
            ? copy(value)
            : value;
      } else {
        result[feature.name] = Array.isArray(value)
          ? (value as unknown[]).map(follow)
          : follow(value);
      }
    }
    return result as unknown as ModelObject;
  };

  const result = copy(root) as unknown as Values;
  const name = typeof result.name === 'string' ? result.name : '';
  return { ...result, name: `${name}${COPY_SUFFIX}` } as unknown as ModelObject;
}

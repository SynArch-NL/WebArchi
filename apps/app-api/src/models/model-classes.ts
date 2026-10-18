// The check that an object from the client names classes of the metamodel throughout: a restore,
// a new component, and the content of a replaceModel come whole from the client, and the model
// cannot visit an object without its class.

import { allFeatures, isModelClass } from '@webarchi/core';

/** Where `value` or an object it contains names no class of the metamodel; `undefined` if nowhere. */
export function unknownClassAt(value: unknown, where: string): string | undefined {
  const values =
    typeof value === 'object' && value !== null ? (value as Readonly<Record<string, unknown>>) : {};
  const { eClass } = values;
  if (!isModelClass(eClass)) {
    return where;
  }
  for (const feature of allFeatures(eClass)) {
    if (feature.kind === 'reference' && feature.containment === true) {
      const contained = values[feature.name];
      const items = Array.isArray(contained)
        ? (contained as unknown[])
        : contained === undefined
          ? []
          : [contained];
      for (const [index, item] of items.entries()) {
        const found = unknownClassAt(item, `${where}.${feature.name}[${String(index)}]`);
        if (found !== undefined) {
          return found;
        }
      }
    }
  }
  return undefined;
}

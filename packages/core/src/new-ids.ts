// Gives every object of a model a new ID, as Archi does for a copy saved as a template and for a
// model created from a template.
//
// Port of UUIDFactory.generateNewIDs from Archi (MIT, see THIRD_PARTY_NOTICES.md):
// archi-master/com.archimatetool.model/src/com/archimatetool/model/util/UUIDFactory.java.
//
// Archi's objects refer to each other as objects, so a new ID changes nothing else; WebArchi's
// refer by ID, so every reference that is not a containment follows the new ID of what it names.
// A reference to an ID that is not in the model stays as it is.

import { createArchiId } from './ids.ts';
import { allFeatures, mapModel, visitModel } from './model.ts';
import type { ArchimateModel, ModelObject } from './generated/model-types.ts';

/** The names of the ID feature and of the references by ID of each class. */
interface IdFeatures {
  readonly id: string | undefined;
  readonly references: readonly { readonly name: string; readonly many: boolean }[];
}

const cache = new Map<string, IdFeatures>();

function idFeatures(className: string): IdFeatures {
  const cached = cache.get(className);
  if (cached !== undefined) {
    return cached;
  }
  let id: string | undefined;
  const references: { name: string; many: boolean }[] = [];
  for (const feature of allFeatures(className)) {
    if (feature.kind === 'attribute' && feature.id === true) {
      id = feature.name;
    } else if (feature.kind === 'reference' && feature.containment !== true) {
      references.push({ name: feature.name, many: feature.many });
    }
  }
  const result = { id, references };
  cache.set(className, result);
  return result;
}

/**
 * A copy of the model in which every object with an ID has a new one, given in the order of
 * Archi's `eAllContents` (the model first, then depth first), and every reference by ID names the
 * new ID.
 */
export function withNewIds(
  model: ArchimateModel,
  newId: () => string = () => createArchiId(),
): ArchimateModel {
  const renamed = new Map<string, string>();
  visitModel(model, (object) => {
    const { id } = idFeatures(object.eClass);
    const value = id === undefined ? undefined : (object as unknown as Record<string, unknown>)[id];
    if (typeof value === 'string' && !renamed.has(value)) {
      renamed.set(value, newId());
    }
  });
  return withIdsRenamed(model, renamed);
}

/**
 * A copy of the model in which every object whose ID the map names has the ID it maps to, and
 * every reference by ID follows. An object or a reference with another ID stays as it is.
 */
export function withIdsRenamed(
  model: ArchimateModel,
  renamed: ReadonlyMap<string, string>,
): ArchimateModel {
  const follow = (value: unknown) =>
    typeof value === 'string' ? (renamed.get(value) ?? value) : value;
  return mapModel(model, (object: ModelObject) => {
    const { id, references } = idFeatures(object.eClass);
    const values = object as unknown as Readonly<Record<string, unknown>>;
    const copy: Record<string, unknown> = { ...values };
    if (id !== undefined && typeof values[id] === 'string') {
      copy[id] = follow(values[id]);
    }
    for (const { name, many } of references) {
      const value = values[name];
      if (many && Array.isArray(value)) {
        copy[name] = value.map(follow);
      } else if (value !== undefined) {
        copy[name] = follow(value);
      }
    }
    return copy as unknown as ModelObject;
  }) as ArchimateModel;
}

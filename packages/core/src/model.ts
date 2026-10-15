// The in-memory model: objects with Archi's defaults, the feature order in which Archi's files
// list them, the default folders of a new model, the folder of a concept or view, and an index
// over a model.
//
// Based on Archi (MIT, see THIRD_PARTY_NOTICES.md):
// - ArchimateModel.setDefaults, addDefaultFolders, and getDefaultFolderForObject (archi-master/
//   com.archimatetool.model/src/com/archimatetool/model/impl/ArchimateModel.java), through the
//   generated DEFAULT_FOLDERS and DEFAULT_FOLDER_RULES;
// - the delegated getName and setName of DiagramModelArchimateObject and
//   DiagramModelArchimateConnection (same folder), as DELEGATED_FEATURES.
//
// The feature order follows the behaviour of EMF's EClass.getEAllSuperTypes and
// getEAllStructuralFeatures, which decides the order of attributes and elements in .archimate
// files. It is implemented here from that behaviour; no EMF (EPL) code is used.

import { createArchiId } from './ids.ts';
import { isConceptType, isRelationshipType, isSubtypeOf } from './metamodel.ts';
import {
  ARCHI_MODEL_VERSION,
  DEFAULT_FOLDERS,
  DEFAULT_FOLDER_RULES,
  FOLDER_TYPES,
  METAMODEL_CLASSES,
  type FolderTypeName,
  type MetamodelAttribute,
  type MetamodelClass,
  type MetamodelReference,
} from './generated/metamodel.ts';
import type {
  ArchimateModel,
  Folder,
  ModelClassName,
  ModelObject,
  ModelObjectByClass,
} from './generated/model-types.ts';
import type { ConceptRef, RelationshipGraph, RelationshipRef } from './relationship-rules.ts';
import { createRelationshipGraph } from './relationship-rules.ts';

/** A feature of a class, with the class that declares it. */
export type ModelFeature =
  | ({ readonly kind: 'attribute'; readonly owner: string } & MetamodelAttribute)
  | ({ readonly kind: 'reference'; readonly owner: string } & MetamodelReference);

const classesByName: ReadonlyMap<string, MetamodelClass> = new Map(
  METAMODEL_CLASSES.map((metamodelClass) => [metamodelClass.name, metamodelClass]),
);
const superTypeCache = new Map<string, readonly string[]>();
const featureCache = new Map<string, readonly ModelFeature[]>();

/** Whether a value names a class of the metamodel. */
export function isModelClass(name: unknown): name is ModelClassName {
  return typeof name === 'string' && classesByName.has(name);
}

function metamodelClass(name: string): MetamodelClass {
  const result = classesByName.get(name);
  if (result === undefined) {
    throw new Error(`Unknown model class ${name}`);
  }
  return result;
}

/**
 * All supertypes of a class in EMF's order: for each direct supertype, first its own supertypes,
 * then the supertype itself; every class once, at its first place.
 */
export function allSuperTypes(className: string): readonly string[] {
  const cached = superTypeCache.get(className);
  if (cached !== undefined) {
    return cached;
  }
  const result: string[] = [];
  const add = (name: string) => {
    if (!result.includes(name)) {
      result.push(name);
    }
  };
  for (const superType of metamodelClass(className).superTypes) {
    allSuperTypes(superType).forEach(add);
    add(superType);
  }
  superTypeCache.set(className, result);
  return result;
}

/**
 * All features of a class in the order of Archi's files: the features of its supertypes in the
 * order of {@link allSuperTypes}, then its own; within a class in declaration order.
 */
export function allFeatures(className: string): readonly ModelFeature[] {
  const cached = featureCache.get(className);
  if (cached !== undefined) {
    return cached;
  }
  const result: ModelFeature[] = [];
  for (const name of [...allSuperTypes(className), className]) {
    const owner = metamodelClass(name);
    for (const featureName of owner.featureOrder) {
      const attribute = owner.attributes.find((item) => item.name === featureName);
      const reference = owner.references.find((item) => item.name === featureName);
      if (attribute !== undefined) {
        result.push({ kind: 'attribute', owner: name, ...attribute });
      } else if (reference !== undefined) {
        result.push({ kind: 'reference', owner: name, ...reference });
      }
    }
  }
  featureCache.set(className, result);
  return result;
}

/** The values a new object gets unless given: attribute defaults and empty lists. */
function defaultValues(className: string, newId: () => string): Record<string, unknown> {
  const values: Record<string, unknown> = {};
  for (const feature of allFeatures(className)) {
    if (feature.transient === true) {
      continue;
    }
    if (feature.many) {
      values[feature.name] = [];
    } else if (feature.kind === 'attribute') {
      if (feature.id === true) {
        values[feature.name] = newId();
      } else if (feature.defaultValue !== null) {
        values[feature.name] = feature.defaultValue;
      }
    }
  }
  return values;
}

export interface CreateOptions {
  /** Creates the ID of a new identifiable object; the default is an Archi-style ID. */
  readonly newId?: () => string;
}

/**
 * A new object of a concrete class with Archi's defaults (a new ID for identifiable objects,
 * attribute defaults, empty lists), overridden by `values`.
 */
export function createObject<C extends ModelClassName>(
  eClass: C,
  values: Partial<Omit<ModelObjectByClass[C], 'eClass'>> = {},
  options: CreateOptions = {},
): ModelObjectByClass[C] {
  const definition = metamodelClass(eClass);
  if (definition.abstract || definition.interface) {
    throw new Error(`${eClass} is abstract`);
  }
  return {
    eClass,
    ...defaultValues(eClass, options.newId ?? createArchiId),
    ...values,
  } as ModelObjectByClass[C];
}

/** The label of a folder type, for example `Views` for `diagrams`. */
export function folderTypeLabel(type: FolderTypeName): string {
  return FOLDER_TYPES.find((folderType) => folderType.name === type)?.label ?? type;
}

/** A new model with Archi's default folders, in Archi's order. */
export function createModel(name: string, options: CreateOptions = {}): ArchimateModel {
  return createObject(
    'ArchimateModel',
    {
      name,
      version: ARCHI_MODEL_VERSION,
      folders: DEFAULT_FOLDERS.map((type) =>
        createObject('Folder', { type, name: folderTypeLabel(type) }, options),
      ),
    },
    options,
  );
}

/**
 * The type of the top folder in which a concept or view belongs, or `undefined` for other
 * classes (Archi `getDefaultFolderForObject`).
 */
export function defaultFolderType(className: string): FolderTypeName | undefined {
  return DEFAULT_FOLDER_RULES.find((rule) => isSubtypeOf(className, rule.className))?.folderType;
}

/** The top folder of the given type, if the model has it. */
export function topFolder(model: ArchimateModel, type: FolderTypeName): Folder | undefined {
  return model.folders.find((folder) => folder.type === type);
}

/**
 * The model with the default folders it misses, each inserted at its place in Archi's order;
 * existing folders keep theirs (Archi `ArchimateModel.setDefaults`, run on every model it opens).
 */
export function addDefaultFolders(
  model: ArchimateModel,
  options: CreateOptions = {},
): ArchimateModel {
  const folders = [...model.folders];
  DEFAULT_FOLDERS.forEach((type, index) => {
    if (!folders.some((folder) => folder.type === type)) {
      folders.splice(
        index,
        0,
        createObject('Folder', { type, name: folderTypeLabel(type) }, options),
      );
    }
  });
  return folders.length === model.folders.length ? model : { ...model, folders };
}

/**
 * A copy of `object` in which every contained object, depth first and children before their
 * container, is replaced by the result of `transform`. Unchanged parts stay the same objects.
 */
export function mapModel(
  object: ModelObject,
  transform: (object: ModelObject) => ModelObject,
): ModelObject {
  const values = object as unknown as Readonly<Record<string, unknown>>;
  let copy: Record<string, unknown> | undefined;
  for (const feature of allFeatures(object.eClass)) {
    if (feature.kind !== 'reference' || feature.containment !== true) {
      continue;
    }
    const value = values[feature.name];
    let mapped: unknown = value;
    if (Array.isArray(value)) {
      const children = (value as ModelObject[]).map((child) => mapModel(child, transform));
      mapped = children.some((child, index) => child !== value[index]) ? children : value;
    } else if (value !== undefined) {
      mapped = mapModel(value as ModelObject, transform);
    }
    if (mapped !== value) {
      copy ??= { ...values };
      copy[feature.name] = mapped;
    }
  }
  return transform((copy ?? object) as ModelObject);
}

/** The objects that `object` contains directly, in the order of its features. */
export function containedObjects(object: ModelObject): ModelObject[] {
  const values = object as unknown as Readonly<Record<string, unknown>>;
  const result: ModelObject[] = [];
  for (const feature of allFeatures(object.eClass)) {
    if (feature.kind !== 'reference' || feature.containment !== true) {
      continue;
    }
    const value = values[feature.name];
    if (Array.isArray(value)) {
      // One push per object: a folder can hold more objects than a spread allows.
      for (const item of value as ModelObject[]) {
        result.push(item);
      }
    } else if (value !== undefined) {
      result.push(value as ModelObject);
    }
  }
  return result;
}

/**
 * Visits `object` and everything it contains, depth first, in the order of the features (as
 * EMF's `eAllContents`; files list features without an XML kind, such as `bounds`, first).
 */
export function visitModel(
  object: ModelObject,
  visit: (object: ModelObject, parent: ModelObject | undefined) => void,
  parent?: ModelObject,
): void {
  visit(object, parent);
  for (const child of containedObjects(object)) {
    visitModel(child, visit, object);
  }
}

/**
 * Features, as `Class.feature`, that Archi takes from another object instead of storing them: the
 * name of an ArchiMate diagram object or connection is the name of its element or relationship
 * (`getName` and `setName` of DiagramModelArchimateObject and DiagramModelArchimateConnection in
 * archi-master/com.archimatetool.model/src/com/archimatetool/model/impl/). Archi ignores them in
 * a file and never writes them, so they hold no data of their own.
 */
export const DELEGATED_FEATURES: ReadonlySet<string> = new Set([
  'DiagramModelArchimateObject.name',
  'DiagramModelArchimateConnection.name',
]);

/** Whether a feature of a class is one of the {@link DELEGATED_FEATURES}. */
export function isDelegatedFeature(className: string, featureName: string): boolean {
  return DELEGATED_FEATURES.has(`${className}.${featureName}`);
}

/** An identifiable object of the model (everything but bounds, bendpoints, properties, …). */
export type IdentifiableObject = Extract<ModelObject, { readonly id: string }>;

export interface ModelIndex {
  readonly model: ArchimateModel;
  /** Every identifiable object by its ID. A duplicate ID keeps the first object. */
  readonly byId: ReadonlyMap<string, IdentifiableObject>;
  /** The ID of the identifiable object that contains an object, by the object's ID. */
  readonly parentId: ReadonlyMap<string, string>;
  /** IDs that occur more than once. */
  readonly duplicateIds: readonly string[];
}

function hasId(object: ModelObject): object is IdentifiableObject {
  return typeof (object as { id?: unknown }).id === 'string';
}

/** An index over a model: objects by ID and their containers. */
export function indexModel(model: ArchimateModel): ModelIndex {
  const byId = new Map<string, IdentifiableObject>();
  const parentId = new Map<string, string>();
  const duplicateIds = new Set<string>();
  const walk = (object: ModelObject, container: IdentifiableObject | undefined) => {
    let next = container;
    if (hasId(object)) {
      if (byId.has(object.id)) {
        duplicateIds.add(object.id);
      } else {
        byId.set(object.id, object);
        if (container !== undefined) {
          parentId.set(object.id, container.id);
        }
      }
      next = object;
    }
    for (const child of containedObjects(object)) {
      walk(child, next);
    }
  };
  walk(model, undefined);
  return { model, byId, parentId, duplicateIds: [...duplicateIds] };
}

/** The concept with the given ID as the relationship rules see it, if it is a concept. */
export function conceptRef(index: ModelIndex, id: string): ConceptRef | undefined {
  const object = index.byId.get(id);
  return object !== undefined && isConceptType(object.eClass)
    ? { id, type: object.eClass }
    : undefined;
}

/**
 * The relationships of a model as a RelationshipGraph for the relationship rules. Relationships
 * whose source or target is missing or not a concept are left out.
 */
export function relationshipGraphOf(index: ModelIndex): RelationshipGraph {
  const relationships: RelationshipRef[] = [];
  for (const object of index.byId.values()) {
    // An unset source or target is absent (exactOptionalPropertyTypes), never undefined.
    if (!isRelationshipType(object.eClass) || !('source' in object) || !('target' in object)) {
      continue;
    }
    const source = conceptRef(index, object.source);
    const target = conceptRef(index, object.target);
    if (source !== undefined && target !== undefined) {
      relationships.push({ id: object.id, type: object.eClass, source, target });
    }
  }
  return createRelationshipGraph(relationships);
}

// Lookups on the generated metamodel tables (generated/metamodel.ts).

import {
  ELEMENT_CATEGORIES,
  ELEMENT_TYPES,
  METAMODEL_CLASSES,
  RELATIONSHIP_TYPES,
  type ConceptType,
  type ElementCategoryId,
  type ElementType,
  type MetamodelClass,
  type RelationshipType,
} from './generated/metamodel.ts';

const elementTypes: ReadonlySet<string> = new Set(ELEMENT_TYPES);
const relationshipTypes: ReadonlySet<string> = new Set(RELATIONSHIP_TYPES);
const classesByName: ReadonlyMap<string, MetamodelClass> = new Map(
  METAMODEL_CLASSES.map((metamodelClass) => [metamodelClass.name, metamodelClass]),
);
const categoryByElementType: ReadonlyMap<ElementType, ElementCategoryId> = new Map(
  ELEMENT_CATEGORIES.flatMap((category) =>
    category.elementTypes.map((type) => [type, category.id] as const),
  ),
);
const allSuperTypesCache = new Map<string, ReadonlySet<string>>();

export function isElementType(value: string): value is ElementType {
  return elementTypes.has(value);
}

export function isRelationshipType(value: string): value is RelationshipType {
  return relationshipTypes.has(value);
}

export function isConceptType(value: string): value is ConceptType {
  return isElementType(value) || isRelationshipType(value);
}

/** The category of an element type, for example `business` for `BusinessActor`. */
export function getElementCategory(type: ElementType): ElementCategoryId {
  const category = categoryByElementType.get(type);
  if (category === undefined) {
    throw new Error(`Element type ${type} has no category`);
  }
  return category;
}

/** The class of `archimate.ecore` with the given name, if any. */
export function getMetamodelClass(name: string): MetamodelClass | undefined {
  return classesByName.get(name);
}

function allSuperTypes(name: string): ReadonlySet<string> {
  const cached = allSuperTypesCache.get(name);
  if (cached) {
    return cached;
  }
  const result = new Set<string>();
  for (const superType of classesByName.get(name)?.superTypes ?? []) {
    result.add(superType);
    for (const inherited of allSuperTypes(superType)) {
      result.add(inherited);
    }
  }
  allSuperTypesCache.set(name, result);
  return result;
}

/**
 * True when `type` is `superType` or inherits from it, following the supertypes of
 * `archimate.ecore` (EMF `EClass.isSuperTypeOf` semantics).
 */
export function isSubtypeOf(type: string, superType: string): boolean {
  return type === superType || allSuperTypes(type).has(superType);
}

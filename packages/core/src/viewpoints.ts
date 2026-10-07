// Port of the viewpoint rules of Archi: com.archimatetool.model.viewpoints.ViewpointManager and
// Viewpoint (archi-master/com.archimatetool.model/src/com/archimatetool/model/viewpoints/), with
// the name of the "none" viewpoint from messages.properties. MIT licence; see THIRD_PARTY_NOTICES.md.
//
// Deviations from Archi:
// - The viewpoints come from the generated VIEWPOINTS table instead of viewpoints.xml at runtime.
// - Viewpoint names are English only; translations belong in the user interface.
// - isAllowedViewComponent takes the concept types of a view component and, for a connection, of
//   its source and target, instead of EMF diagram objects. Archi answers true for components
//   outside an ArchiMate view (sketch, canvas); here the caller only asks for ArchiMate views.

import {
  VIEWPOINTS,
  type ConceptType,
  type ElementType,
  type RelationshipType,
  type ViewpointDefinition,
} from './generated/metamodel.ts';
import { isElementType, isRelationshipType } from './metamodel.ts';

/** The viewpoint that allows every concept, used for an empty or unknown viewpoint id. */
export const NONE_VIEWPOINT: ViewpointDefinition = {
  id: '',
  name: 'None',
  elementTypes: [],
  relationshipTypes: [],
};

/** Junction and Grouping are allowed in every viewpoint. */
const ALWAYS_ALLOWED: ReadonlySet<ElementType> = new Set(['Junction', 'Grouping']);

const viewpointsById: ReadonlyMap<string, ViewpointDefinition> = new Map(
  VIEWPOINTS.map((viewpoint) => [viewpoint.id, viewpoint]),
);
const allowedTypesCache = new WeakMap<ViewpointDefinition, ReadonlySet<ConceptType>>();

function allowedTypes(viewpoint: ViewpointDefinition): ReadonlySet<ConceptType> {
  let types = allowedTypesCache.get(viewpoint);
  if (types === undefined) {
    types = new Set([...viewpoint.elementTypes, ...viewpoint.relationshipTypes]);
    allowedTypesCache.set(viewpoint, types);
  }
  return types;
}

/** The viewpoint with the given id, or {@link NONE_VIEWPOINT} if the id is empty or unknown. */
export function getViewpoint(id: string | undefined): ViewpointDefinition {
  return (id ? viewpointsById.get(id) : undefined) ?? NONE_VIEWPOINT;
}

/** All viewpoints sorted by name, with {@link NONE_VIEWPOINT} first. */
export function getAllViewpoints(): ViewpointDefinition[] {
  // Archi sorts with String.compareTo, which compares UTF-16 code units like `<` does here.
  const sorted = [...VIEWPOINTS].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return [NONE_VIEWPOINT, ...sorted];
}

/**
 * True if the concept type is allowed in the viewpoint. An empty element list allows every
 * element type, and an empty relationship list every relationship type.
 */
export function isAllowedConcept(viewpoint: ViewpointDefinition, type: ConceptType): boolean {
  if (isElementType(type)) {
    if (viewpoint.elementTypes.length === 0 || ALWAYS_ALLOWED.has(type)) {
      return true;
    }
  } else if (isRelationshipType(type)) {
    if (viewpoint.relationshipTypes.length === 0) {
      return true;
    }
  } else {
    // Not a concept type (Archi's safety check).
    return true;
  }
  return allowedTypes(viewpoint).has(type);
}

/** An ArchiMate object or connection in a view, by the concept types involved. */
export type ViewComponent =
  | { readonly conceptType: ElementType }
  | {
      readonly conceptType: RelationshipType;
      readonly source: ViewComponent;
      readonly target: ViewComponent;
    };

/**
 * True if the component is allowed in a view with the given viewpoint. A connection is only
 * allowed if its relationship type and both of its ends are allowed, recursively. Views use this
 * to dim components that do not fit the viewpoint.
 */
export function isAllowedViewComponent(
  viewpoint: ViewpointDefinition,
  component: ViewComponent,
): boolean {
  const allowed = isAllowedConcept(viewpoint, component.conceptType);
  if ('source' in component) {
    return (
      allowed &&
      isAllowedViewComponent(viewpoint, component.source) &&
      isAllowedViewComponent(viewpoint, component.target)
    );
  }
  return allowed;
}

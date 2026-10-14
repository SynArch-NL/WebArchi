// The menus of Archi's Magic Connector, as pure functions over the relationship rules: a port of
// the menu building of archi-master/com.archimatetool.editor/src/com/archimatetool/editor/diagram/
// tools/MagicConnectionCreationTool.java (setTargetEditPart, addConnectionActions,
// addElementActions, getOtherAndConnectorClasses, and isAllowedTargetTypeInViewpoint). MIT
// licence; see THIRD_PARTY_NOTICES.md.
//
// Deviations from Archi:
// - The menus are data (types in Archi's order), not SWT menus; the web draws them with Archi's
//   phrases and icons.
// - The viewpoint filter is a function of a type, so that the caller decides it as Archi's
//   VIEWPOINTS_HIDE_MAGIC_CONNECTOR_ELEMENTS does (on by default).

import {
  ELEMENT_CATEGORIES,
  RELATIONSHIP_TYPES,
  type ConceptType,
  type ElementType,
  type RelationshipType,
} from './generated/metamodel.ts';
import { relationshipsMatrix, type RelationshipsMatrix } from './relationships-matrix.ts';
import {
  getValidRelationships,
  hasDirectRelationship,
  isValidRelationship,
  isValidRelationshipStart,
  type ConceptRef,
  type RelationshipGraph,
} from './relationship-rules.ts';

/**
 * The layers of the Magic Connector's menus, in its order: Other comes last and holds the
 * connectors too (Location, Grouping, and Junction), unlike the palette.
 */
export type MagicConnectorLayer =
  | 'strategy'
  | 'business'
  | 'application'
  | 'technology'
  | 'physical'
  | 'motivation'
  | 'implementationMigration'
  | 'other';

const typesOf = (id: string): readonly ElementType[] =>
  ELEMENT_CATEGORIES.find((category) => category.id === id)?.elementTypes ?? [];

/** The element types of each layer of the menus, in Archi's order. */
export const MAGIC_CONNECTOR_LAYERS: readonly {
  readonly layer: MagicConnectorLayer;
  readonly elementTypes: readonly ElementType[];
}[] = [
  { layer: 'strategy', elementTypes: typesOf('strategy') },
  { layer: 'business', elementTypes: typesOf('business') },
  { layer: 'application', elementTypes: typesOf('application') },
  { layer: 'technology', elementTypes: typesOf('technology') },
  { layer: 'physical', elementTypes: typesOf('physical') },
  { layer: 'motivation', elementTypes: typesOf('motivation') },
  { layer: 'implementationMigration', elementTypes: typesOf('implementationMigration') },
  { layer: 'other', elementTypes: [...typesOf('other'), ...typesOf('connector')] },
];

/** Whether a type may show in the view, by its viewpoint; everything without a filter. */
export type AllowedInView = (type: ConceptType) => boolean;

const everything: AllowedInView = () => true;

/**
 * Whether the Magic Connector takes a concept under the pointer as its target
 * (`setTargetEditPart`): not when one of the two is a relationship of the other, which it then
 * treats as empty space.
 */
export function isMagicConnectorTarget(
  graph: RelationshipGraph,
  source: ConceptRef,
  target: ConceptRef,
): boolean {
  return !hasDirectRelationship(graph, source, target);
}

/**
 * The menu of the Magic Connector on an existing target (`addConnectionActions` with a target):
 * the valid types from the source to the target, then, after a separator when both are there, the
 * valid types from the target to the source, which create the relationship the other way round.
 */
export function magicConnectorTargetMenu(
  graph: RelationshipGraph,
  source: ConceptRef,
  target: ConceptRef,
  allowed: AllowedInView = everything,
  matrix: RelationshipsMatrix = relationshipsMatrix,
): { readonly forward: RelationshipType[]; readonly reverse: RelationshipType[] } {
  return {
    forward: getValidRelationships(graph, source, target, matrix).filter(allowed),
    reverse: getValidRelationships(graph, target, source, matrix).filter(allowed),
  };
}

/** A new concept of a type, without relationships, as Archi creates one to check the rules. */
const fresh = (type: ElementType): ConceptRef => ({ id: '\u0000new', type });

/** The element types of a layer that a new relationship of the type may go to from the source. */
function targetsOf(
  graph: RelationshipGraph,
  source: ConceptRef,
  relationshipType: RelationshipType,
  elementTypes: readonly ElementType[],
  allowed: AllowedInView,
  matrix: RelationshipsMatrix,
): ElementType[] {
  return elementTypes.filter(
    (type) =>
      allowed(type) && isValidRelationship(graph, source, fresh(type), relationshipType, matrix),
  );
}

/**
 * The menu of the Magic Connector on empty space with the relationships first (Archi's default,
 * `addConnectionActions` without a target): each relationship type that may start at the source
 * and that the view allows, with the layers whose element types it may go to; a relationship or
 * layer without any is left out.
 */
export function magicConnectorRelationshipsFirst(
  graph: RelationshipGraph,
  source: ConceptRef,
  allowed: AllowedInView = everything,
  matrix: RelationshipsMatrix = relationshipsMatrix,
): {
  readonly relationshipType: RelationshipType;
  readonly layers: { readonly layer: MagicConnectorLayer; readonly elementTypes: ElementType[] }[];
}[] {
  return RELATIONSHIP_TYPES.filter(
    (type) => isValidRelationshipStart(graph, source, type, matrix) && allowed(type),
  ).flatMap((relationshipType) => {
    const layers = MAGIC_CONNECTOR_LAYERS.map(({ layer, elementTypes }) => ({
      layer,
      elementTypes: targetsOf(graph, source, relationshipType, elementTypes, allowed, matrix),
    })).filter((entry) => entry.elementTypes.length > 0);
    return layers.length === 0 ? [] : [{ relationshipType, layers }];
  });
}

/**
 * The menu of the Magic Connector on empty space with the elements first (`addElementActions`,
 * with Ctrl, or by the preference): each layer with the element types that the view allows and
 * that a relationship from the source may go to, each with those relationship types.
 */
export function magicConnectorElementsFirst(
  graph: RelationshipGraph,
  source: ConceptRef,
  allowed: AllowedInView = everything,
  matrix: RelationshipsMatrix = relationshipsMatrix,
): {
  readonly layer: MagicConnectorLayer;
  readonly elements: {
    readonly elementType: ElementType;
    readonly relationshipTypes: RelationshipType[];
  }[];
}[] {
  return MAGIC_CONNECTOR_LAYERS.flatMap(({ layer, elementTypes }) => {
    const elements = elementTypes
      .filter(allowed)
      .map((elementType) => ({
        elementType,
        relationshipTypes: getValidRelationships(graph, source, fresh(elementType), matrix).filter(
          allowed,
        ),
      }))
      .filter((entry) => entry.relationshipTypes.length > 0);
    return elements.length === 0 ? [] : [{ layer, elements }];
  });
}

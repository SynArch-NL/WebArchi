// Port of the relationship rules on concepts in com.archimatetool.model.util.ArchimateModelUtils
// from Archi (archi-master/com.archimatetool.model/src/com/archimatetool/model/util/ArchimateModelUtils.java):
// isValidRelationshipStart, isValidRelationship (both with the junction rules),
// isGroupingOrLocationAggregationOrCompositionRelationship, hasDirectRelationship,
// getValidRelationships, getAllRelationshipsForConcept, and sortClasses. MIT licence; see
// THIRD_PARTY_NOTICES.md.
//
// Deviations from Archi:
// - Concepts are plain values (`id` and `type`) and their relationships come from a
//   RelationshipGraph instead of EMF objects with source and target relationship lists, so the
//   same rules run in the browser and in the app-api.
// - getValidRelationships has two functions: getValidRelationshipTypes for concept types and
//   getValidRelationships for concepts in a graph.
// - sortConceptTypes always sorts by the order of ELEMENT_TYPES followed by RELATIONSHIP_TYPES.
// - The rules take the relationship matrix as an optional last argument, so that the app-api can
//   pass the matrix of the rules installed in OneDB (ADR-0003); the default is the generated one.

import {
  ELEMENT_TYPES,
  RELATIONSHIP_TYPES,
  type ConceptType,
  type RelationshipType,
} from './generated/metamodel.ts';
import { isRelationshipType } from './metamodel.ts';
import { relationshipsMatrix, type RelationshipsMatrix } from './relationships-matrix.ts';

/** A concept (element or relationship) as the rules see it. */
export interface ConceptRef {
  readonly id: string;
  readonly type: ConceptType;
}

/** A relationship with its source and target concepts. */
export interface RelationshipRef {
  readonly id: string;
  readonly type: RelationshipType;
  readonly source: ConceptRef;
  readonly target: ConceptRef;
}

/** Read access to the relationships around a concept. */
export interface RelationshipGraph {
  /** The relationships whose source is the concept (Archi `getSourceRelationships()`). */
  outgoing(conceptId: string): Iterable<RelationshipRef>;
  /** The relationships whose target is the concept (Archi `getTargetRelationships()`). */
  incoming(conceptId: string): Iterable<RelationshipRef>;
}

/** An in-memory RelationshipGraph over a list of relationships. */
export function createRelationshipGraph(
  relationships: Iterable<RelationshipRef>,
): RelationshipGraph {
  const outgoing = new Map<string, RelationshipRef[]>();
  const incoming = new Map<string, RelationshipRef[]>();
  const add = (
    index: Map<string, RelationshipRef[]>,
    id: string,
    relationship: RelationshipRef,
  ) => {
    const list = index.get(id);
    if (list) {
      list.push(relationship);
    } else {
      index.set(id, [relationship]);
    }
  };
  for (const relationship of relationships) {
    add(outgoing, relationship.source.id, relationship);
    add(incoming, relationship.target.id, relationship);
  }
  return {
    outgoing: (conceptId) => outgoing.get(conceptId) ?? [],
    incoming: (conceptId) => incoming.get(conceptId) ?? [],
  };
}

/** The relationships that have the concept as source or target, each once. */
export function getAllRelationshipsForConcept(
  graph: RelationshipGraph,
  concept: ConceptRef,
): RelationshipRef[] {
  const result = new Map<string, RelationshipRef>();
  for (const relationship of graph.outgoing(concept.id)) {
    result.set(relationship.id, relationship);
  }
  for (const relationship of graph.incoming(concept.id)) {
    result.set(relationship.id, relationship);
  }
  return [...result.values()];
}

/**
 * ArchiMate 3 Appendix B: Grouping and Location may have aggregation or composition to any
 * concept, including junctions, whatever relationship types the junction already has.
 */
function isGroupingOrLocationAggregationOrComposition(
  source: ConceptRef,
  relationshipType: RelationshipType,
): boolean {
  return (
    (source.type === 'Grouping' || source.type === 'Location') &&
    (relationshipType === 'AggregationRelationship' ||
      relationshipType === 'CompositionRelationship')
  );
}

/**
 * True if every relationship of the junction has `relationshipType`, apart from aggregations and
 * compositions from a Grouping or Location.
 */
function hasOnlyRelationshipsOfType(
  graph: RelationshipGraph,
  junction: ConceptRef,
  relationshipType: RelationshipType,
): boolean {
  return getAllRelationshipsForConcept(graph, junction).every(
    (relationship) =>
      isGroupingOrLocationAggregationOrComposition(relationship.source, relationship.type) ||
      relationship.type === relationshipType,
  );
}

/**
 * True if one concept is a relationship that the other concept already has as its source or
 * target relationship, so that a relationship between the two would connect a relationship to its
 * own end.
 */
export function hasDirectRelationship(
  graph: RelationshipGraph,
  concept1: ConceptRef,
  concept2: ConceptRef,
): boolean {
  const hasRelationship = (concept: ConceptRef, relationship: ConceptRef) =>
    getAllRelationshipsForConcept(graph, concept).some((item) => item.id === relationship.id);
  return (
    (isRelationshipType(concept1.type) && hasRelationship(concept2, concept1)) ||
    (isRelationshipType(concept2.type) && hasRelationship(concept1, concept2))
  );
}

/** True if a relationship of `relationshipType` may start from `source`. */
export function isValidRelationshipStart(
  graph: RelationshipGraph,
  source: ConceptRef,
  relationshipType: RelationshipType,
  matrix: RelationshipsMatrix = relationshipsMatrix,
): boolean {
  // All relationships of a junction must have the same type.
  if (source.type === 'Junction' && !hasOnlyRelationshipsOfType(graph, source, relationshipType)) {
    return false;
  }
  return matrix.isValidRelationshipStart(source.type, relationshipType);
}

/** True if a relationship of `relationshipType` is allowed from `source` to `target`. */
export function isValidRelationship(
  graph: RelationshipGraph,
  source: ConceptRef,
  target: ConceptRef,
  relationshipType: RelationshipType,
  matrix: RelationshipsMatrix = relationshipsMatrix,
): boolean {
  if (hasDirectRelationship(graph, source, target)) {
    return false;
  }

  if (source.type === 'Junction') {
    // Every concept that leads into the junction must be able to have this relationship to the
    // target.
    for (const relationship of graph.incoming(source.id)) {
      if (!matrix.isValidRelationship(relationship.source.type, target.type, relationshipType)) {
        return false;
      }
    }
    if (!hasOnlyRelationshipsOfType(graph, source, relationshipType)) {
      return false;
    }
  }

  if (
    target.type === 'Junction' &&
    !isGroupingOrLocationAggregationOrComposition(source, relationshipType)
  ) {
    // The source must be able to have this relationship to every concept the junction leads to.
    for (const relationship of graph.outgoing(target.id)) {
      if (!matrix.isValidRelationship(source.type, relationship.target.type, relationshipType)) {
        return false;
      }
    }
    if (!hasOnlyRelationshipsOfType(graph, target, relationshipType)) {
      return false;
    }
  }

  return matrix.isValidRelationship(source.type, target.type, relationshipType);
}

/** The relationship types allowed from `source` to `target`, in Archi's order. */
export function getValidRelationships(
  graph: RelationshipGraph,
  source: ConceptRef,
  target: ConceptRef,
  matrix: RelationshipsMatrix = relationshipsMatrix,
): RelationshipType[] {
  return RELATIONSHIP_TYPES.filter((type) =>
    isValidRelationship(graph, source, target, type, matrix),
  );
}

/** The relationship types the matrix allows from `sourceType` to `targetType`, in Archi's order. */
export function getValidRelationshipTypes(
  sourceType: ConceptType,
  targetType: ConceptType,
  matrix: RelationshipsMatrix = relationshipsMatrix,
): RelationshipType[] {
  return RELATIONSHIP_TYPES.filter((type) =>
    matrix.isValidRelationship(sourceType, targetType, type),
  );
}

const conceptOrder: ReadonlyMap<string, number> = new Map(
  [...ELEMENT_TYPES, ...RELATIONSHIP_TYPES].map((type, index) => [type, index]),
);

/** A copy of `types` sorted in Archi's order: element types by category, then relationships. */
export function sortConceptTypes<T extends ConceptType>(types: Iterable<T>): T[] {
  return [...types].sort((a, b) => (conceptOrder.get(a) ?? 0) - (conceptOrder.get(b) ?? 0));
}

// The relationship rules in the browser, for the immediate feedback of drawing a connection
// (archi-analysis §4.1: the client uses the same functions as the app-api): the matrix of the rules
// that the app-api installed (GET /api/metamodel), with `core`'s functions, over the relationships
// of the concepts at the ends, as the relations route answers them. The app-api checks every
// operation with the same rules; the web holds no truth of its own (AGENTS.md).

import {
  RelationshipsMatrix,
  createRelationshipGraph,
  type ConceptRef,
  type ConceptType,
  type RelationshipGraph,
  type RelationshipRef,
  type RelationshipType,
} from '@webarchi/core';
import type { GetResponse, Relation } from '@webarchi/app-api-client';

export type MetamodelResponse = GetResponse<'/api/metamodel'>;

/** The matrix of the installed rules, by the key letters that the metamodel gives each type. */
export function matrixOf(metamodel: MetamodelResponse): RelationshipsMatrix {
  const keyLetters: Record<string, RelationshipType> = {};
  for (const type of metamodel.conceptTypes) {
    if (type.kind === 'relationship' && type.relationshipKey !== undefined) {
      keyLetters[type.relationshipKey] = type.id as RelationshipType;
    }
  }
  return new RelationshipsMatrix(metamodel.relationshipRules, keyLetters);
}

/** A concept of the relations route as the rules see it. */
const conceptOf = (ref: { readonly id: string; readonly type: string }): ConceptRef => ({
  id: ref.id,
  type: ref.type as ConceptType,
});

/** The relationships of the relations route, each once. */
export function relationshipsOf(relations: Iterable<readonly Relation[]>): RelationshipRef[] {
  const byId = new Map<string, RelationshipRef>();
  for (const list of relations) {
    for (const relation of list) {
      byId.set(relation.relationship.id, {
        id: relation.relationship.id,
        type: relation.relationship.type as RelationshipType,
        source: conceptOf(relation.source),
        target: conceptOf(relation.target),
      });
    }
  }
  return [...byId.values()];
}

/** The graph of the relationships of the concepts whose relations are known. */
export function graphOf(relations: Iterable<readonly Relation[]>): RelationshipGraph {
  return createRelationshipGraph(relationshipsOf(relations));
}

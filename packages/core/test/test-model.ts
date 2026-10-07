// A small mutable model for the rule tests, standing in for Archi's EMF objects.

import {
  createRelationshipGraph,
  type ConceptRef,
  type ConceptType,
  type RelationshipGraph,
  type RelationshipRef,
  type RelationshipType,
} from '../src/index.ts';

export class TestModel {
  #relationships: RelationshipRef[] = [];
  #nextId = 0;

  /** A new concept that is not yet connected. */
  concept(type: ConceptType): ConceptRef {
    this.#nextId++;
    return { id: `concept-${this.#nextId}`, type };
  }

  /** A new relationship from `source` to `target` (Archi `relationship.connect`). */
  connect(type: RelationshipType, source: ConceptRef, target: ConceptRef): RelationshipRef {
    this.#nextId++;
    const relationship = { id: `relationship-${this.#nextId}`, type, source, target };
    this.#relationships.push(relationship);
    return relationship;
  }

  /** Moves an existing relationship to new ends (Archi `connect` on a connected relationship). */
  reconnect(
    relationship: RelationshipRef,
    source: ConceptRef,
    target: ConceptRef,
  ): RelationshipRef {
    const moved = { ...relationship, source, target };
    this.#relationships = this.#relationships.map((item) =>
      item.id === relationship.id ? moved : item,
    );
    return moved;
  }

  get graph(): RelationshipGraph {
    return createRelationshipGraph(this.#relationships);
  }
}

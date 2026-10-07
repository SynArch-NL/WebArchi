// Property-based tests of the relationship rules on random models, including junctions,
// Groupings, Locations, and relationships between relationships.

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  ELEMENT_TYPES,
  RELATIONSHIP_TYPES,
  createRelationshipGraph,
  getAllRelationshipsForConcept,
  getValidRelationshipTypes,
  getValidRelationships,
  hasDirectRelationship,
  isValidRelationship,
  isValidRelationshipStart,
  relationshipsMatrix,
  type ConceptRef,
  type ConceptType,
  type ElementType,
  type RelationshipGraph,
  type RelationshipRef,
  type RelationshipType,
} from '../src/index.ts';

const NUM_RUNS = 500;

interface RandomModel {
  readonly concepts: readonly ConceptRef[];
  readonly graph: RelationshipGraph;
}

const elementType = fc.oneof(
  { weight: 2, arbitrary: fc.constantFrom<ElementType>('Junction', 'Grouping', 'Location') },
  { weight: 3, arbitrary: fc.constantFrom(...ELEMENT_TYPES) },
);
const relationshipType = fc.constantFrom(...RELATIONSHIP_TYPES);

/**
 * Random elements with random relationships between them, valid or not, as an imported model
 * may contain. Later relationships may connect earlier ones.
 */
const randomModel: fc.Arbitrary<RandomModel> = fc
  .record({
    elements: fc.array(elementType, { minLength: 2, maxLength: 8 }),
    relationships: fc.array(
      fc.record({ type: relationshipType, source: fc.nat(), target: fc.nat() }),
      { maxLength: 12 },
    ),
  })
  .map(({ elements, relationships }) => {
    const concepts: ConceptRef[] = elements.map((type, index) => ({ id: `e${index}`, type }));
    const created: RelationshipRef[] = [];
    relationships.forEach((spec, index) => {
      const source = concepts[spec.source % concepts.length];
      const target = concepts[spec.target % concepts.length];
      if (source && target) {
        const relationship = { id: `r${index}`, type: spec.type, source, target };
        created.push(relationship);
        concepts.push(relationship);
      }
    });
    return { concepts, graph: createRelationshipGraph(created) };
  });

/** A random model with a source, a target, and a relationship type to check. */
const query = fc
  .tuple(randomModel, fc.nat(), fc.nat(), relationshipType)
  .map(([model, sourceIndex, targetIndex, type]) => {
    const source = model.concepts[sourceIndex % model.concepts.length];
    const target = model.concepts[targetIndex % model.concepts.length];
    if (!source || !target) {
      throw new Error('a random model has at least two concepts');
    }
    return { graph: model.graph, source, target, type };
  });

function isExempt(relationship: RelationshipRef): boolean {
  return (
    (relationship.source.type === 'Grouping' || relationship.source.type === 'Location') &&
    (relationship.type === 'AggregationRelationship' ||
      relationship.type === 'CompositionRelationship')
  );
}

function hasOtherType(graph: RelationshipGraph, junction: ConceptRef, type: RelationshipType) {
  return getAllRelationshipsForConcept(graph, junction).some(
    (relationship) => !isExempt(relationship) && relationship.type !== type,
  );
}

describe('relationship rules on concepts without relationships', () => {
  it('accept exactly the relationships of the matrix', () => {
    const graph = createRelationshipGraph([]);
    const types: ConceptType[] = [...ELEMENT_TYPES, ...RELATIONSHIP_TYPES];
    const mismatches: string[] = [];
    for (const sourceType of types) {
      for (const targetType of types) {
        const source = { id: 'source', type: sourceType };
        const target = { id: 'target', type: targetType };
        for (const type of RELATIONSHIP_TYPES) {
          if (
            isValidRelationship(graph, source, target, type) !==
            relationshipsMatrix.isValidRelationship(sourceType, targetType, type)
          ) {
            mismatches.push(`${type} ${sourceType} -> ${targetType}`);
          }
        }
        if (
          getValidRelationships(graph, source, target).join() !==
          getValidRelationshipTypes(sourceType, targetType).join()
        ) {
          mismatches.push(`valid relationships ${sourceType} -> ${targetType}`);
        }
      }
      for (const type of RELATIONSHIP_TYPES) {
        if (
          isValidRelationshipStart(graph, { id: 'source', type: sourceType }, type) !==
          relationshipsMatrix.isValidRelationshipStart(sourceType, type)
        ) {
          mismatches.push(`${type} start from ${sourceType}`);
        }
      }
    }
    expect(mismatches).toEqual([]);
  });
});

describe('relationship rules on random models', () => {
  it('never allow what the matrix forbids', () => {
    fc.assert(
      fc.property(query, ({ graph, source, target, type }) => {
        if (isValidRelationship(graph, source, target, type)) {
          expect(relationshipsMatrix.isValidRelationship(source.type, target.type, type)).toBe(
            true,
          );
        }
        if (isValidRelationshipStart(graph, source, type)) {
          expect(relationshipsMatrix.isValidRelationshipStart(source.type, type)).toBe(true);
        }
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('follow the matrix when no junction rule or direct relationship applies', () => {
    fc.assert(
      fc.property(query, ({ graph, source, target, type }) => {
        const sourceRuleApplies = source.type === 'Junction';
        const targetRuleApplies =
          target.type === 'Junction' && !isExempt({ id: '', type, source, target });
        fc.pre(!sourceRuleApplies && !targetRuleApplies);
        fc.pre(!hasDirectRelationship(graph, source, target));
        expect(isValidRelationship(graph, source, target, type)).toBe(
          relationshipsMatrix.isValidRelationship(source.type, target.type, type),
        );
        expect(isValidRelationshipStart(graph, source, type)).toBe(
          relationshipsMatrix.isValidRelationshipStart(source.type, type),
        );
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('keep the relationships of a junction to one type', () => {
    fc.assert(
      fc.property(query, ({ graph, source, target, type }) => {
        if (source.type === 'Junction' && hasOtherType(graph, source, type)) {
          expect(isValidRelationship(graph, source, target, type)).toBe(false);
          expect(isValidRelationshipStart(graph, source, type)).toBe(false);
        }
        if (
          target.type === 'Junction' &&
          !isExempt({ id: '', type, source, target }) &&
          hasOtherType(graph, target, type)
        ) {
          expect(isValidRelationship(graph, source, target, type)).toBe(false);
        }
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('never connect a relationship to its own ends', () => {
    fc.assert(
      fc.property(query, ({ graph, source, target, type }) => {
        expect(hasDirectRelationship(graph, source, target)).toBe(
          hasDirectRelationship(graph, target, source),
        );
        if (hasDirectRelationship(graph, source, target)) {
          expect(isValidRelationship(graph, source, target, type)).toBe(false);
        }
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('list the valid relationships as a subsequence of the matrix types', () => {
    fc.assert(
      fc.property(query, ({ graph, source, target }) => {
        const valid = getValidRelationships(graph, source, target);
        const allowed = getValidRelationshipTypes(source.type, target.type);
        expect(valid).toEqual(allowed.filter((type) => valid.includes(type)));
      }),
      { numRuns: NUM_RUNS },
    );
  });
});

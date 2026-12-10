// The first describe block translates Archi's RelationshipsMatrixTests
// (archi-master/tests/com.archimatetool.model.tests/src/com/archimatetool/model/util/RelationshipsMatrixTests.java).
// The other blocks compare the generated matrix with relationships.xml itself.

import { describe, expect, it } from 'vitest';

import {
  ELEMENT_TYPES,
  MATRIX_RELATIONSHIP_CONCEPT,
  RELATIONSHIP_KEY_LETTERS,
  RELATIONSHIP_MATRIX,
  RELATIONSHIP_MATRIX_VERSION,
  RELATIONSHIP_TYPES,
  RelationshipsMatrix,
  isConceptType,
  relationshipsMatrix as matrix,
  type ConceptType,
  type RelationshipType,
} from '../src/index.ts';
import {
  readArchiModelFile,
  readRelationshipKeysXml,
  readRelationshipsXml,
} from './archi-sources.ts';

describe('RelationshipsMatrix (Archi RelationshipsMatrixTests)', () => {
  it('maps every key letter to a relationship type', () => {
    const keyMap = matrix.getRelationKeyMap();
    expect(keyMap.get('o')).toBe('AssociationRelationship');
    expect(keyMap.size).toBe(11);
  });

  it('getRelationKeys', () => {
    expect(matrix.getRelationKeys('BusinessActor', 'BusinessActor')).toBe('cfgostv');
    expect(matrix.getRelationKeys('BusinessActor', 'Grouping')).toBe('acfginorstv');
  });

  it('isValidRelationshipStart for elements', () => {
    expect(matrix.isValidRelationshipStart('Junction', 'FlowRelationship')).toBe(true);
    expect(matrix.isValidRelationshipStart('Junction', 'TriggeringRelationship')).toBe(true);
    expect(matrix.isValidRelationshipStart('Junction', 'SpecializationRelationship')).toBe(true);
    expect(matrix.isValidRelationshipStart('SystemSoftware', 'FlowRelationship')).toBe(true);
    expect(matrix.isValidRelationshipStart('SystemSoftware', 'AccessRelationship')).toBe(true);
  });

  it('isValidRelationshipStart for relationships', () => {
    for (const source of RELATIONSHIP_TYPES) {
      expect(matrix.isValidRelationshipStart(source, 'AssociationRelationship')).toBe(true);
    }
    for (const source of RELATIONSHIP_TYPES) {
      expect(matrix.isValidRelationshipStart(source, 'InfluenceRelationship')).toBe(false);
    }
  });

  it('isValidRelationship from element to element', () => {
    expect(matrix.isValidRelationship('Junction', 'Junction', 'FlowRelationship')).toBe(true);
    expect(matrix.isValidRelationship('Junction', 'Junction', 'TriggeringRelationship')).toBe(true);
    expect(matrix.isValidRelationship('Junction', 'Junction', 'SpecializationRelationship')).toBe(
      true,
    );
    expect(matrix.isValidRelationship('SystemSoftware', 'SystemSoftware', 'FlowRelationship')).toBe(
      true,
    );
    expect(
      matrix.isValidRelationship('SystemSoftware', 'SystemSoftware', 'AccessRelationship'),
    ).toBe(false);
    expect(matrix.isValidRelationship('Value', 'Junction', 'SpecializationRelationship')).toBe(
      true,
    );
  });

  it('isValidRelationship between a relationship and another concept', () => {
    const association = 'AssociationRelationship';
    // OK from object to relation
    expect(
      matrix.isValidRelationship('BusinessActor', 'CompositionRelationship', association),
    ).toBe(true);
    // OK from relation to object
    expect(
      matrix.isValidRelationship('CompositionRelationship', 'BusinessActor', association),
    ).toBe(true);
    // Not OK from relation -> relation
    expect(
      matrix.isValidRelationship('CompositionRelationship', 'CompositionRelationship', association),
    ).toBe(false);
    // Not OK from relation -> Junction
    expect(matrix.isValidRelationship('CompositionRelationship', 'Junction', association)).toBe(
      false,
    );
    // Not OK from Junction to relation
    expect(matrix.isValidRelationship('Junction', 'CompositionRelationship', association)).toBe(
      false,
    );
  });

  it('getTargetRelations', () => {
    expect(matrix.getTargetRelations('BusinessActor', 'BusinessRole')?.relationships.size).toBe(5);
    // BusinessActor -> any relationship uses the Relationship pseudo concept
    expect(
      matrix.getTargetRelations('BusinessActor', 'AggregationRelationship')?.relationships.size,
    ).toBe(1);
    // Any relationship -> BusinessActor works as well
    expect(
      matrix.getTargetRelations('AggregationRelationship', 'BusinessActor')?.relationships.size,
    ).toBe(1);
  });

  it('getRelationshipDerivation', () => {
    // Archi's relationships.xml has no uppercase (direct) letters yet, so this is always derived.
    expect(
      matrix.getRelationshipDerivation('BusinessActor', 'BusinessActor', 'FlowRelationship'),
    ).toBe('derived');
    expect(
      matrix.getRelationshipDerivation('BusinessActor', 'BusinessActor', 'AccessRelationship'),
    ).toBe('invalid');
  });

  it('getRelationshipsByDerivation for derived relationships', () => {
    expect(matrix.getRelationshipsByDerivation('BusinessActor', 'BusinessActor', true).size).toBe(
      7,
    );
  });

  it('getRelationshipsByDerivation for direct relationships', () => {
    expect(matrix.getRelationshipsByDerivation('BusinessActor', 'BusinessActor', false).size).toBe(
      0,
    );
  });
});

describe('the table of a matrix (not in Archi)', () => {
  it('gives the table it was made from, which makes the same matrix again', () => {
    // A matrix crosses to another process as its table and key letters (issue #446).
    expect(matrix.table()).toEqual(RELATIONSHIP_MATRIX);
    const again = new RelationshipsMatrix(
      structuredClone(matrix.table()),
      Object.fromEntries(matrix.getRelationKeyMap()),
    );
    expect(again.getRelationKeys('BusinessActor', 'Grouping')).toBe('acfginorstv');
    expect(again.getRelationKeyMap()).toEqual(matrix.getRelationKeyMap());
    const own = new RelationshipsMatrix(
      { BusinessActor: { BusinessRole: 'aO' } },
      { a: 'AccessRelationship', o: 'AssociationRelationship' },
    );
    expect(own.table()).toEqual({ BusinessActor: { BusinessRole: 'aO' } });
  });
});

describe('generated relationship matrix against relationships.xml', () => {
  const entries = readRelationshipsXml();
  const keyLetters = readRelationshipKeysXml();
  const xmlKeys = new Map(entries.map((entry) => [`${entry.source}>${entry.target}`, entry]));
  const matrixConcepts: string[] = [...ELEMENT_TYPES, MATRIX_RELATIONSHIP_CONCEPT];

  it('has the version and size of the source', () => {
    expect(readArchiModelFile('model/relationships.xml')).toContain(
      `<relationships version="${RELATIONSHIP_MATRIX_VERSION}">`,
    );
    expect(new Set(entries.map((entry) => entry.source)).size).toBe(62);
    expect(entries).toHaveLength(3844);
    expect(entries.reduce((total, entry) => total + entry.relations.length, 0)).toBe(11_569);
  });

  it('has the key letters of relationships-keys.xml', () => {
    expect(new Map(Object.entries(RELATIONSHIP_KEY_LETTERS))).toEqual(keyLetters);
  });

  it('contains exactly the source and target pairs of relationships.xml', () => {
    const generated = Object.entries(RELATIONSHIP_MATRIX).flatMap(([source, targets]) =>
      Object.entries(targets).map(([target, relations]) => ({ source, target, relations })),
    );
    expect(generated).toEqual(entries);
  });

  it('answers every source, target, and relationship type combination as the source does', () => {
    const mismatches: string[] = [];
    let allowed = 0;
    for (const source of matrixConcepts) {
      for (const target of matrixConcepts) {
        const relations = xmlKeys.get(`${source}>${target}`)?.relations ?? '';
        const sourceType = asConceptType(source);
        const targetType = asConceptType(target);
        if (matrix.getRelationKeys(sourceType, targetType) !== relations) {
          mismatches.push(`keys ${source} -> ${target}`);
        }
        for (const type of RELATIONSHIP_TYPES) {
          const expected = relations.split('').some((letter) => keyLetters.get(letter) === type);
          if (matrix.isValidRelationship(sourceType, targetType, type) !== expected) {
            mismatches.push(`${type} ${source} -> ${target}`);
          }
          if (expected) {
            allowed++;
          }
        }
      }
    }
    expect(mismatches).toEqual([]);
    expect(allowed).toBe(11_569);
  });

  it('looks up every relationship type as the Relationship pseudo concept', () => {
    const mismatches: string[] = [];
    for (const relationship of RELATIONSHIP_TYPES) {
      for (const element of ELEMENT_TYPES) {
        if (
          matrix.getRelationKeys(relationship, element) !==
          xmlKeys.get(`Relationship>${element}`)?.relations
        ) {
          mismatches.push(`${relationship} -> ${element}`);
        }
        if (
          matrix.getRelationKeys(element, relationship) !==
          xmlKeys.get(`${element}>Relationship`)?.relations
        ) {
          mismatches.push(`${element} -> ${relationship}`);
        }
      }
    }
    expect(mismatches).toEqual([]);
  });

  it('allows a relationship start exactly when some target allows that relationship', () => {
    const mismatches: string[] = [];
    for (const source of matrixConcepts) {
      for (const type of RELATIONSHIP_TYPES) {
        const expected = entries.some(
          (entry) =>
            entry.source === source &&
            entry.relations.split('').some((letter) => keyLetters.get(letter) === type),
        );
        if (matrix.isValidRelationshipStart(asConceptType(source), type) !== expected) {
          mismatches.push(`${type} from ${source}`);
        }
      }
    }
    expect(mismatches).toEqual([]);
  });
});

describe('RelationshipsMatrix with other tables', () => {
  const keys: Readonly<Record<string, RelationshipType>> = {
    a: 'AccessRelationship',
    o: 'AssociationRelationship',
  };

  it('treats uppercase key letters as direct relationships', () => {
    const table = new RelationshipsMatrix({ BusinessActor: { BusinessObject: 'Ao' } }, keys);
    expect(
      table.getRelationshipDerivation('BusinessActor', 'BusinessObject', 'AccessRelationship'),
    ).toBe('direct');
    expect(
      table.getRelationshipDerivation('BusinessActor', 'BusinessObject', 'AssociationRelationship'),
    ).toBe('derived');
    expect([
      ...table.getRelationshipsByDerivation('BusinessActor', 'BusinessObject', false),
    ]).toEqual(['AccessRelationship']);
  });

  it('returns nothing for pairs that are not in the table', () => {
    const table = new RelationshipsMatrix({ BusinessActor: { BusinessObject: 'a' } }, keys);
    expect(table.getRelationKeys('BusinessObject', 'BusinessActor')).toBe('');
    expect(table.isValidRelationshipStart('BusinessObject', 'AccessRelationship')).toBe(false);
    expect(table.getTargetRelations('BusinessActor', 'BusinessRole')).toBeUndefined();
  });

  it('rejects unknown and duplicate key letters', () => {
    expect(() => new RelationshipsMatrix({ BusinessActor: { BusinessObject: 'x' } }, keys)).toThrow(
      "Unknown key 'x' for BusinessActor -> BusinessObject",
    );
    expect(
      () => new RelationshipsMatrix({ BusinessActor: { BusinessObject: 'aA' } }, keys),
    ).toThrow("Duplicate key 'A' for BusinessActor -> BusinessObject");
  });
});

/** The matrix pseudo concept stands for any relationship type; use one as its representative. */
function asConceptType(concept: string): ConceptType {
  if (concept === MATRIX_RELATIONSHIP_CONCEPT) {
    return 'AssociationRelationship';
  }
  if (!isConceptType(concept)) {
    throw new Error(`Unknown concept type ${concept}`);
  }
  return concept;
}

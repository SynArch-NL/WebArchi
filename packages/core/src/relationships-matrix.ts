// Port of com.archimatetool.model.util.RelationshipsMatrix from Archi
// (archi-master/com.archimatetool.model/src/com/archimatetool/model/util/RelationshipsMatrix.java),
// MIT licence; see THIRD_PARTY_NOTICES.md.
//
// Deviations from Archi:
// - The matrix comes from the generated table in generated/metamodel.ts instead of being parsed
//   from relationships.xml at runtime. Unknown or duplicate key letters throw instead of being
//   logged and skipped.
// - Concept types are passed as type names instead of EClasses.

import {
  MATRIX_RELATIONSHIP_CONCEPT,
  RELATIONSHIP_KEY_LETTERS,
  RELATIONSHIP_MATRIX,
  type ConceptType,
  type MatrixConcept,
  type RelationshipType,
} from './generated/metamodel.ts';
import { isRelationshipType } from './metamodel.ts';

/** Whether a relationship between two concept types is allowed as a direct or derived one. */
export type RelationshipDerivation = 'direct' | 'derived' | 'invalid';

/** The allowed relationships from one source concept type to one target concept type. */
export interface TargetRelations {
  /** The key letters as in `relationships.xml`, for example `fotv`. */
  readonly keys: string;
  /** The allowed relationship types, mapped to `true` when derived and `false` when direct. */
  readonly relationships: ReadonlyMap<RelationshipType, boolean>;
}

export type RelationshipMatrixTable = Readonly<
  Partial<Record<MatrixConcept, Readonly<Partial<Record<MatrixConcept, string>>>>>
>;

function isLowerCaseLetter(letter: string): boolean {
  return letter !== letter.toUpperCase() && letter === letter.toLowerCase();
}

export class RelationshipsMatrix {
  readonly #keyLetters: ReadonlyMap<string, RelationshipType>;
  readonly #matrix: ReadonlyMap<string, ReadonlyMap<string, TargetRelations>>;

  constructor(
    table: RelationshipMatrixTable,
    keyLetters: Readonly<Record<string, RelationshipType>>,
  ) {
    this.#keyLetters = new Map(
      Object.entries(keyLetters).map(([letter, type]) => [letter.toLowerCase(), type]),
    );

    const matrix = new Map<string, ReadonlyMap<string, TargetRelations>>();
    for (const [source, targets] of Object.entries(table)) {
      const targetMap = new Map<string, TargetRelations>();
      for (const [target, keys] of Object.entries(targets)) {
        const relationships = new Map<RelationshipType, boolean>();
        for (const letter of keys) {
          const type = this.#keyLetters.get(letter.toLowerCase());
          if (type === undefined) {
            throw new Error(`Unknown key '${letter}' for ${source} -> ${target}`);
          }
          if (relationships.has(type)) {
            throw new Error(`Duplicate key '${letter}' for ${source} -> ${target}`);
          }
          // A lowercase letter is a derived relationship, an uppercase letter a direct one.
          relationships.set(type, isLowerCaseLetter(letter));
        }
        targetMap.set(target, { keys, relationships });
      }
      matrix.set(source, targetMap);
    }
    this.#matrix = matrix;
  }

  /** The key letter -> relationship type mapping, for example `o` -> `AssociationRelationship`. */
  getRelationKeyMap(): ReadonlyMap<string, RelationshipType> {
    return this.#keyLetters;
  }

  /**
   * The table that the matrix was made from, so that the same matrix can be made in another
   * process with {@link getRelationKeyMap} (`new RelationshipsMatrix(matrix.table(),
   * Object.fromEntries(matrix.getRelationKeyMap()))`), as the CSV import does (issue #446): the
   * private fields of an instance do not cross a structured clone. Not in Archi.
   */
  table(): RelationshipMatrixTable {
    const table: Partial<Record<string, Partial<Record<string, string>>>> = {};
    for (const [source, targets] of this.#matrix) {
      const row: Partial<Record<string, string>> = {};
      for (const [target, { keys }] of targets) {
        row[target] = keys;
      }
      table[source] = row;
    }
    return table;
  }

  /** The key letters (`cfgostv`) from `sourceType` to `targetType`, or `''` if there are none. */
  getRelationKeys(sourceType: ConceptType, targetType: ConceptType): string {
    return this.getTargetRelations(sourceType, targetType)?.keys ?? '';
  }

  /** True if `relationshipType` may start from `sourceType` to at least one target type. */
  isValidRelationshipStart(sourceType: ConceptType, relationshipType: RelationshipType): boolean {
    const targets = this.#matrix.get(toMatrixConcept(sourceType));
    if (targets === undefined) {
      return false;
    }
    for (const relations of targets.values()) {
      if (relations.relationships.has(relationshipType)) {
        return true;
      }
    }
    return false;
  }

  /** True if `relationshipType` is allowed from `sourceType` to `targetType`. */
  isValidRelationship(
    sourceType: ConceptType,
    targetType: ConceptType,
    relationshipType: RelationshipType,
  ): boolean {
    return (
      this.getTargetRelations(sourceType, targetType)?.relationships.has(relationshipType) ?? false
    );
  }

  /**
   * Whether `relationshipType` from `sourceType` to `targetType` is a direct or a derived
   * relationship. Archi's `relationships.xml` has no uppercase (direct) letters yet, so every
   * allowed relationship is currently derived.
   */
  getRelationshipDerivation(
    sourceType: ConceptType,
    targetType: ConceptType,
    relationshipType: RelationshipType,
  ): RelationshipDerivation {
    const derived = this.getTargetRelations(sourceType, targetType)?.relationships.get(
      relationshipType,
    );
    if (derived === undefined) {
      return 'invalid';
    }
    return derived ? 'derived' : 'direct';
  }

  /** The allowed relationship types from `sourceType` to `targetType` that are (not) derived. */
  getRelationshipsByDerivation(
    sourceType: ConceptType,
    targetType: ConceptType,
    derived: boolean,
  ): ReadonlySet<RelationshipType> {
    const result = new Set<RelationshipType>();
    for (const [type, isDerived] of this.getTargetRelations(sourceType, targetType)
      ?.relationships ?? []) {
      if (isDerived === derived) {
        result.add(type);
      }
    }
    return result;
  }

  /** The allowed relationships from `sourceType` to `targetType`, if the matrix has the pair. */
  getTargetRelations(
    sourceType: ConceptType,
    targetType: ConceptType,
  ): TargetRelations | undefined {
    return this.#matrix.get(toMatrixConcept(sourceType))?.get(toMatrixConcept(targetType));
  }
}

/** Every relationship type is looked up as the pseudo concept `Relationship`. */
function toMatrixConcept(type: ConceptType): MatrixConcept {
  return isRelationshipType(type) ? MATRIX_RELATIONSHIP_CONCEPT : type;
}

/** The relationship matrix of Archi's `relationships.xml`. */
export const relationshipsMatrix = new RelationshipsMatrix(
  RELATIONSHIP_MATRIX,
  RELATIONSHIP_KEY_LETTERS,
);

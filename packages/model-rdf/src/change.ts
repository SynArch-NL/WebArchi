// The difference between the stored triples of a part of a model and the triples it should have:
// the triples to delete, by their stored ID, and the triples to insert, as one transaction of an
// edit (ADR-0014). A triple that stays is neither deleted nor inserted, so it keeps its ID.

import type { RdfTriple } from './triples.ts';

/** A stored triple with its ID in the store, by which a transaction deletes it. */
export interface StoredRdfTriple {
  readonly id: string;
  readonly triple: RdfTriple;
}

export interface TripleChangeSet {
  /** The IDs of the stored triples that the part no longer has. */
  readonly deleteIds: readonly string[];
  /** The triples that the part gets, without those it already has. */
  readonly insert: readonly RdfTriple[];
}

/** One key per triple, equal for equal subject, predicate, and object with its datatype. */
function keyOf(triple: RdfTriple): string {
  const { object } = triple;
  return JSON.stringify([
    triple.subject,
    triple.predicate,
    object.termType,
    object.value,
    object.termType === 'literal' ? object.datatype : null,
  ]);
}

/**
 * Changes the stored triples into the next ones. The stored triples are those of the resources
 * that the edit rewrites, all of them; a stored triple that the next triples lack is deleted. A
 * triple stored twice is deleted once more than it is kept, and a triple listed twice in the next
 * triples is inserted once.
 */
export function tripleChange(
  stored: readonly StoredRdfTriple[],
  next: readonly RdfTriple[],
): TripleChangeSet {
  const wanted = new Map<string, RdfTriple>();
  for (const triple of next) {
    wanted.set(keyOf(triple), triple);
  }
  const kept = new Set<string>();
  const deleteIds: string[] = [];
  for (const { id, triple } of stored) {
    const key = keyOf(triple);
    if (wanted.has(key) && !kept.has(key)) {
      kept.add(key);
    } else {
      deleteIds.push(id);
    }
  }
  const insert = [...wanted].filter(([key]) => !kept.has(key)).map(([, triple]) => triple);
  return { deleteIds, insert };
}

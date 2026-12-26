// What the app-api reads in the stored triples of one subject, whatever they are of: a resource of
// a model, a template, a user, or a grant.

/** The parts of a stored triple that name a value: its predicate and the raw value of its object. */
interface StoredValue {
  readonly predicate: string;
  readonly object: string;
}

/**
 * The value of a predicate among the triples of one subject, or `undefined` when it has none; of
 * several values, the first in the order of the triples.
 */
export function valueOf(triples: readonly StoredValue[], predicate: string): string | undefined {
  return triples.find((triple) => triple.predicate === predicate)?.object;
}

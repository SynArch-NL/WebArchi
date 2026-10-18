/**
 * The version of an object of a stored model (ADR-0014): a hash of the stored triples of the
 * object's own resource and of the resources it owns without an Archi ID (its properties,
 * features, and bendpoints, and for the model its metadata). Contained objects with their own
 * Archi ID, such as the concepts of a folder, have their own version. Only the triples of the
 * mapping count, so the import provenance and the last change of the model do not change it.
 *
 * The hash is over the content of the triples, not their IDs, so an operation knows the new version
 * from what it wrote, and an object whose content returns to an earlier state gets its earlier
 * version: no edit of it can be lost.
 */

import { createHash } from 'node:crypto';

import { RDF_CLASSES, RDF_TERMS } from '@webarchi/core';
import { isOwnedBy, storedObject, type RdfTriple, type StoredRdfTriple } from '@webarchi/model-rdf';

import type { StoredTriple } from '../healthydata/client.ts';

/** The classes of the mapping: those of the objects, the model, and the images. */
const MAPPED_CLASSES: ReadonlySet<string> = new Set([
  ...Object.values(RDF_CLASSES).map((mapping) => mapping.iri),
  RDF_TERMS.modelClass,
  RDF_TERMS.imageClass,
]);

/**
 * The stored triples of the mapping, with their IDs; other predicates are left out, and so are
 * classes outside the mapping, such as `mdl:Template` of a template (ADR-0007): an edit that
 * writes an object anew, the model included, keeps them as it keeps the provenance.
 */
export function storedRdf(triples: Iterable<StoredTriple>): StoredRdfTriple[] {
  const result: StoredRdfTriple[] = [];
  for (const { id, subject, predicate, object } of triples) {
    if (predicate === RDF_TERMS.type && !MAPPED_CLASSES.has(object)) {
      continue;
    }
    const term = storedObject(predicate, object);
    if (term !== undefined) {
      result.push({ id, triple: { subject, predicate, object: term } });
    }
  }
  return result;
}

/** Whether a triple belongs to the object: its own resource, or one it owns. */
export function belongsTo(owner: string, subject: string): boolean {
  return subject === owner || isOwnedBy(subject, owner);
}

/** The version of the object `owner` from triples that hold at least all of its own. */
export function objectVersion(owner: string, triples: Iterable<RdfTriple>): string {
  const keys: string[] = [];
  for (const triple of triples) {
    if (belongsTo(owner, triple.subject)) {
      const { object } = triple;
      keys.push(
        JSON.stringify([
          triple.subject,
          triple.predicate,
          object.termType,
          object.value,
          object.termType === 'literal' ? object.datatype : null,
        ]),
      );
    }
  }
  keys.sort();
  return createHash('sha256').update(keys.join('\n')).digest('hex').slice(0, 32);
}

/** The version of an object from stored triples, as a read model answers it. */
export function storedVersion(owner: string, triples: Iterable<StoredTriple>): string {
  return objectVersion(
    owner,
    storedRdf(triples).map(({ triple }) => triple),
  );
}

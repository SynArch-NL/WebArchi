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
import {
  isOwnedBy,
  ownersOf,
  storedObject,
  type RdfObject,
  type RdfTriple,
  type StoredRdfTriple,
} from '@webarchi/model-rdf';

import type { StoredTriple } from '../healthydata/client.ts';

/** The classes of the mapping: those of the objects, the model, and the images. */
const MAPPED_CLASSES: ReadonlySet<string> = new Set([
  ...Object.values(RDF_CLASSES).map((mapping) => mapping.iri),
  RDF_TERMS.modelClass,
  RDF_TERMS.imageClass,
]);

/** The object of a stored triple outside the mapping that its caller reads too, by its raw value. */
export type ExtraObject = (predicate: string, raw: string) => RdfObject | undefined;

/**
 * A stored triple as RDF, or `undefined` for one outside the mapping that `extra` does not read:
 * one of another predicate, or a class outside the mapping, such as `mdl:Template` of a template
 * (ADR-0007). An edit that writes an object anew, the model included, keeps those as it keeps the
 * provenance.
 */
function rdfTriple(
  { subject, predicate, object }: StoredTriple,
  extra?: ExtraObject,
): RdfTriple | undefined {
  const mapped =
    predicate === RDF_TERMS.type && !MAPPED_CLASSES.has(object)
      ? undefined
      : storedObject(predicate, object);
  const term = mapped ?? extra?.(predicate, object);
  return term === undefined ? undefined : { subject, predicate, object: term };
}

/** The stored triples of the mapping as RDF, and those that `extra` reads. */
export function rdfOf(triples: Iterable<StoredTriple>, extra?: ExtraObject): RdfTriple[] {
  const result: RdfTriple[] = [];
  for (const stored of triples) {
    const triple = rdfTriple(stored, extra);
    if (triple !== undefined) {
      result.push(triple);
    }
  }
  return result;
}

/** The stored triples of the mapping as RDF, with the IDs by which a change deletes them. */
export function storedRdf(triples: Iterable<StoredTriple>): StoredRdfTriple[] {
  const result: StoredRdfTriple[] = [];
  for (const stored of triples) {
    const triple = rdfTriple(stored);
    if (triple !== undefined) {
      result.push({ id: stored.id, triple });
    }
  }
  return result;
}

/** Whether a triple belongs to the object: its own resource, or one it owns. */
export function belongsTo(owner: string, subject: string): boolean {
  return subject === owner || isOwnedBy(subject, owner);
}

/** The key of a triple in the hash of a version. */
function versionKey(triple: RdfTriple): string {
  const { object } = triple;
  return JSON.stringify([
    triple.subject,
    triple.predicate,
    object.termType,
    object.value,
    object.termType === 'literal' ? object.datatype : null,
  ]);
}

function versionOfKeys(keys: string[]): string {
  keys.sort();
  return createHash('sha256').update(keys.join('\n')).digest('hex').slice(0, 32);
}

/** The version of the whole content of a model: a hash of all triples of its mapping. */
export function contentVersion(triples: Iterable<RdfTriple>): string {
  return versionOfKeys(Array.from(triples, versionKey));
}

/** The version of the object `owner` from triples that hold at least all of its own. */
export function objectVersion(owner: string, triples: Iterable<RdfTriple>): string {
  const keys: string[] = [];
  for (const triple of triples) {
    if (belongsTo(owner, triple.subject)) {
      keys.push(versionKey(triple));
    }
  }
  return versionOfKeys(keys);
}

/**
 * The version of each of the objects `owners` from triples that hold at least all of their own,
 * by owner, as {@link objectVersion} gives each: in one pass over the triples, so that the cost
 * follows the triples and not the triples times the owners (issue #359). A triple goes to each
 * owner that it belongs to (`ownersOf`): its subject, and an owner above it in its IRI that owns it.
 */
export function objectVersions(
  owners: Iterable<string>,
  triples: Iterable<RdfTriple>,
): Map<string, string> {
  const keys = new Map<string, string[]>();
  for (const owner of owners) {
    keys.set(owner, []);
  }
  for (const triple of triples) {
    let key: string | undefined;
    for (const owner of ownersOf(triple.subject)) {
      const list = keys.get(owner);
      if (list !== undefined) {
        key ??= versionKey(triple);
        list.push(key);
      }
    }
  }
  return new Map([...keys].map(([owner, list]) => [owner, versionOfKeys(list)]));
}

/** The version of each of the objects `owners` from stored triples, as a read model answers it. */
export function storedVersions(
  owners: Iterable<string>,
  triples: Iterable<StoredTriple>,
): Map<string, string> {
  return objectVersions(owners, rdfOf(triples));
}

/** The version of an object from stored triples, as a read model answers it. */
export function storedVersion(owner: string, triples: Iterable<StoredTriple>): string {
  return objectVersion(owner, rdfOf(triples));
}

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
 *
 * The order of an object's features is no part of its content: they are found by their names, and a
 * value that is set back to its default leaves the list, so that its Undo adds it at the end, as
 * Archi does (`FeaturesEList.putString`). A version takes them in the order of their names
 * (issue #645).
 */

import { createHash } from 'node:crypto';

import { RDF_CLASSES, RDF_TERMS } from '@webarchi/core';
import {
  featureIri,
  isOwnedBy,
  ownerOfFeature,
  ownersOf,
  storedObject,
  type RdfObject,
  type RdfTriple,
  type StoredRdfTriple,
} from '@webarchi/model-rdf';

import type { StoredTriple } from '../healthydata/client.ts';
import { predicateOf } from './mapping.ts';

/** The classes of the mapping: those of the objects, the model, and the images. */
const MAPPED_CLASSES: ReadonlySet<string> = new Set([
  ...Object.values(RDF_CLASSES).map((mapping) => mapping.iri),
  RDF_TERMS.modelClass,
  RDF_TERMS.imageClass,
]);

const FEATURE_NAME = predicateOf('Feature.name');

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

/** A feature of an object by its triples, with what its place among the others follows from. */
interface StoredFeature {
  readonly triples: RdfTriple[];
  name: string;
  position: number;
}

/**
 * The triples with the features of each object numbered in the order of their names, in their IRIs
 * and their places, whatever their order as stored. Features of one name, which a file can hold,
 * keep their order among themselves, as the first of them is the one that counts. So features that
 * stand in this order already, such as a single one, are left as they are, and their object has the
 * hash of its triples as stored.
 */
function withFeaturesByName(triples: Iterable<RdfTriple>): RdfTriple[] {
  const result: RdfTriple[] = [];
  const features = new Map<string, Map<string, StoredFeature>>();
  for (const triple of triples) {
    const { subject, predicate, object } = triple;
    const owner = ownerOfFeature(subject);
    if (owner === undefined) {
      result.push(triple);
      continue;
    }
    const own = features.get(owner) ?? new Map<string, StoredFeature>();
    features.set(owner, own);
    const feature = own.get(subject) ?? { triples: [], name: '', position: 0 };
    own.set(subject, feature);
    feature.triples.push(triple);
    if (predicate === FEATURE_NAME) {
      feature.name = object.value;
    } else if (predicate === RDF_TERMS.position) {
      feature.position = Number(object.value);
    }
  }
  for (const [owner, own] of features) {
    const byName = [...own.values()].sort((a, b) =>
      a.name === b.name ? a.position - b.position : a.name < b.name ? -1 : 1,
    );
    for (const [index, feature] of byName.entries()) {
      const subject = featureIri(owner, index);
      for (const { predicate, object } of feature.triples) {
        result.push({
          subject,
          predicate,
          object: predicate === RDF_TERMS.position ? { ...object, value: String(index) } : object,
        });
      }
    }
  }
  return result;
}

function versionOf(triples: Iterable<RdfTriple>): string {
  const keys = withFeaturesByName(triples).map(versionKey).sort();
  return createHash('sha256').update(keys.join('\n')).digest('hex').slice(0, 32);
}

/** The version of the whole content of a model: a hash of all triples of its mapping. */
export function contentVersion(triples: Iterable<RdfTriple>): string {
  return versionOf(triples);
}

/** The version of the object `owner` from triples that hold at least all of its own. */
export function objectVersion(owner: string, triples: Iterable<RdfTriple>): string {
  const own: RdfTriple[] = [];
  for (const triple of triples) {
    if (belongsTo(owner, triple.subject)) {
      own.push(triple);
    }
  }
  return versionOf(own);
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
  const own = new Map<string, RdfTriple[]>();
  for (const owner of owners) {
    own.set(owner, []);
  }
  for (const triple of triples) {
    for (const owner of ownersOf(triple.subject)) {
      own.get(owner)?.push(triple);
    }
  }
  return new Map([...own].map(([owner, list]) => [owner, versionOf(list)]));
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

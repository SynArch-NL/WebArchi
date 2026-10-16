/**
 * Lookups in the RDF mapping that the editor and the deletion share: the class of a stored resource,
 * the predicate of a feature, and the chunks in which a large set of objects is searched.
 */

import { RDF_CLASSES, RDF_FEATURES, isSubtypeOf, type RdfClassMapping } from '@webarchi/core';

/** The mapped classes by their IRI, with their names. */
export const CLASS_BY_IRI: ReadonlyMap<string, readonly [string, RdfClassMapping]> = new Map(
  Object.entries(RDF_CLASSES as Readonly<Record<string, RdfClassMapping>>).map(
    ([name, mapping]) => [mapping.iri, [name, mapping] as const],
  ),
);

/** The classes of the objects without an Archi ID: properties, features, bendpoints, metadata. */
export const OWNED_CLASSES: readonly string[] = Object.values(
  RDF_CLASSES as Readonly<Record<string, RdfClassMapping>>,
)
  .filter((mapping) => mapping.iriKind === undefined)
  .map((mapping) => mapping.iri);

/**
 * The classes of the objects that can show an image by its path: the diagram objects with an image
 * and specializations (`DiagramModelImageProvider`), not the images themselves.
 */
export const IMAGE_USER_CLASSES: readonly string[] = Object.entries(
  RDF_CLASSES as Readonly<Record<string, RdfClassMapping>>,
)
  .filter(([name]) => isSubtypeOf(name, 'DiagramModelImageProvider'))
  .map(([, mapping]) => mapping.iri);

/** The predicate of a stored feature, such as `ArchimateRelationship.source`. */
export function predicateOf(feature: string): string {
  const mapping = RDF_FEATURES[feature];
  if (mapping === undefined || !('predicate' in mapping)) {
    throw new Error(`The RDF mapping stores no predicate for ${feature}`);
  }
  return mapping.predicate;
}

/** A search covers at most this many objects; larger sets are searched in parallel chunks. */
export const CHUNK = 200;

export function chunked<T>(items: readonly T[]): T[][] {
  const chunks: T[][] = [];
  for (let start = 0; start < items.length; start += CHUNK) {
    chunks.push(items.slice(start, start + CHUNK));
  }
  return chunks;
}

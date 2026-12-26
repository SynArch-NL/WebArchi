/**
 * The queries of a stored model over a Trilibre client (ADR-0011), which the reader, the editor,
 * and the deletion share (issue #315): resources by what they refer to, by their Archi IDs, and by
 * what contains them, and everything within a resource. They only read, know nothing of what is
 * asked of them, and throw what the client throws; a caller makes its own error of a failure
 * (`storage-failure.ts`).
 *
 * A large set of objects is searched in chunks, at once: Trilibre pages each search one page at
 * a time, so one search over thousands of objects is a long chain of calls, and it refuses a search
 * over more objects than its limit (10,000 by default). How many calls are open at the same time is
 * the client's to hold (`withinPermits` of `healthydata/permits.ts`), as a compound asks through an
 * overlay of it.
 */

import { RDF_TERMS } from '@webarchi/core';
import { archiIdOf } from '@webarchi/model-rdf';

import type {
  HealthyDataClient,
  SearchObject,
  SubjectGraph,
  SubjectPattern,
} from '../healthydata/client.ts';
import { ARCHI_ID, OWNED_CLASSES } from './mapping.ts';

/** A search covers at most this many objects; a larger set is searched in chunks, at once. */
export const CHUNK = 200;

/** An IRI as the object of a pattern. */
export const iriObject = (value: string): SearchObject => ({ termType: 'iri', value });

/** A text as the object of a pattern; without its datatype, Trilibre reads `"2"` as a number. */
export const textObject = (value: string): SearchObject => ({
  termType: 'literal',
  value,
  datatype: 'xsd:string',
});

/** The resources of a model, the model itself aside. */
export const inModel = (model: string): SubjectPattern => ({
  predicate: RDF_TERMS.model,
  objects: [iriObject(model)],
});

/** The resources of one of the classes, by their IRIs. */
export const ofClasses = (classes: readonly string[]): SubjectPattern => ({
  predicate: RDF_TERMS.type,
  objects: classes.map(iriObject),
});

/** The queries, each of which a caller may take on its own. */
export interface ModelQueries {
  /**
   * The subjects that match `fixed` and have one of `objects` for `predicate`, each once: one
   * search per chunk of objects, at once. No objects make no call.
   */
  readonly searchByObjects: (
    fixed: readonly SubjectPattern[],
    predicate: string,
    objects: readonly SearchObject[],
  ) => Promise<SubjectGraph[]>;
  /** The resources of the model with the Archi IDs; an ID that none has is left out. */
  readonly resourcesById: (model: string, archiIds: Iterable<string>) => Promise<SubjectGraph[]>;
  /** The same by their IDs: one resource for each ID that the model holds. */
  readonly byIds: (model: string, archiIds: Iterable<string>) => Promise<Map<string, SubjectGraph>>;
  /** The resources of the model at the IRIs, found by the Archi IDs in them; others are left out. */
  readonly resourcesAt: (model: string, iris: Iterable<string>) => Promise<SubjectGraph[]>;
  /** What the containers hold, or what they hold of the classes, by their IRIs. */
  readonly contentsOf: (
    containers: readonly string[],
    classes?: readonly string[],
  ) => Promise<SubjectGraph[]>;
  /** What the containers hold without an Archi ID: properties, features, bendpoints, metadata. */
  readonly ownedBy: (containers: readonly string[]) => Promise<SubjectGraph[]>;
  /**
   * The given resources with everything that they contain, level by level: one search per level, in
   * chunks. A resource without an Archi ID (a bendpoint, property, or feature) contains nothing, so
   * it ends the descent. `reached` is told every level, the given resources first, once the search
   * of the next has begun, so that what it asks for is read beside that search and does not hold
   * the permits before it.
   */
  readonly subtreeOf: (
    model: string,
    roots: readonly SubjectGraph[],
    reached?: (level: readonly SubjectGraph[]) => void,
  ) => Promise<SubjectGraph[]>;
}

function chunked<T>(items: readonly T[]): T[][] {
  const chunks: T[][] = [];
  for (let start = 0; start < items.length; start += CHUNK) {
    chunks.push(items.slice(start, start + CHUNK));
  }
  return chunks;
}

export function modelQueries(
  client: Pick<HealthyDataClient, 'subjectGraphsMatching'>,
): ModelQueries {
  /** The subjects of one search per chunk of objects, each once, as one search answers them. */
  async function inChunks(
    objects: readonly SearchObject[],
    patternsOf: (chunk: readonly SearchObject[]) => readonly SubjectPattern[],
  ): Promise<SubjectGraph[]> {
    const found = await Promise.all(
      chunked(objects).map((chunk) => client.subjectGraphsMatching(patternsOf(chunk))),
    );
    // A subject with several values of the predicate is found by the chunk of each.
    return found.length === 1
      ? (found[0] ?? [])
      : [...new Map(found.flat().map((graph) => [graph.subject, graph])).values()];
  }

  const searchByObjects: ModelQueries['searchByObjects'] = (fixed, predicate, objects) =>
    inChunks(objects, (chunk) => [...fixed, { predicate, objects: chunk }]);

  const contentsOf: ModelQueries['contentsOf'] = (containers, classes) =>
    inChunks(containers.map(iriObject), (chunk) => [
      { predicate: RDF_TERMS.container, objects: chunk },
      ...(classes === undefined ? [] : [ofClasses(classes)]),
    ]);

  const resourcesById: ModelQueries['resourcesById'] = (model, archiIds) =>
    searchByObjects([inModel(model)], ARCHI_ID, [...new Set(archiIds)].map(textObject));

  return {
    searchByObjects,
    resourcesById,

    async byIds(model, archiIds) {
      const graphs = await resourcesById(model, archiIds);
      return new Map(
        graphs.flatMap((graph) => {
          const id = archiIdOf(model, graph.subject);
          return id === undefined ? [] : [[id, graph] as const];
        }),
      );
    },

    resourcesAt: (model, iris) =>
      resourcesById(
        model,
        [...iris].flatMap((iri) => archiIdOf(model, iri) ?? []),
      ),

    contentsOf,
    ownedBy: (containers) => contentsOf(containers, OWNED_CLASSES),

    async subtreeOf(model, roots, reached = () => undefined) {
      const graphs = [...roots];
      let level = roots;
      for (;;) {
        const containers = level
          .map((graph) => graph.subject)
          .filter((subject) => archiIdOf(model, subject) !== undefined);
        const next = containers.length === 0 ? undefined : contentsOf(containers);
        reached(level);
        if (next === undefined) {
          return graphs;
        }
        level = await next;
        graphs.push(...level);
      }
    },
  };
}

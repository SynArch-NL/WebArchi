/**
 * A HealthyData client whose reads see a pending change, for compound operations (ADR-0014): each
 * operation of a compound is built against the state that the ones before it leave, and the
 * compound writes the sum of their changes in one transaction.
 *
 * The pending change is the sum so far: the stored triples it deletes, by ID, and the triples it
 * inserts, with IDs of their own. A later operation that deletes an inserted triple, such as the
 * last change of the model that every operation replaces, takes it out of the inserts again.
 *
 * The stored triples of a subject are read once per compound: HealthyData does not change them
 * during the build, or the commit fails on its state hash and the compound is built again. So the
 * subjects that the pending change alters, which every later search checks, cost no new call.
 */

import { RDF_TERMS } from '@webarchi/core';

import type {
  HealthyDataClient,
  StoredTriple,
  SubjectGraph,
  SubjectPattern,
  TripleChange,
  TripleInput,
} from '../healthydata/client.ts';

/**
 * The overlays made so far. Each one numbers its inserts under a prefix of its own, so that an
 * overlay over another one (a paste or a reconnect within a compound) tells its own inserts from
 * the other's, whose IDs it reads as stored.
 */
let overlays = 0;

export interface Overlay {
  /** Reads through HealthyData, as if the pending change were applied. */
  readonly client: HealthyDataClient;
  /**
   * Adds a change, built against the reads of this overlay, to the pending change. `created` names
   * subjects that the change creates and HealthyData does not hold, such as the resources of a
   * restore that found none of its objects stored: a later search needs no read of them.
   */
  apply(change: TripleChange, created?: Iterable<string>): void;
  /** The pending change as one transaction. */
  change(): TripleChange;
}

function matches(triples: readonly StoredTriple[], patterns: readonly SubjectPattern[]): boolean {
  return patterns.every((pattern) =>
    triples.some(
      (triple) =>
        triple.predicate === pattern.predicate &&
        pattern.objects.some((object) => object.value === triple.object),
    ),
  );
}

export function overlayClient(client: HealthyDataClient): Overlay {
  const pending = `pending:${String(++overlays)}:`;
  const deleted = new Set<string>();
  const inserted = new Map<
    string,
    { readonly stored: StoredTriple; readonly input: TripleInput }
  >();
  /** The subject of every stored triple that a read returned, by ID. */
  const subjects = new Map<string, string>();
  let next = 0;

  /** The stored triples of a subject, as HealthyData answered them, by subject. */
  const graphs = new Map<string, Promise<readonly StoredTriple[]>>();
  const seen = (triples: readonly StoredTriple[]) => {
    for (const triple of triples) {
      subjects.set(triple.id, triple.subject);
    }
  };
  const storedOf = (subject: string): Promise<readonly StoredTriple[]> => {
    let graph = graphs.get(subject);
    if (graph === undefined) {
      graph = client.triplesOfSubject(subject).then((stored) => {
        seen(stored);
        return stored;
      });
      graphs.set(subject, graph);
    }
    return graph;
  };
  /** The subjects whose stored triples the pending change alters. */
  const touched = () => {
    const result = new Set<string>();
    for (const id of deleted) {
      const subject = subjects.get(id);
      if (subject !== undefined) {
        result.add(subject);
      }
    }
    for (const { stored } of inserted.values()) {
      result.add(stored.subject);
    }
    return result;
  };
  const overlaid = (subject: string, stored: readonly StoredTriple[]): StoredTriple[] => [
    ...stored.filter((triple) => !deleted.has(triple.id)),
    ...[...inserted.values()]
      .filter(({ stored: triple }) => triple.subject === subject)
      .map(({ stored: triple }) => triple),
  ];

  async function triplesOfSubject(subject: string): Promise<StoredTriple[]> {
    return overlaid(subject, await storedOf(subject));
  }

  async function subjectGraphsMatching(
    patterns: readonly SubjectPattern[],
  ): Promise<SubjectGraph[]> {
    if (patterns.some((pattern) => pattern.objects.length === 0)) {
      return [];
    }
    const found = await client.subjectGraphsMatching(patterns);
    const changed = touched();
    const result: SubjectGraph[] = [];
    for (const graph of found) {
      seen(graph.triples);
      // A search answers whole subject graphs, so a later read of the subject needs no call.
      if (!graphs.has(graph.subject)) {
        graphs.set(graph.subject, Promise.resolve(graph.triples));
      }
      if (!changed.has(graph.subject)) {
        result.push(graph);
      }
    }
    // A subject that the pending change alters matches by its triples after the change.
    for (const subject of changed) {
      const graph = found.find((item) => item.subject === subject);
      const triples =
        graph === undefined ? await triplesOfSubject(subject) : overlaid(subject, graph.triples);
      if (triples.length > 0 && matches(triples, patterns)) {
        result.push({ subject, triples });
      }
    }
    return result;
  }

  return {
    client: {
      ...client,
      triplesOfSubject,
      subjectGraphsMatching,
      subjectGraphsOfType: (type) =>
        subjectGraphsMatching([
          { predicate: RDF_TERMS.type, objects: [{ termType: 'iri', value: type }] },
        ]),
      subjectGraphsWith: (predicate, objectIri) =>
        subjectGraphsMatching([{ predicate, objects: [{ termType: 'iri', value: objectIri }] }]),
      async triplesWithPredicate(predicate) {
        const stored = await client.triplesWithPredicate(predicate);
        seen(stored);
        return [
          ...stored.filter((triple) => !deleted.has(triple.id)),
          ...[...inserted.values()]
            .filter(({ stored: triple }) => triple.predicate === predicate)
            .map(({ stored: triple }) => triple),
        ];
      },
    },
    apply(change, created = []) {
      for (const subject of created) {
        if (!graphs.has(subject)) {
          graphs.set(subject, Promise.resolve([]));
        }
      }
      for (const id of change.deleteTripleIds) {
        if (id.startsWith(pending)) {
          inserted.delete(id);
        } else {
          deleted.add(id);
        }
      }
      for (const input of change.insert) {
        const id = `${pending}${String(++next)}`;
        inserted.set(id, {
          stored: {
            id,
            subject: input.subject.value,
            predicate: input.predicate.value,
            object: input.object.value,
          },
          input,
        });
      }
    },
    change: () => ({
      deleteTripleIds: [...deleted],
      insert: [...inserted.values()].map(({ input }) => input),
    }),
  };
}

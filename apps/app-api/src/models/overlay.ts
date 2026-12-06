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
 *
 * A read visits the pending triples that it reads and no others (issue #425): the inserts are kept
 * by subject, by predicate, and by predicate and object, and the subjects of the deletes as a set.
 * A walk over the whole pending change at every read made a compound cost the square of its items,
 * since its later operations read after the earlier ones had added theirs.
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
  /**
   * The pending triples that the reads have visited so far: the overlay's own work, which follows
   * what the reads return rather than the size of the pending change (a test counts it, #425).
   */
  visited(): number;
}

/** Pending triples by a key, in the order of their inserts. */
class TripleIndex {
  private readonly entries = new Map<string, Map<string, StoredTriple>>();

  add(key: string, triple: StoredTriple): void {
    let triples = this.entries.get(key);
    if (triples === undefined) {
      triples = new Map();
      this.entries.set(key, triples);
    }
    triples.set(triple.id, triple);
  }

  remove(key: string, id: string): void {
    const triples = this.entries.get(key);
    triples?.delete(id);
    if (triples?.size === 0) {
      this.entries.delete(key);
    }
  }

  has(key: string): boolean {
    return this.entries.has(key);
  }

  of(key: string): Iterable<StoredTriple> {
    return this.entries.get(key)?.values() ?? [];
  }
}

/** The key of a predicate and an object: a predicate is an IRI, which holds no space. */
const termKey = (predicate: string, object: string) => `${predicate} ${object}`;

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
  /** The inserts, by ID, in their order. */
  const inserted = new Map<
    string,
    { readonly stored: StoredTriple; readonly input: TripleInput }
  >();
  const bySubject = new TripleIndex();
  const byPredicate = new TripleIndex();
  const byTerm = new TripleIndex();
  /** The subject of every stored triple that a read returned, by ID. */
  const subjects = new Map<string, string>();
  /** The subjects of the stored triples that the pending change deletes, as the reads told them. */
  const deletedFrom = new Set<string>();
  let next = 0;
  let visits = 0;

  /** The stored triples of a subject, as HealthyData answered them, by subject. */
  const graphs = new Map<string, Promise<readonly StoredTriple[]>>();
  const seen = (triples: readonly StoredTriple[]) => {
    for (const triple of triples) {
      subjects.set(triple.id, triple.subject);
      if (deleted.has(triple.id)) {
        deletedFrom.add(triple.subject);
      }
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
  /** Whether the pending change alters the stored triples of the subject. */
  const altered = (subject: string) => bySubject.has(subject) || deletedFrom.has(subject);
  /** The pending triples of an index entry, counted as visited. */
  function* visit(triples: Iterable<StoredTriple>): Generator<StoredTriple> {
    for (const triple of triples) {
      visits++;
      yield triple;
    }
  }
  const overlaid = (subject: string, stored: readonly StoredTriple[]): StoredTriple[] => [
    ...stored.filter((triple) => !deleted.has(triple.id)),
    ...visit(bySubject.of(subject)),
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
    const result: SubjectGraph[] = [];
    /** The subjects that the pending change alters and that may match, with what was found. */
    const candidates = new Map<string, readonly StoredTriple[] | undefined>();
    for (const graph of found) {
      seen(graph.triples);
      // A search answers whole subject graphs, so a later read of the subject needs no call.
      if (!graphs.has(graph.subject)) {
        graphs.set(graph.subject, Promise.resolve(graph.triples));
      }
      if (altered(graph.subject)) {
        candidates.set(graph.subject, graph.triples);
      } else {
        result.push(graph);
      }
    }
    // A subject that HealthyData does not find matches after the change only through an insert
    // that matches one of the patterns, since a delete only takes triples away.
    for (const pattern of patterns) {
      for (const object of pattern.objects) {
        for (const triple of visit(byTerm.of(termKey(pattern.predicate, object.value)))) {
          if (!candidates.has(triple.subject)) {
            candidates.set(triple.subject, undefined);
          }
        }
      }
    }
    // A subject that the pending change alters matches by its triples after the change.
    for (const [subject, stored] of candidates) {
      const triples = overlaid(subject, stored ?? (await storedOf(subject)));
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
          ...visit(byPredicate.of(predicate)),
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
          const insert = inserted.get(id)?.stored;
          if (insert !== undefined) {
            inserted.delete(id);
            bySubject.remove(insert.subject, id);
            byPredicate.remove(insert.predicate, id);
            byTerm.remove(termKey(insert.predicate, insert.object), id);
          }
        } else {
          deleted.add(id);
          const subject = subjects.get(id);
          if (subject !== undefined) {
            deletedFrom.add(subject);
          }
        }
      }
      for (const input of change.insert) {
        const id = `${pending}${String(++next)}`;
        const stored: StoredTriple = {
          id,
          subject: input.subject.value,
          predicate: input.predicate.value,
          object: input.object.value,
        };
        inserted.set(id, { stored, input });
        bySubject.add(stored.subject, stored);
        byPredicate.add(stored.predicate, stored);
        byTerm.add(termKey(stored.predicate, stored.object), stored);
      }
    },
    change: () => ({
      deleteTripleIds: [...deleted],
      insert: [...inserted.values()].map(({ input }) => input),
    }),
    visited: () => visits,
  };
}

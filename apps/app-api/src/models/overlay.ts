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
 * A read does not walk the whole pending change (issue #425), which made a compound cost the
 * square of its items, since its later operations read after the earlier ones had added theirs:
 *
 * - A read of a subject or of a predicate visits the inserts of that subject or predicate.
 * - A search checks the subjects that HealthyData found and the change alters, and the altered
 *   subjects that HealthyData did not find but that may match after the change. An altered subject
 *   whose stored triples the overlay knows (a read returned them, or `apply` was told that the
 *   subject is new) is kept with its triples after the change by predicate and object, and a search
 *   takes those subjects through its pattern that the fewest of them meet, since a subject that
 *   matches meets every pattern. An altered subject that the overlay has not read is taken through
 *   an insert that meets any of the patterns, since its stored triples may meet the others; the
 *   search reads it, so it is known from then on.
 *
 * So a search visits the subjects that it returns, the subjects that HealthyData found and the
 * change alters (whether they still match or not), those that meet its most selective pattern
 * among the known altered subjects, and once in the whole build the inserts of an altered subject
 * that it reads for the first time; a read of a subject or a predicate visits what it returns.
 * A read that returns the objects of the earlier operations, as a restore's read of its folder
 * does, still costs what it returns (#435).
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
   * restore that found none of its objects stored: a later search needs no read of them. A subject
   * that a read of this overlay returned stored triples of is not taken as new.
   */
  apply(change: TripleChange, created?: Iterable<string>): void;
  /** The pending change as one transaction. */
  change(): TripleChange;
  /**
   * The triples that the overlay has walked so far, its own work, which a test counts (#425): every
   * pending insert taken from the store of the inserts or from one of their indexes, every stored
   * triple that goes into the index of an altered subject's triples, and every triple that a search
   * checks against its patterns. What HealthyData answers is not counted.
   */
  visited(): number;
}

/** The work of an overlay: the triples it walks. */
interface Work {
  visits: number;
}

interface Insert {
  readonly stored: StoredTriple;
  readonly input: TripleInput;
}

/**
 * The pending inserts by ID, in their order. Only a counted walk reads them all, so that a read
 * that walks every insert shows in the overlay's work.
 */
class PendingInserts {
  private readonly entries = new Map<string, Insert>();

  private readonly work: Work;

  constructor(work: Work) {
    this.work = work;
  }

  get(id: string): Insert | undefined {
    return this.entries.get(id);
  }

  set(id: string, insert: Insert): void {
    this.entries.set(id, insert);
  }

  delete(id: string): void {
    this.entries.delete(id);
  }

  *values(): Generator<Insert> {
    for (const insert of this.entries.values()) {
      this.work.visits++;
      yield insert;
    }
  }
}

/** Triples by a key, in the order they were added; a walk over the triples of a key is counted. */
class TripleIndex {
  private readonly entries = new Map<string, Map<string, StoredTriple>>();

  private readonly work: Work;

  constructor(work: Work) {
    this.work = work;
  }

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

  size(key: string): number {
    return this.entries.get(key)?.size ?? 0;
  }

  *of(key: string): Generator<StoredTriple> {
    for (const triple of this.entries.get(key)?.values() ?? []) {
      this.work.visits++;
      yield triple;
    }
  }
}

/** The key of a predicate and an object: a predicate is an IRI, which holds no space. */
const termKey = (predicate: string, object: string) => `${predicate} ${object}`;
const keyOf = (triple: StoredTriple) => termKey(triple.predicate, triple.object);

/** The pending change of an overlay, with what its reads told of the stored triples. */
class PendingChange {
  readonly work: Work = { visits: 0 };
  private readonly prefix: string;
  private readonly deleted = new Set<string>();
  private readonly inserted = new PendingInserts(this.work);
  private readonly bySubject = new TripleIndex(this.work);
  private readonly byPredicate = new TripleIndex(this.work);
  /** The inserts, by predicate and object, of the altered subjects whose stored triples are not known. */
  private readonly byTerm = new TripleIndex(this.work);
  /**
   * The triples after the change (stored and not deleted, and inserted), by predicate and object,
   * of the altered subjects whose stored triples are known.
   */
  private readonly knownByTerm = new TripleIndex(this.work);
  /** The subjects whose triples are in `knownByTerm`. */
  private readonly indexed = new Set<string>();
  /** The whole stored graph of a subject, as a read answered it. */
  private readonly known = new Map<string, readonly StoredTriple[]>();
  /** Every stored triple that a read returned, by ID, and their subjects. */
  private readonly storedById = new Map<string, StoredTriple>();
  private readonly storedSubjects = new Set<string>();
  /** The subjects of the stored triples that the change deletes, as the reads told them. */
  private readonly deletedFrom = new Set<string>();
  private next = 0;

  constructor(prefix: string) {
    this.prefix = prefix;
  }

  /** Whether the change alters the stored triples of the subject. */
  altered(subject: string): boolean {
    return this.bySubject.has(subject) || this.deletedFrom.has(subject);
  }

  isNew(subject: string): boolean {
    return !this.storedSubjects.has(subject);
  }

  /** Takes note of stored triples that a read returned. */
  seen(triples: readonly StoredTriple[]): void {
    for (const triple of triples) {
      this.storedById.set(triple.id, triple);
      this.storedSubjects.add(triple.subject);
      if (this.deleted.has(triple.id) && !this.deletedFrom.has(triple.subject)) {
        this.deletedFrom.add(triple.subject);
        this.index(triple.subject);
      }
    }
  }

  /** Takes note of the whole stored graph of a subject. */
  learn(subject: string, stored: readonly StoredTriple[]): void {
    if (this.known.has(subject)) {
      return;
    }
    this.known.set(subject, stored);
    this.seen(stored);
    if (this.altered(subject)) {
      this.index(subject);
    }
  }

  /** The triples of a subject after the change, from its stored triples. */
  overlaid(subject: string, stored: readonly StoredTriple[]): StoredTriple[] {
    return [
      ...stored.filter((triple) => !this.deleted.has(triple.id)),
      ...this.bySubject.of(subject),
    ];
  }

  /** The triples of a predicate after the change, from its stored triples. */
  withPredicate(predicate: string, stored: readonly StoredTriple[]): StoredTriple[] {
    this.seen(stored);
    return [
      ...stored.filter((triple) => !this.deleted.has(triple.id)),
      ...this.byPredicate.of(predicate),
    ];
  }

  matches(triples: readonly StoredTriple[], patterns: readonly SubjectPattern[]): boolean {
    return patterns.every((pattern) =>
      triples.some((triple) => {
        this.work.visits++;
        return (
          triple.predicate === pattern.predicate &&
          pattern.objects.some((object) => object.value === triple.object)
        );
      }),
    );
  }

  /**
   * The altered subjects that HealthyData did not find for the patterns but that may match them
   * after the change, with their stored triples when they are known.
   */
  candidates(
    patterns: readonly SubjectPattern[],
    found: ReadonlySet<string>,
  ): Map<string, readonly StoredTriple[] | undefined> {
    const candidates = new Map<string, readonly StoredTriple[] | undefined>();
    const add = (subject: string, stored: readonly StoredTriple[] | undefined) => {
      if (!found.has(subject) && !candidates.has(subject)) {
        candidates.set(subject, stored);
      }
    };
    // A known subject matches after the change only when its triples then meet every pattern, so
    // the triples of the pattern that the fewest of them meet are enough.
    let fewest: SubjectPattern | undefined;
    let fewestCount = Infinity;
    for (const pattern of patterns) {
      let count = 0;
      for (const object of pattern.objects) {
        count += this.knownByTerm.size(termKey(pattern.predicate, object.value));
      }
      if (count < fewestCount) {
        fewest = pattern;
        fewestCount = count;
      }
    }
    if (fewest !== undefined && fewestCount > 0) {
      for (const object of fewest.objects) {
        for (const triple of this.knownByTerm.of(termKey(fewest.predicate, object.value))) {
          add(triple.subject, this.known.get(triple.subject));
        }
      }
    }
    // A subject that no read returned matches after the change only through an insert that meets
    // one of the patterns, since a delete only takes triples away; its stored triples may meet the
    // others.
    for (const pattern of patterns) {
      for (const object of pattern.objects) {
        for (const triple of this.byTerm.of(termKey(pattern.predicate, object.value))) {
          add(triple.subject, undefined);
        }
      }
    }
    return candidates;
  }

  apply(change: TripleChange): void {
    for (const id of change.deleteTripleIds) {
      if (id.startsWith(this.prefix)) {
        this.takeOut(id);
      } else {
        this.deleted.add(id);
        const triple = this.storedById.get(id);
        if (triple !== undefined) {
          this.deletedFrom.add(triple.subject);
          if (this.indexed.has(triple.subject)) {
            this.knownByTerm.remove(keyOf(triple), id);
          } else {
            this.index(triple.subject);
          }
        }
      }
    }
    for (const input of change.insert) {
      const id = `${this.prefix}${String(++this.next)}`;
      const stored: StoredTriple = {
        id,
        subject: input.subject.value,
        predicate: input.predicate.value,
        object: input.object.value,
      };
      this.inserted.set(id, { stored, input });
      this.bySubject.add(stored.subject, stored);
      this.byPredicate.add(stored.predicate, stored);
      if (this.indexed.has(stored.subject)) {
        this.knownByTerm.add(keyOf(stored), stored);
      } else if (this.known.has(stored.subject)) {
        this.index(stored.subject);
      } else {
        this.byTerm.add(keyOf(stored), stored);
      }
    }
  }

  change(): TripleChange {
    return {
      deleteTripleIds: [...this.deleted],
      insert: [...this.inserted.values()].map(({ input }) => input),
    };
  }

  /** Takes an insert out of the change again, and out of every index. */
  private takeOut(id: string): void {
    const insert = this.inserted.get(id)?.stored;
    if (insert !== undefined) {
      this.inserted.delete(id);
      this.bySubject.remove(insert.subject, id);
      this.byPredicate.remove(insert.predicate, id);
      this.byTerm.remove(keyOf(insert), id);
      this.knownByTerm.remove(keyOf(insert), id);
    }
  }

  /** Keeps the triples after the change of a known altered subject by predicate and object. */
  private index(subject: string): void {
    const stored = this.known.get(subject);
    if (stored === undefined || this.indexed.has(subject)) {
      return;
    }
    this.indexed.add(subject);
    for (const triple of stored) {
      this.work.visits++;
      if (!this.deleted.has(triple.id)) {
        this.knownByTerm.add(keyOf(triple), triple);
      }
    }
    for (const triple of this.bySubject.of(subject)) {
      this.byTerm.remove(keyOf(triple), triple.id);
      this.knownByTerm.add(keyOf(triple), triple);
    }
  }
}

export function overlayClient(client: HealthyDataClient): Overlay {
  const change = new PendingChange(`pending:${String(++overlays)}:`);
  /** The stored triples of a subject, as HealthyData answered them, by subject. */
  const graphs = new Map<string, Promise<readonly StoredTriple[]>>();
  const storedOf = (subject: string): Promise<readonly StoredTriple[]> => {
    let graph = graphs.get(subject);
    if (graph === undefined) {
      graph = client.triplesOfSubject(subject).then((stored) => {
        change.learn(subject, stored);
        return stored;
      });
      graphs.set(subject, graph);
    }
    return graph;
  };

  async function triplesOfSubject(subject: string): Promise<StoredTriple[]> {
    return change.overlaid(subject, await storedOf(subject));
  }

  async function subjectGraphsMatching(
    patterns: readonly SubjectPattern[],
  ): Promise<SubjectGraph[]> {
    if (patterns.some((pattern) => pattern.objects.length === 0)) {
      return [];
    }
    const found = await client.subjectGraphsMatching(patterns);
    const result: SubjectGraph[] = [];
    /** The subjects that the change alters, with what HealthyData found of them. */
    const altered = new Map<string, readonly StoredTriple[]>();
    for (const graph of found) {
      // A search answers whole subject graphs, so a later read of the subject needs no call.
      if (!graphs.has(graph.subject)) {
        graphs.set(graph.subject, Promise.resolve(graph.triples));
      }
      change.learn(graph.subject, graph.triples);
      change.seen(graph.triples);
      if (change.altered(graph.subject)) {
        altered.set(graph.subject, graph.triples);
      } else {
        result.push(graph);
      }
    }
    const candidates = [
      ...altered,
      ...change.candidates(patterns, new Set(found.map((graph) => graph.subject))),
    ];
    // A candidate matches by its triples after the change.
    for (const [subject, stored] of candidates) {
      const triples = change.overlaid(subject, stored ?? (await storedOf(subject)));
      if (triples.length > 0 && change.matches(triples, patterns)) {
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
        return change.withPredicate(predicate, await client.triplesWithPredicate(predicate));
      },
    },
    apply(pending, created = []) {
      for (const subject of created) {
        if (!graphs.has(subject) && change.isNew(subject)) {
          graphs.set(subject, Promise.resolve([]));
          change.learn(subject, []);
        }
      }
      change.apply(pending);
    },
    change: () => change.change(),
    visited: () => change.work.visits,
  };
}

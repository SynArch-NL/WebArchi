// A HealthyData client over triples in memory, for route and storage tests. The quads usually come
// from the real semantic assets (`profileTriples` of @webarchi/semantic-install). Writes are kept
// with their raw values, as HealthyData returns them without metadata; the fake does not validate.

import type {
  HealthyDataCapabilities,
  HealthyDataClient,
  HealthyDataProbe,
  StoredTriple,
  SubjectGraph,
} from '../src/healthydata/client.ts';

const RDF_TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';

/** The parts of an RDF/JS quad that the fake needs. */
export interface QuadLike {
  readonly subject: { readonly value: string };
  readonly predicate: { readonly value: string };
  readonly object: { readonly value: string };
}

export interface FakeHealthyData extends HealthyDataClient {
  /** Number of read calls. */
  readonly reads: () => number;
  /** The stored triples, assets included. */
  readonly stored: () => readonly StoredTriple[];
}

export const FAKE_CAPABILITIES: HealthyDataCapabilities = {
  profile: 'SHACL Core 1.0',
  maxDataTriples: 250_000,
  mutationTimeoutMs: 30_000,
};

export function fakeHealthyData(
  quads: readonly QuadLike[] = [],
  probe: HealthyDataProbe = { status: 'up', durationMs: 1 },
  capabilities: HealthyDataCapabilities = FAKE_CAPABILITIES,
): FakeHealthyData {
  const triples: StoredTriple[] = quads.map((quad) => ({
    subject: quad.subject.value,
    predicate: quad.predicate.value,
    object: quad.object.value,
  }));
  const bySubject = new Map<string, StoredTriple[]>();
  const index = (triple: StoredTriple) => {
    const list = bySubject.get(triple.subject);
    if (list === undefined) {
      bySubject.set(triple.subject, [triple]);
    } else {
      list.push(triple);
    }
  };
  triples.forEach(index);
  let reads = 0;

  const graphsWith = (predicate: string, object: string): SubjectGraph[] => {
    const subjects = new Set(
      triples
        .filter((triple) => triple.predicate === predicate && triple.object === object)
        .map((triple) => triple.subject),
    );
    return [...subjects].map((subject) => ({ subject, triples: bySubject.get(subject) ?? [] }));
  };

  return {
    reads: () => reads,
    stored: () => triples,
    probeHealth: () => Promise.resolve(probe),
    capabilities: () => Promise.resolve(capabilities),
    triplesWithPredicate(predicate) {
      reads++;
      return Promise.resolve(triples.filter((triple) => triple.predicate === predicate));
    },
    triplesOfSubject(subject) {
      reads++;
      return Promise.resolve([...(bySubject.get(subject) ?? [])]);
    },
    subjectGraphsOfType(type) {
      reads++;
      return Promise.resolve(graphsWith(RDF_TYPE, type));
    },
    subjectGraphsWith(predicate, objectIri) {
      reads++;
      return Promise.resolve(graphsWith(predicate, objectIri));
    },
    subjectGraphsMatching(patterns, options = {}) {
      reads++;
      const matches = [...bySubject.entries()]
        .filter(([, graph]) =>
          patterns.every((pattern) =>
            graph.some(
              (triple) =>
                triple.predicate === pattern.predicate &&
                pattern.objects.some((object) => object.value === triple.object),
            ),
          ),
        )
        .map(([subject, graph]) => ({ subject, triples: graph }));
      return Promise.resolve(
        options.firstPage === undefined ? matches : matches.slice(0, options.firstPage),
      );
    },
    insertAll(items) {
      for (const { subject, predicate, object } of items) {
        const triple = { subject: subject.value, predicate: predicate.value, object: object.value };
        triples.push(triple);
        index(triple);
      }
      return Promise.resolve(items.length);
    },
  };
}

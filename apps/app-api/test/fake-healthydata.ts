// A HealthyData client over RDF quads in memory, for route tests. The quads usually come from
// the real semantic assets (`profileTriples` of @webarchi/semantic-install).

import type {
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
  /** Number of read calls (`triplesWithPredicate` and `subjectGraphsOfType`). */
  readonly reads: () => number;
}

export function fakeHealthyData(
  quads: readonly QuadLike[] = [],
  probe: HealthyDataProbe = { status: 'up', durationMs: 1 },
): FakeHealthyData {
  const triples: StoredTriple[] = quads.map((quad) => ({
    subject: quad.subject.value,
    predicate: quad.predicate.value,
    object: quad.object.value,
  }));
  const bySubject = new Map<string, StoredTriple[]>();
  for (const triple of triples) {
    bySubject.set(triple.subject, [...(bySubject.get(triple.subject) ?? []), triple]);
  }
  let reads = 0;
  return {
    reads: () => reads,
    probeHealth: () => Promise.resolve(probe),
    triplesWithPredicate(predicate) {
      reads++;
      return Promise.resolve(triples.filter((triple) => triple.predicate === predicate));
    },
    subjectGraphsOfType(type) {
      reads++;
      const subjects = new Set(
        triples
          .filter((triple) => triple.predicate === RDF_TYPE && triple.object === type)
          .map((triple) => triple.subject),
      );
      return Promise.resolve(
        [...subjects].map((subject): SubjectGraph => ({
          subject,
          triples: bySubject.get(subject) ?? [],
        })),
      );
    },
  };
}

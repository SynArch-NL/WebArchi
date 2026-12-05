// The app-api's own HealthyData client over the HealthyData in memory of
// `@webarchi/healthydata-client/testing`, for route and storage tests that need a client and no
// HTTP of their own. There is no second stand-in for HealthyData (#324): every answer comes from the
// memory, through the client that production uses. The quads usually come from the real semantic
// assets (`profileTriples` of @webarchi/semantic-install).

import {
  memoryHealthyData,
  type MemoryHealthyData,
  type MemoryHealthyDataOptions,
  type MemoryTriple,
} from '@webarchi/healthydata-client/testing';

import {
  createHealthyDataClient,
  type HealthyDataClient,
  type StoredTriple,
} from '../src/healthydata/client.ts';

const XSD_STRING = 'http://www.w3.org/2001/XMLSchema#string';

/** The parts of an RDF/JS quad that the memory needs. */
export interface QuadLike {
  readonly subject: { readonly value: string };
  readonly predicate: { readonly value: string };
  readonly object: {
    readonly termType: string;
    readonly value: string;
    readonly datatype?: { readonly value: string };
  };
}

/** A triple of a quad: a named node as an IRI, a literal with its datatype. */
export function quadTriple(quad: QuadLike): MemoryTriple {
  const { object } = quad;
  if (object.termType !== 'NamedNode' && object.termType !== 'Literal') {
    throw new Error(`HealthyData stores no ${object.termType}`);
  }
  return {
    subject: quad.subject.value,
    predicate: quad.predicate.value,
    object:
      object.termType === 'NamedNode'
        ? { termType: 'iri', value: object.value }
        : {
            termType: 'literal',
            value: object.value,
            datatype: object.datatype?.value ?? XSD_STRING,
          },
  };
}

export interface MemoryClientHealthyData extends HealthyDataClient {
  /** The number of read calls: `GET /triples` and `POST /triples/subjects/search`. */
  readonly reads: () => number;
  /** The stored triples with their raw values, assets included. */
  readonly stored: () => readonly StoredTriple[];
  /** The HealthyData in memory behind the client. */
  readonly memory: MemoryHealthyData;
}

const READS = new Set(['GET /triples', 'POST /triples/subjects/search']);

export function memoryClient(
  quads: readonly QuadLike[] = [],
  options: MemoryHealthyDataOptions = {},
): MemoryClientHealthyData {
  const memory = memoryHealthyData(quads.map(quadTriple), options);
  const client = createHealthyDataClient({
    baseUrl: new URL('http://healthydata.test'),
    timeoutMs: 10_000,
    fetch: memory.fetch,
  });
  return {
    ...client,
    memory,
    reads: () => memory.audit().filter((line) => READS.has(line.route)).length,
    stored: () =>
      memory.stored().map(({ id, triple }) => ({
        id,
        subject: triple.subject,
        predicate: triple.predicate,
        object: triple.object.value,
      })),
  };
}

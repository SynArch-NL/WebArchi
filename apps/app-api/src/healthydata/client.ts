/**
 * The HealthyData client of the app-api, over the typed HealthyData API of
 * `@webarchi/healthydata-client`.
 *
 * The app-api reaches storage exclusively through this client. It stays generic: it knows
 * triples, subjects, and predicates, not ArchiMate.
 */

import {
  HealthyDataError,
  allPages,
  createHealthyDataApi,
  describeError,
  send,
  type SubjectGraphResponse,
  type TripleResponse,
  type ValidationCapabilities,
} from '@webarchi/healthydata-client';

import { startCall } from './call-log.ts';

export {
  HealthyDataError,
  type HealthyDataErrorDetails,
  type HealthyDataViolation,
} from '@webarchi/healthydata-client';

export interface HealthyDataProbe {
  readonly status: 'up' | 'down';
  readonly durationMs: number;
  readonly detail?: string;
}

/** A stored triple with the raw values of its terms (IRIs and literal values as strings). */
export interface StoredTriple {
  readonly subject: string;
  readonly predicate: string;
  readonly object: string;
}

/** All triples of one subject. */
export interface SubjectGraph {
  readonly subject: string;
  readonly triples: readonly StoredTriple[];
}

/** A term to write, in HealthyData's RDF input form; a datatype is a token such as `xsd:int`. */
export type TermInput =
  | { readonly termType: 'iri'; readonly value: string }
  | { readonly termType: 'literal'; readonly value: string; readonly datatype: string };

export interface TripleInput {
  readonly subject: TermInput;
  readonly predicate: TermInput;
  readonly object: TermInput;
}

/** The validation engine and limits of HealthyData (`GET /validation/capabilities`). */
export interface HealthyDataCapabilities {
  readonly profile: string;
  /** The most triples that the whole dataset may hold. */
  readonly maxDataTriples: number;
  readonly mutationTimeoutMs: number;
}

/** An object of a subject search: an IRI, or a literal with its datatype token such as `xsd:string`. */
export type SearchObject =
  | { readonly termType: 'iri'; readonly value: string }
  | { readonly termType: 'literal'; readonly value: string; readonly datatype: string };

/** A pattern of a subject search: the subject has the predicate with one of the objects. */
export interface SubjectPattern {
  readonly predicate: string;
  readonly objects: readonly SearchObject[];
}

export interface SearchOptions {
  /**
   * Read only the first page, of at most this many subjects (1–100), such as to learn whether
   * any subject matches. Without it, every page of 100 subjects is read.
   */
  readonly firstPage?: number;
}

export interface InsertOptions {
  /** Time allowed for the write, which includes the SHACL validation of the whole dataset. */
  readonly timeoutMs?: number;
  /** Refuse, without sending it, a request body larger than HealthyData accepts. */
  readonly maxBodyBytes?: number;
}

export interface HealthyDataClient {
  probeHealth(): Promise<HealthyDataProbe>;
  capabilities(): Promise<HealthyDataCapabilities>;
  /** All triples with the given predicate (`GET /triples`, every page). */
  triplesWithPredicate(predicate: string): Promise<StoredTriple[]>;
  /** All triples of one subject (`GET /triples`, every page). */
  triplesOfSubject(subject: string): Promise<StoredTriple[]>;
  /** The graphs of all subjects with the given `rdf:type` (`POST /triples/subjects/search`). */
  subjectGraphsOfType(type: string): Promise<SubjectGraph[]>;
  /** The graphs of all subjects with the given IRI as object of the given predicate. */
  subjectGraphsWith(predicate: string, objectIri: string): Promise<SubjectGraph[]>;
  /**
   * The graphs of the subjects that match every pattern (`POST /triples/subjects/search`),
   * without metadata. A pattern without objects matches nothing, so no call is made for it.
   */
  subjectGraphsMatching(
    patterns: readonly SubjectPattern[],
    options?: SearchOptions,
  ): Promise<SubjectGraph[]>;
  /**
   * Writes triples all or nothing (`POST /triples/batch`): HealthyData validates the whole
   * resulting dataset once and commits every triple or none. Resolves to the number written.
   */
  insertAll(items: readonly TripleInput[], options?: InsertOptions): Promise<number>;
}

/**
 * The largest page that HealthyData serves (`TRIPLE_MAX_LIMIT`, since `main` `1faecc6`), so that
 * fewer pages follow one another in a large read, such as the view of 500 objects of
 * docs/measurements/iteration08-view-open.md.
 */
const PAGE_SIZE = 1000;
const RDF_TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';
/** The status that HealthyData answers for a request body above its limit. */
const PAYLOAD_TOO_LARGE = 413;

function toStoredTriple(triple: TripleResponse): StoredTriple {
  return {
    subject: String(triple.subject.rawValue),
    predicate: String(triple.predicate.rawValue),
    object: String(triple.object.rawValue),
  };
}

export interface HealthyDataClientOptions {
  readonly baseUrl: URL;
  readonly timeoutMs: number;
  readonly fetch?: typeof globalThis.fetch;
  readonly now?: () => number;
}

export function createHealthyDataClient(options: HealthyDataClientOptions): HealthyDataClient {
  const doFetch = options.fetch ?? globalThis.fetch;
  const now = options.now ?? (() => performance.now());
  // Every call counts in the call log of the request it runs for (`Server-Timing`).
  const api = createHealthyDataApi({
    baseUrl: options.baseUrl,
    fetch: async (request) => {
      const ended = startCall(now);
      try {
        return await doFetch(request);
      } finally {
        ended();
      }
    },
  });

  function triplesWhere(query: Record<string, string>): Promise<StoredTriple[]> {
    return allPages(async (cursor) => {
      const page = await send<{ items: TripleResponse[]; nextCursor?: string }>(
        'GET /triples',
        (signal) =>
          api.GET('/triples', {
            params: {
              query: {
                ...query,
                limit: PAGE_SIZE,
                includeMetadata: false,
                ...(cursor === undefined ? {} : { cursor }),
              },
            },
            signal,
          }),
        options.timeoutMs,
      );
      return { ...page, items: page.items.map(toStoredTriple) };
    });
  }

  function subjectGraphsWith(predicate: string, objectIri: string): Promise<SubjectGraph[]> {
    return subjectGraphsMatching([{ predicate, objects: [{ termType: 'iri', value: objectIri }] }]);
  }

  async function subjectGraphsMatching(
    patterns: readonly SubjectPattern[],
    searchOptions: SearchOptions = {},
  ): Promise<SubjectGraph[]> {
    if (patterns.some((pattern) => pattern.objects.length === 0)) {
      return [];
    }
    const body = {
      patterns: patterns.map((pattern) => ({
        predicate: { termType: 'iri' as const, value: pattern.predicate },
        objects: pattern.objects.map((object) => ({ ...object })),
      })),
      limit: searchOptions.firstPage ?? PAGE_SIZE,
      includeMetadata: false,
    };
    const page = (cursor: string | undefined) =>
      send<{ items: SubjectGraphResponse[]; nextCursor?: string }>(
        'POST /triples/subjects/search',
        (signal) =>
          api.POST('/triples/subjects/search', {
            body: { ...body, ...(cursor === undefined ? {} : { cursor }) },
            signal,
          }),
        options.timeoutMs,
      );
    const toGraph = (item: SubjectGraphResponse): SubjectGraph => ({
      subject: String(item.subject.rawValue),
      triples: item.triples.map(toStoredTriple),
    });
    if (searchOptions.firstPage !== undefined) {
      return (await page(undefined)).items.map(toGraph);
    }
    return allPages(async (cursor) => {
      const current = await page(cursor);
      return { ...current, items: current.items.map(toGraph) };
    });
  }

  return {
    async probeHealth() {
      const started = now();
      const elapsed = () => roundMs(now() - started);
      try {
        const { response } = await api.GET('/health', {
          signal: AbortSignal.timeout(options.timeoutMs),
          parseAs: 'stream',
        });
        // The body is not needed. openapi-fetch reads it only for an error status.
        if (response.ok) {
          await response.body?.cancel();
        }
        return response.ok
          ? { status: 'up', durationMs: elapsed() }
          : { status: 'down', durationMs: elapsed(), detail: `HTTP ${response.status}` };
      } catch (error: unknown) {
        return { status: 'down', durationMs: elapsed(), detail: describeError(error) };
      }
    },

    async capabilities() {
      const body = await send<ValidationCapabilities>(
        'GET /validation/capabilities',
        (signal) => api.GET('/validation/capabilities', { signal }),
        options.timeoutMs,
      );
      return {
        profile: body.profile,
        maxDataTriples: body.limits.maxDataTriples,
        mutationTimeoutMs: body.limits.mutationTimeoutMs,
      };
    },

    triplesWithPredicate(predicate) {
      return triplesWhere({ predicateType: 'uri', predicateValue: predicate });
    },

    triplesOfSubject(subject) {
      return triplesWhere({ subjectType: 'uri', subjectValue: subject });
    },

    subjectGraphsOfType(type) {
      return subjectGraphsWith(RDF_TYPE, type);
    },

    subjectGraphsWith,

    subjectGraphsMatching,

    async insertAll(items, insertOptions = {}) {
      const body = { mode: 'all-or-nothing' as const, includeItems: false, items: [...items] };
      // Serialised once, to check the size before sending and to send exactly that.
      const serialised = JSON.stringify(body);
      const size = Buffer.byteLength(serialised);
      if (insertOptions.maxBodyBytes !== undefined && size > insertOptions.maxBodyBytes) {
        throw new HealthyDataError(
          `HealthyData POST /triples/batch: the request has ${String(size)} bytes, more than the ${String(insertOptions.maxBodyBytes)} that HealthyData accepts`,
          { status: PAYLOAD_TOO_LARGE },
        );
      }
      const result = await send<{ succeeded: number }>(
        'POST /triples/batch',
        (signal) => api.POST('/triples/batch', { body, bodySerializer: () => serialised, signal }),
        insertOptions.timeoutMs ?? options.timeoutMs,
      );
      return result.succeeded;
    },
  };
}

function roundMs(value: number): number {
  return Math.round(value * 10) / 10;
}

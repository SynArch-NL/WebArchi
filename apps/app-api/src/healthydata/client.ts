/**
 * The HealthyData client of the app-api, over the typed HealthyData API of
 * `@webarchi/healthydata-client`.
 *
 * The app-api reaches storage exclusively through this client. It stays generic: it knows
 * triples, subjects, and predicates, not ArchiMate.
 */

import {
  FORBIDDEN,
  HealthyDataError,
  MAX_PAGE_SIZE,
  UNAUTHORIZED,
  allPages,
  createHealthyDataApi,
  describeError,
  send,
  toViolations,
  type ClientCredential,
  type HealthyDataViolation,
  type SubjectGraphResponse,
  type TransactionResult,
  type TripleResponse,
  type ValidationCapabilities,
} from '@webarchi/healthydata-client';

import { startCall } from './call-log.ts';

export {
  FORBIDDEN,
  HealthyDataError,
  UNAUTHORIZED,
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
  /** HealthyData's ID of the triple, by which a transaction deletes it. */
  readonly id: string;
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
   * Read only the first page, of at most this many subjects (1 to `MAX_PAGE_SIZE`), such as to
   * learn whether any subject matches. Without it, every page of `MAX_PAGE_SIZE` subjects is read.
   */
  readonly firstPage?: number;
}

/** A change of one transaction: the triples to delete, by ID, and the triples to insert. */
export interface TripleChange {
  readonly deleteTripleIds: readonly string[];
  readonly insert: readonly TripleInput[];
}

/** What a dry run of a change found, without writing it. */
export interface DryRun {
  /** The hash of the subject graphs that the change touches, which the commit sends back. */
  readonly stateHash: string;
  /** Whether the dataset after the change conforms to the shapes. */
  readonly valid: boolean;
  readonly violations: readonly HealthyDataViolation[];
  readonly deletedCount: number;
  readonly insertedCount: number;
}

/** What a commit of a change wrote. */
export interface Commit {
  readonly deletedCount: number;
  readonly insertedCount: number;
}

/** The reason code of the error for a write without the mutation token. */
export const MUTATION_TOKEN_MISSING = 'MutationTokenMissing';

export interface InsertOptions {
  /** Time allowed for the write, which includes the SHACL validation of the whole dataset. */
  readonly timeoutMs?: number;
  /** Refuse, without sending it, a request body larger than HealthyData accepts. */
  readonly maxBodyBytes?: number;
}

export interface HealthyDataClient {
  /**
   * Whether HealthyData answers, and accepts the app-api's credential: `GET /health`, then one
   * credentialed call (`GET /validation/capabilities`), so that a missing or wrong credential, or
   * one without `validation:read`, reports HealthyData as down instead of up (ADR-0015).
   */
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
  /**
   * Validates a change without writing it (`POST /triples/transaction` with `dryRun`), and
   * answers the hash of the subject graphs it touches. Needs the mutation token or, from
   * HealthyData's phase 1, the credential.
   */
  dryRun(change: TripleChange): Promise<DryRun>;
  /**
   * Writes a change in one transaction, if the subject graphs it touches still have the hash of
   * its dry run; otherwise HealthyData answers 409, as it does for a triple to delete that is gone.
   * Needs the mutation token or, from HealthyData's phase 1, the credential.
   */
  commit(change: TripleChange, stateHash: string): Promise<Commit>;
}

const RDF_TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';
/** The status that HealthyData answers for a request body above its limit. */
const PAYLOAD_TOO_LARGE = 413;

function toStoredTriple(triple: TripleResponse): StoredTriple {
  return {
    id: triple.tripleId,
    subject: String(triple.subject.rawValue),
    predicate: String(triple.predicate.rawValue),
    object: String(triple.object.rawValue),
  };
}

export interface HealthyDataClientOptions {
  readonly baseUrl: URL;
  readonly timeoutMs: number;
  /** Time allowed for a dry run or a commit, which validate with SHACL. */
  readonly writeTimeoutMs?: number;
  /**
   * HealthyData's deprecated `TRIPLE_MUTATION_TOKEN`, from the server configuration only
   * (`AGENTS.md`), sent with dry runs and commits while it is configured. Without it and without a
   * credential, they fail with {@link MUTATION_TOKEN_MISSING}; with a credential alone, HealthyData's
   * phase 1 authorises them by the scope `triples:transaction`, and HealthyData before it refuses
   * them (403).
   */
  readonly mutationToken?: string;
  /** The app-api's client credential (ADR-0015); without it, no `Authorization` header is sent. */
  readonly credential?: ClientCredential;
  /** The actor sent as `x-on-behalf-of` with every call. */
  readonly onBehalfOf?: string;
  readonly fetch?: typeof globalThis.fetch;
  readonly now?: () => number;
}

export function createHealthyDataClient(options: HealthyDataClientOptions): HealthyDataClient {
  const doFetch = options.fetch ?? globalThis.fetch;
  const now = options.now ?? (() => performance.now());
  // Every call counts in the call log of the request it runs for (`Server-Timing`).
  const api = createHealthyDataApi({
    baseUrl: options.baseUrl,
    ...(options.credential === undefined ? {} : { credential: options.credential }),
    ...(options.onBehalfOf === undefined ? {} : { onBehalfOf: options.onBehalfOf }),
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
                limit: MAX_PAGE_SIZE,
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

  function transaction(change: TripleChange, dryRun: boolean, stateHash?: string) {
    const token = options.mutationToken;
    const hasToken = token !== undefined && token !== '';
    // HealthyData's phase 1 authorises a transaction by the credential's `triples:transaction`; the
    // deprecated token is sent while it is configured. Without either, nothing can authorise it.
    if (!hasToken && options.credential === undefined) {
      return Promise.reject(
        new HealthyDataError(
          'HealthyData POST /triples/transaction: the app-api has neither a mutation token nor a client credential',
          { code: MUTATION_TOKEN_MISSING },
        ),
      );
    }
    // The contract snapshot lists the deprecated header as required until HealthyData removes it.
    const header = (hasToken ? { 'x-triple-mutation-token': token } : {}) as {
      'x-triple-mutation-token': string;
    };
    return send<TransactionResult>(
      'POST /triples/transaction',
      (signal) =>
        api.POST('/triples/transaction', {
          params: { header },
          body: {
            deleteTripleIds: [...change.deleteTripleIds],
            insert: [...change.insert],
            dryRun,
            ...(stateHash === undefined ? {} : { expectedStateHash: stateHash }),
          },
          signal,
        }),
      options.writeTimeoutMs ?? options.timeoutMs,
    );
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
      limit: searchOptions.firstPage ?? MAX_PAGE_SIZE,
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
        if (!response.ok) {
          return { status: 'down', durationMs: elapsed(), detail: `HTTP ${response.status}` };
        }
      } catch (error: unknown) {
        return { status: 'down', durationMs: elapsed(), detail: describeError(error) };
      }
      // `/health` is public; a call that needs the credential shows whether HealthyData takes it.
      // Both calls share one deadline, so the probe stays within the time of one call.
      try {
        await send(
          'GET /validation/capabilities',
          (signal) => api.GET('/validation/capabilities', { signal }),
          Math.max(1, Math.floor(options.timeoutMs - (now() - started))),
        );
        return { status: 'up', durationMs: elapsed() };
      } catch (error: unknown) {
        return {
          status: 'down',
          durationMs: elapsed(),
          detail: refusal(error, options.credential),
        };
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

    async dryRun(change) {
      const result = await transaction(change, true);
      return {
        stateHash: result.expectedStateHash,
        valid: result.validation.valid,
        violations: toViolations(result.validation.errors),
        deletedCount: result.deletedCount,
        insertedCount: result.insertedCount,
      };
    },

    async commit(change, stateHash) {
      const result = await transaction(change, false, stateHash);
      return { deletedCount: result.deletedCount, insertedCount: result.insertedCount };
    },
  };
}

/**
 * The reason a credentialed call failed, for the health report: which credential HealthyData
 * refused (its client ID, never the secret), or the scope it named.
 */
function refusal(error: unknown, credential: ClientCredential | undefined): string {
  if (!(error instanceof HealthyDataError)) {
    return describeError(error);
  }
  if (error.status === UNAUTHORIZED) {
    return credential === undefined
      ? 'HealthyData requires a client credential, and the app-api has none ' +
          '(HEALTHYDATA_CLIENT_ID, HEALTHYDATA_CLIENT_SECRET)'
      : `HealthyData does not accept the credential of client ${credential.clientId} (HTTP 401)`;
  }
  if (error.status === FORBIDDEN) {
    return `HealthyData refused client ${credential?.clientId ?? '(none)'} (HTTP 403): ${error.detail ?? 'a scope is missing'}`;
  }
  return error.message;
}

function roundMs(value: number): number {
  return Math.round(value * 10) / 10;
}

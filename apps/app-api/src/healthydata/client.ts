/**
 * The HealthyData client of the app-api, over the typed HealthyData API of
 * `@webarchi/healthydata-client`.
 *
 * The app-api reaches storage exclusively through this client. It stays generic: it knows
 * triples, subjects, and predicates, not ArchiMate.
 */

import {
  ClientCertificate,
  FORBIDDEN,
  HealthyDataError,
  MAX_PAGE_SIZE,
  UNAUTHORIZED,
  allPages,
  createHealthyDataApi,
  describeError,
  send,
  toViolations,
  type ClientCertificateFiles,
  type HealthyDataViolation,
  type SubjectGraphResponse,
  type TransactionResult,
  type TripleResponse,
  type ValidationCapabilities,
  triplesControllerFindTriples,
  tripleTransactionControllerExecute,
  triplesControllerFindSubjectGraphs,
  healthControllerGetHealth,
  validationControllerCapabilities,
  triplesControllerCreateTripleBatch,
} from '@webarchi/healthydata-client';

import { startCall } from './call-log.ts';
import { RDF_TERMS } from '@webarchi/core';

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

export interface InsertOptions {
  /** Time allowed for the write, which includes the SHACL validation of the whole dataset. */
  readonly timeoutMs?: number;
  /** Refuse, without sending it, a request body larger than HealthyData accepts. */
  readonly maxBodyBytes?: number;
}

export interface HealthyDataClient {
  /**
   * Whether HealthyData answers, and accepts the app-api's client certificate: `GET /health`, then
   * one authenticated call (`GET /validation/capabilities`), so that a missing or refused
   * certificate, or a client without `validation:read`, reports HealthyData as down instead of up
   * (ADR-0015).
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
   * answers the hash of the subject graphs it touches. Needs the client's
   * `triples:transaction`.
   */
  dryRun(change: TripleChange): Promise<DryRun>;
  /**
   * Writes a change in one transaction, if the subject graphs it touches still have the hash of
   * its dry run; otherwise HealthyData answers 409, as it does for a triple to delete that is gone.
   * Needs the client's `triples:transaction`.
   */
  commit(change: TripleChange, stateHash: string): Promise<Commit>;
}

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
   * The app-api's client certificate (HealthyData's phase 1b.2), presented on every connection and
   * read again when its sidecar renews it. It authenticates every call (ADR-0015; W5d,
   * `TLS_CLIENT_CERT=required`); without it, HealthyData answers 401. Its files, or a
   * {@link ClientCertificate} to share (a test's stand-in).
   */
  readonly clientCertificate?: ClientCertificateFiles | ClientCertificate;
  /**
   * Told once per kind of failure when renewed certificate files cannot be loaded and the earlier
   * certificate is kept (for the log).
   */
  readonly onClientCertificateReloadFailure?: (error: Error) => void;
  /**
   * The actor sent as `x-on-behalf-of` with every call: a fixed one, or a function asked at every
   * call for the actor of the request that runs (ADR-0016).
   */
  readonly onBehalfOf?: string | (() => string | undefined);
  readonly fetch?: typeof globalThis.fetch;
  readonly now?: () => number;
}

export function createHealthyDataClient(options: HealthyDataClientOptions): HealthyDataClient {
  const doFetch = options.fetch ?? globalThis.fetch;
  const now = options.now ?? (() => performance.now());
  // Every call counts in the call log of the request it runs for (`Server-Timing`).
  const api = createHealthyDataApi({
    baseUrl: options.baseUrl,
    ...(options.clientCertificate === undefined
      ? {}
      : { clientCertificate: options.clientCertificate }),
    ...(options.onClientCertificateReloadFailure === undefined
      ? {}
      : {
          clientCertificateOptions: { onReloadFailure: options.onClientCertificateReloadFailure },
        }),
    ...(options.onBehalfOf === undefined ? {} : { onBehalfOf: options.onBehalfOf }),
    // The init carries the dispatcher that presents the client certificate.
    fetch: async (request, init) => {
      const ended = startCall(now);
      try {
        return await doFetch(request, init);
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
          triplesControllerFindTriples({
            client: api,
            query: {
              ...query,
              limit: MAX_PAGE_SIZE,
              includeMetadata: false,
              ...(cursor === undefined ? {} : { cursor }),
            },
            signal,
          }),
        options.timeoutMs,
      );
      return { ...page, items: page.items.map(toStoredTriple) };
    });
  }

  function transaction(change: TripleChange, dryRun: boolean, stateHash?: string) {
    // HealthyData authorises a transaction by the client's `triples:transaction` alone; without a
    // client certificate it answers 401, which the model store reports as `WritesDisabled`.
    return send<TransactionResult>(
      'POST /triples/transaction',
      (signal) =>
        tripleTransactionControllerExecute({
          client: api,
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
          triplesControllerFindSubjectGraphs({
            client: api,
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
        const { error, response } = await healthControllerGetHealth({
          client: api,
          signal: AbortSignal.timeout(options.timeoutMs),
          parseAs: 'stream',
        });
        // The generated client does not throw: no response is a network failure or the timeout.
        if (response === undefined) {
          return { status: 'down', durationMs: elapsed(), detail: describeError(error) };
        }
        // The body is not needed. The generated client reads it only for an error status.
        if (response.ok) {
          await response.body?.cancel();
        }
        if (!response.ok) {
          return { status: 'down', durationMs: elapsed(), detail: `HTTP ${response.status}` };
        }
      } catch (error: unknown) {
        return { status: 'down', durationMs: elapsed(), detail: describeError(error) };
      }
      // `/health` is public; a call that needs the client certificate shows whether HealthyData
      // takes it.
      // Both calls share one deadline, so the probe stays within the time of one call.
      try {
        await send(
          'GET /validation/capabilities',
          (signal) => validationControllerCapabilities({ client: api, signal }),
          Math.max(1, Math.floor(options.timeoutMs - (now() - started))),
        );
        return { status: 'up', durationMs: elapsed() };
      } catch (error: unknown) {
        return {
          status: 'down',
          durationMs: elapsed(),
          detail: refusal(error, options.clientCertificate),
        };
      }
    },

    async capabilities() {
      const body = await send<ValidationCapabilities>(
        'GET /validation/capabilities',
        (signal) => validationControllerCapabilities({ client: api, signal }),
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
      return subjectGraphsWith(RDF_TERMS.type, type);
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
        (signal) =>
          triplesControllerCreateTripleBatch({
            client: api,
            body,
            bodySerializer: () => serialised,
            signal,
          }),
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
 * The reason an authenticated call failed, for the health report: that the app-api presents no
 * client certificate, which certificate HealthyData refused (its file), or the scope it named.
 */
function refusal(
  error: unknown,
  certificate: ClientCertificateFiles | ClientCertificate | undefined,
): string {
  if (!(error instanceof HealthyDataError)) {
    return describeError(error);
  }
  if (error.status === UNAUTHORIZED) {
    return certificate === undefined
      ? 'HealthyData requires a client certificate, and the app-api has none ' +
          '(HEALTHYDATA_CLIENT_CERT_FILE, HEALTHYDATA_CLIENT_KEY_FILE)'
      : `HealthyData does not accept the client certificate ${
          certificate instanceof ClientCertificate
            ? certificate.files.certFile
            : certificate.certFile
        } (HTTP 401)`;
  }
  if (error.status === FORBIDDEN) {
    return `HealthyData refused the app-api (HTTP 403): ${error.detail ?? 'a scope is missing'}`;
  }
  return error.message;
}

function roundMs(value: number): number {
  return Math.round(value * 10) / 10;
}

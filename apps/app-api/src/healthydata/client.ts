/**
 * Internal HTTP client for the HealthyData OneDB Core API.
 *
 * The app-api reaches storage exclusively through this client. It stays generic: it knows
 * triples, subjects, and predicates, not ArchiMate. Typed calls may later be generated from the
 * HealthyData OpenAPI contract.
 */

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

/** One violation in a SHACL report of HealthyData. */
export interface HealthyDataViolation {
  readonly code?: string;
  readonly message?: string;
  readonly focusNode?: string;
  readonly path?: string;
  readonly sourceShape?: string;
}

export interface HealthyDataErrorDetails {
  /** The HTTP status, or `undefined` when HealthyData was not reached. */
  readonly status?: number;
  /** The message of HealthyData's error payload, if it sent one. */
  readonly detail?: string;
  /** The machine-readable reason, such as `ValidationResourceLimit` or `ValidationTimeout`. */
  readonly code?: string;
  /** The SHACL violations of a refused write. */
  readonly violations?: readonly HealthyDataViolation[];
}

export class HealthyDataError extends Error {
  override readonly name = 'HealthyDataError';
  readonly status: number | undefined;
  readonly detail: string | undefined;
  readonly code: string | undefined;
  readonly violations: readonly HealthyDataViolation[];

  constructor(message: string, details: HealthyDataErrorDetails = {}) {
    super(message);
    this.status = details.status;
    this.detail = details.detail;
    this.code = details.code;
    this.violations = details.violations ?? [];
  }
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
   * Writes triples all or nothing (`POST /triples/batch`): HealthyData validates the whole
   * resulting dataset once and commits every triple or none. Resolves to the number written.
   */
  insertAll(items: readonly TripleInput[], options?: InsertOptions): Promise<number>;
}

const PAGE_SIZE = 100;
const RDF_TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';
/** The status that HealthyData answers for a request body above its limit. */
const PAYLOAD_TOO_LARGE = 413;

interface TripleResponse {
  readonly subject: { readonly rawValue: unknown };
  readonly predicate: { readonly rawValue: unknown };
  readonly object: { readonly rawValue: unknown };
}

interface ErrorPayload {
  readonly message?: unknown;
  readonly code?: unknown;
  readonly errors?: unknown;
}

function toStoredTriple(triple: TripleResponse): StoredTriple {
  return {
    subject: String(triple.subject.rawValue),
    predicate: String(triple.predicate.rawValue),
    object: String(triple.object.rawValue),
  };
}

function toViolations(errors: unknown): HealthyDataViolation[] {
  if (!Array.isArray(errors)) {
    return [];
  }
  const text = (value: unknown) => (typeof value === 'string' ? value : undefined);
  return errors
    .filter(
      (error): error is Record<string, unknown> => typeof error === 'object' && error !== null,
    )
    .map((error) => {
      const violation: Record<string, string> = {};
      for (const key of ['code', 'message', 'focusNode', 'path', 'sourceShape'] as const) {
        const value = text(error[key]);
        if (value !== undefined) {
          violation[key] = value;
        }
      }
      return violation;
    });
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
  const baseUrl = withTrailingSlash(options.baseUrl);

  async function request<T>(
    path: string,
    init: RequestInit = {},
    timeoutMs = options.timeoutMs,
  ): Promise<T> {
    const route = path.split('?')[0] ?? path;
    let response: Response;
    try {
      response = await doFetch(new URL(path, baseUrl), {
        ...init,
        headers: {
          accept: 'application/json',
          ...(init.body ? { 'content-type': 'application/json' } : {}),
        },
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error: unknown) {
      throw new HealthyDataError(`HealthyData ${route}: ${describeError(error)}`);
    }
    if (!response.ok) {
      const payload = await errorPayload(response);
      const detail = typeof payload?.message === 'string' ? payload.message : undefined;
      throw new HealthyDataError(
        `HealthyData ${route} answered HTTP ${response.status}${detail ? `: ${detail}` : ''}`,
        {
          status: response.status,
          ...(detail === undefined ? {} : { detail }),
          ...(typeof payload?.code === 'string' ? { code: payload.code } : {}),
          violations: toViolations(payload?.errors),
        },
      );
    }
    return (await response.json()) as T;
  }

  async function triplesWhere(query: Record<string, string>): Promise<StoredTriple[]> {
    const result: StoredTriple[] = [];
    let cursor: string | undefined;
    do {
      const parameters = new URLSearchParams({
        ...query,
        limit: String(PAGE_SIZE),
        includeMetadata: 'false',
        ...(cursor === undefined ? {} : { cursor }),
      });
      const page = await request<{ items: TripleResponse[]; nextCursor?: string }>(
        `triples?${parameters.toString()}`,
      );
      for (const item of page.items) {
        result.push(toStoredTriple(item));
      }
      cursor = page.nextCursor;
    } while (cursor !== undefined);
    return result;
  }

  async function subjectGraphsWith(predicate: string, objectIri: string): Promise<SubjectGraph[]> {
    const result: SubjectGraph[] = [];
    let cursor: string | undefined;
    do {
      const page = await request<{
        items: { subject: { rawValue: unknown }; triples: TripleResponse[] }[];
        nextCursor?: string;
      }>('triples/subjects/search', {
        method: 'POST',
        body: JSON.stringify({
          patterns: [
            {
              predicate: { termType: 'iri', value: predicate },
              objects: [{ termType: 'iri', value: objectIri }],
            },
          ],
          limit: PAGE_SIZE,
          includeMetadata: false,
          ...(cursor === undefined ? {} : { cursor }),
        }),
      });
      for (const item of page.items) {
        result.push({
          subject: String(item.subject.rawValue),
          triples: item.triples.map(toStoredTriple),
        });
      }
      cursor = page.nextCursor;
    } while (cursor !== undefined);
    return result;
  }

  return {
    async probeHealth() {
      const started = now();
      const elapsed = () => roundMs(now() - started);
      try {
        const response = await doFetch(new URL('health', baseUrl), {
          signal: AbortSignal.timeout(options.timeoutMs),
        });
        await response.body?.cancel();
        return response.ok
          ? { status: 'up', durationMs: elapsed() }
          : { status: 'down', durationMs: elapsed(), detail: `HTTP ${response.status}` };
      } catch (error: unknown) {
        return { status: 'down', durationMs: elapsed(), detail: describeError(error) };
      }
    },

    async capabilities() {
      const body = await request<{
        profile: string;
        limits: { maxDataTriples: number; mutationTimeoutMs: number };
      }>('validation/capabilities');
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

    async insertAll(items, insertOptions = {}) {
      const body = JSON.stringify({ mode: 'all-or-nothing', includeItems: false, items });
      const size = new TextEncoder().encode(body).length;
      if (insertOptions.maxBodyBytes !== undefined && size > insertOptions.maxBodyBytes) {
        throw new HealthyDataError(
          `HealthyData triples/batch: the request has ${String(size)} bytes, more than the ${String(insertOptions.maxBodyBytes)} that HealthyData accepts`,
          { status: PAYLOAD_TOO_LARGE },
        );
      }
      const result = await request<{ succeeded: number }>(
        'triples/batch',
        { method: 'POST', body },
        insertOptions.timeoutMs,
      );
      return result.succeeded;
    },
  };
}

/** The JSON error payload of a failed response, if it has one. */
async function errorPayload(response: Response): Promise<ErrorPayload | undefined> {
  try {
    const payload: unknown = await response.json();
    return typeof payload === 'object' && payload !== null ? payload : undefined;
  } catch {
    return undefined;
  }
}

function withTrailingSlash(url: URL): URL {
  const copy = new URL(url);
  if (!copy.pathname.endsWith('/')) {
    copy.pathname = `${copy.pathname}/`;
  }
  return copy;
}

function roundMs(value: number): number {
  return Math.round(value * 10) / 10;
}

function describeError(error: unknown): string {
  if (error instanceof DOMException && error.name === 'TimeoutError') {
    return 'timeout';
  }
  if (error instanceof Error) {
    const cause = error.cause instanceof Error ? `: ${error.cause.message}` : '';
    return `${error.message}${cause}`;
  }
  return 'unknown error';
}

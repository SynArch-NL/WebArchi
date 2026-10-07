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

export class HealthyDataError extends Error {
  override readonly name = 'HealthyDataError';
  readonly status: number | undefined;

  constructor(message: string, status?: number) {
    super(message);
    this.status = status;
  }
}

export interface HealthyDataClient {
  probeHealth(): Promise<HealthyDataProbe>;
  /** All triples with the given predicate (`GET /triples`, every page). */
  triplesWithPredicate(predicate: string): Promise<StoredTriple[]>;
  /** The graphs of all subjects with the given `rdf:type` (`POST /triples/subjects/search`). */
  subjectGraphsOfType(type: string): Promise<SubjectGraph[]>;
}

const PAGE_SIZE = 100;
const RDF_TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';

interface TripleResponse {
  readonly subject: { readonly rawValue: unknown };
  readonly predicate: { readonly rawValue: unknown };
  readonly object: { readonly rawValue: unknown };
}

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
  const baseUrl = withTrailingSlash(options.baseUrl);

  async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
    let response: Response;
    try {
      response = await doFetch(new URL(path, baseUrl), {
        ...init,
        headers: {
          accept: 'application/json',
          ...(init.body ? { 'content-type': 'application/json' } : {}),
        },
        signal: AbortSignal.timeout(options.timeoutMs),
      });
    } catch (error: unknown) {
      throw new HealthyDataError(
        `HealthyData ${path.split('?')[0] ?? path}: ${describeError(error)}`,
      );
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new HealthyDataError(
        `HealthyData ${path.split('?')[0] ?? path} answered HTTP ${response.status}`,
        response.status,
      );
    }
    return (await response.json()) as T;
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

    async triplesWithPredicate(predicate) {
      const result: StoredTriple[] = [];
      let cursor: string | undefined;
      do {
        const query = new URLSearchParams({
          predicateType: 'uri',
          predicateValue: predicate,
          limit: String(PAGE_SIZE),
          includeMetadata: 'false',
          ...(cursor === undefined ? {} : { cursor }),
        });
        const page = await request<{ items: TripleResponse[]; nextCursor?: string }>(
          `triples?${query.toString()}`,
        );
        result.push(...page.items.map(toStoredTriple));
        cursor = page.nextCursor;
      } while (cursor !== undefined);
      return result;
    },

    async subjectGraphsOfType(type) {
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
                predicate: { termType: 'iri', value: RDF_TYPE },
                objects: [{ termType: 'iri', value: type }],
              },
            ],
            limit: PAGE_SIZE,
            ...(cursor === undefined ? {} : { cursor }),
          }),
        });
        result.push(
          ...page.items.map((item) => ({
            subject: String(item.subject.rawValue),
            triples: item.triples.map(toStoredTriple),
          })),
        );
        cursor = page.nextCursor;
      } while (cursor !== undefined);
      return result;
    },
  };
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

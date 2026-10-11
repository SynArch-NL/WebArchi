// The typed HealthyData API (openapi-fetch over the generated types) and the error handling that
// every call shares. Generic: nothing here knows about models or ArchiMate.

import createClient, { type Client } from 'openapi-fetch';

import type { paths } from './generated/healthydata-api.ts';

export type HealthyDataApi = Client<paths>;

/**
 * The largest page that HealthyData serves for `GET /triples` and `POST /triples/subjects/search`:
 * the `maximum` of their `limit` in the contract snapshot (`TRIPLE_MAX_LIMIT`, since `main`
 * `1faecc6`). Without a limit, a page holds 50. Asking for the largest page makes fewer pages follow
 * one another in a large read, such as the view of 500 objects of
 * docs/measurements/iteration08-view-open.md.
 */
export const MAX_PAGE_SIZE = 1000;

export interface HealthyDataApiOptions {
  /** The base URL of HealthyData, also with a path, such as `http://healthydata-api:3000`. */
  readonly baseUrl: URL | string;
  readonly fetch?: typeof globalThis.fetch;
}

export function createHealthyDataApi(options: HealthyDataApiOptions): HealthyDataApi {
  const doFetch = options.fetch ?? globalThis.fetch;
  return createClient<paths>({
    baseUrl: String(options.baseUrl).replace(/\/+$/, ''),
    // Late binding, so that a test can replace globalThis.fetch after the client exists.
    fetch: (request) => doFetch(request),
  });
}

/** One SHACL violation of a write that HealthyData refused. */
export interface HealthyDataViolation {
  readonly code?: string;
  readonly message?: string;
  readonly focusNode?: string;
  readonly path?: string;
  readonly sourceShape?: string;
}

export interface HealthyDataErrorDetails {
  /** The HTTP status, when HealthyData answered. */
  readonly status?: number;
  /** HealthyData's message, or the start of a response that is not JSON. */
  readonly detail?: string;
  /** The machine-readable reason, such as `ValidationResourceLimit` or `ValidationTimeout`. */
  readonly code?: string;
  /** The SHACL violations of a refused write. */
  readonly violations?: readonly HealthyDataViolation[];
  /** The response body, parsed when it is JSON. */
  readonly body?: unknown;
}

export class HealthyDataError extends Error {
  override readonly name = 'HealthyDataError';
  readonly status: number | undefined;
  readonly detail: string | undefined;
  readonly code: string | undefined;
  readonly violations: readonly HealthyDataViolation[];
  readonly body: unknown;

  constructor(message: string, details: HealthyDataErrorDetails = {}) {
    super(message);
    this.status = details.status;
    this.detail = details.detail;
    this.code = details.code;
    this.violations = details.violations ?? [];
    this.body = details.body;
  }
}

/** What an openapi-fetch call resolves to. */
interface FetchResult {
  readonly data?: unknown;
  readonly error?: unknown;
  readonly response: Response;
}

/**
 * Runs one call to HealthyData with a time limit and resolves to its response body, typed by the
 * caller. Every failure becomes a {@link HealthyDataError}: a network error or timeout (without a
 * status), an error status (with HealthyData's message, reason code, and violations), or a
 * response that is not JSON.
 * @param route the method and path for messages, such as `POST /triples/batch`
 * @param run the openapi-fetch call, with the signal that ends it after `timeoutMs`
 */
export async function send<T>(
  route: string,
  run: (signal: AbortSignal) => Promise<FetchResult>,
  timeoutMs: number,
): Promise<T> {
  let result: FetchResult;
  try {
    result = await run(AbortSignal.timeout(timeoutMs));
  } catch (error: unknown) {
    if (error instanceof SyntaxError) {
      throw new HealthyDataError(`HealthyData ${route} answered without JSON`);
    }
    throw new HealthyDataError(`HealthyData ${route}: ${describeError(error)}`, {
      detail: describeError(error),
    });
  }
  const { response } = result;
  if (!response.ok) {
    const payload = result.error;
    const record = typeof payload === 'object' && payload !== null ? payload : undefined;
    const message = record !== undefined && 'message' in record ? record.message : undefined;
    const detail =
      typeof message === 'string'
        ? message
        : typeof payload === 'string' && payload !== ''
          ? payload.slice(0, 500)
          : undefined;
    const code = record !== undefined && 'code' in record ? record.code : undefined;
    throw new HealthyDataError(
      `HealthyData ${route} answered HTTP ${String(response.status)}${detail ? `: ${detail}` : ''}`,
      {
        status: response.status,
        ...(detail === undefined ? {} : { detail }),
        ...(typeof code === 'string' ? { code } : {}),
        violations: toViolations(record !== undefined && 'errors' in record ? record.errors : []),
        body: payload,
      },
    );
  }
  return result.data as T;
}

/** A short reason for a network failure: `timeout`, or the message with its cause. */
export function describeError(error: unknown): string {
  if (error instanceof DOMException && error.name === 'TimeoutError') {
    return 'timeout';
  }
  if (error instanceof Error) {
    const cause = error.cause instanceof Error ? `: ${error.cause.message}` : '';
    return `${error.message}${cause}`;
  }
  return String(error);
}

/** The SHACL violations in HealthyData's `errors`, of a refused write or of a dry run. */
export function toViolations(errors: unknown): HealthyDataViolation[] {
  if (!Array.isArray(errors)) {
    return [];
  }
  return errors
    .filter(
      (error): error is Record<string, unknown> => typeof error === 'object' && error !== null,
    )
    .map((error) => {
      const violation: Record<string, string> = {};
      for (const key of ['code', 'message', 'focusNode', 'path', 'sourceShape'] as const) {
        const value = error[key];
        if (typeof value === 'string') {
          violation[key] = value;
        }
      }
      return violation;
    });
}

/** A page of a HealthyData collection. */
export interface Page<T> {
  readonly items: readonly T[];
  readonly nextCursor?: string;
}

/** All items of a paged collection, page by page with HealthyData's cursor. */
export async function allPages<T>(
  page: (cursor: string | undefined) => Promise<Page<T>>,
): Promise<T[]> {
  const items: T[] = [];
  let cursor: string | undefined;
  do {
    const current = await page(cursor);
    items.push(...current.items);
    cursor = current.nextCursor;
  } while (cursor !== undefined);
  return items;
}

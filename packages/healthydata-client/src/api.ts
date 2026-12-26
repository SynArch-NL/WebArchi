// The typed HealthyData API (the fetch client and the functions per operation that
// @hey-api/openapi-ts generates from the contract snapshot) and the error handling that every call
// shares. Generic: nothing here knows about models or ArchiMate.

import {
  ClientCertificate,
  type ClientCertificateFiles,
  type ClientCertificateOptions,
} from './client-certificate.ts';
import { createClient, type Client } from './generated/client/index.ts';
import { isOnBehalfOf, ON_BEHALF_OF_MAX_LENGTH } from './on-behalf-of.ts';
import { rejectWithoutAnswer } from './reject-without-answer.ts';

/**
 * The client of one caller, which every generated function of the contract takes as its `client`,
 * such as `triplesControllerFindTriples({ client: api, query })`.
 */
export type HealthyDataApi = Client;

/**
 * The largest page that HealthyData serves for `GET /triples` and `POST /triples/subjects/search`:
 * the `maximum` of their `limit` in the contract snapshot (`TRIPLE_MAX_LIMIT`, since `main`
 * `1faecc6`). Without a limit, a page holds 50. Asking for the largest page makes fewer pages follow
 * one another in a large read, such as the view of 500 objects of
 * docs/measurements/iteration08-view-open.md.
 */
export const MAX_PAGE_SIZE = 1000;

export interface HealthyDataApiOptions {
  /**
   * The base URL of HealthyData, also with a path, such as `https://healthydata-api:3000`. Over
   * `https`, the caller trusts the root of the stack's CA (`NODE_EXTRA_CA_CERTS`).
   */
  readonly baseUrl: URL | string;
  /**
   * The `fetch` every call goes through, by default the global one. It gets the `RequestInit`
   * with the `dispatcher` of {@link clientCertificate} as its second argument and must pass it
   * on to the global `fetch`.
   */
  readonly fetch?: typeof globalThis.fetch;
  /**
   * The caller's client certificate (HealthyData's phase 1b.2), presented on every connection to
   * HealthyData: its files, re-read when they change, or a {@link ClientCertificate} to share.
   * HealthyData authenticates the client whose `certificateSubject` is its CN, and since W5d
   * (`TLS_CLIENT_CERT=required`) nothing else: without it, every call but `/health` and `/docs`
   * answers `401`. No `Authorization` header is ever sent; the bearer secrets are gone.
   */
  readonly clientCertificate?: ClientCertificateFiles | ClientCertificate;
  /** How a certificate given as files is checked (a {@link ClientCertificate} has its own). */
  readonly clientCertificateOptions?: ClientCertificateOptions;
  /**
   * The end user the calls are made for, sent as `x-on-behalf-of` with every call; HealthyData
   * logs it and keeps it as a session setting of its transaction. At most 256 printable characters.
   * A fixed value, or a function asked at every call, so that a caller that serves several users
   * names the one of the request that runs (ADR-0016); `undefined` from it sends no header.
   */
  readonly onBehalfOf?: string | (() => string | undefined);
}

/**
 * The typed HealthyData API. Every call goes through one `fetch`, which adds `x-on-behalf-of` and
 * the client certificate, so no route can be called without them.
 * @throws Error when `onBehalfOf` does not fit HealthyData's limits.
 */
export function createHealthyDataApi(options: HealthyDataApiOptions): HealthyDataApi {
  const doFetch = options.fetch ?? globalThis.fetch;
  const { onBehalfOf } = options;
  const certificate =
    options.clientCertificate === undefined ||
    options.clientCertificate instanceof ClientCertificate
      ? options.clientCertificate
      : new ClientCertificate(options.clientCertificate, options.clientCertificateOptions);
  const checkOnBehalfOf = (value: string): string => {
    if (!isOnBehalfOf(value)) {
      throw new Error(
        `x-on-behalf-of must be 1 to ${String(ON_BEHALF_OF_MAX_LENGTH)} printable ASCII characters, ` +
          `got ${JSON.stringify(value.slice(0, 80))}${value.length > 80 ? '…' : ''}`,
      );
    }
    return value;
  };
  if (typeof onBehalfOf === 'string') {
    checkOnBehalfOf(onBehalfOf);
  }
  const client = createClient({
    // The slashes at the end, from the first of them only: one pass over the text.
    baseUrl: String(options.baseUrl).replace(/(?<!\/)\/+$/, ''),
    // HealthyData answers JSON; anything else fails as "answered without JSON" (see send), where
    // the client's default would take the response's content type at its word.
    parseAs: 'json',
    // Late binding, so that a test can replace globalThis.fetch after the client exists.
    fetch: (input, init) => {
      // The generated client passes a Request; anything else is made one, to set its header.
      const request = input instanceof Request ? input : new Request(input, init);
      const actor = typeof onBehalfOf === 'function' ? onBehalfOf() : onBehalfOf;
      if (actor !== undefined) {
        request.headers.set('x-on-behalf-of', checkOnBehalfOf(actor));
      }
      // The Agent of the current certificate; a renewed one gives the next connection a new Agent.
      return certificate === undefined
        ? doFetch(request)
        : doFetch(request, { dispatcher: certificate.dispatcher() });
    },
  });
  rejectWithoutAnswer(client);
  return client;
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

/** HealthyData's answer to a call without an accepted client certificate. */
export const UNAUTHORIZED = 401;
/** HealthyData's answer to a client without the scope a call needs. */
export const FORBIDDEN = 403;

/**
 * What a call of the generated client resolves to: the data, or the error body with the response.
 * A failure without an answer rejects instead (reject-without-answer.ts).
 */
interface FetchResult {
  readonly data?: unknown;
  readonly error?: unknown;
  readonly response?: Response;
}

/**
 * Runs one call to HealthyData with a time limit and resolves to its response body, typed by the
 * caller. Every failure becomes a {@link HealthyDataError}: a network error or timeout (without a
 * status), an error status (with HealthyData's message, reason code, and violations), or a
 * response that is not JSON.
 * @param route the method and path for messages, such as `POST /triples/batch`
 * @param run the call of a generated function, with the signal that ends it after `timeoutMs`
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
      throw new HealthyDataError(`Trilibre ${route} answered without JSON`);
    }
    throw new HealthyDataError(`Trilibre ${route}: ${describeError(error)}`, {
      detail: describeError(error),
    });
  }
  const { response } = result;
  if (response === undefined) {
    // Not reached: a call without a response rejects (reject-without-answer.ts).
    throw new HealthyDataError(`Trilibre ${route}: no response`);
  }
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
    // HealthyData answers 401 with the same body for a missing, unknown, or refused client
    // certificate (ADR-0015); a 403 names the missing scope in its message.
    const hint =
      response.status === UNAUTHORIZED
        ? ' (the client certificate is missing or not accepted)'
        : '';
    throw new HealthyDataError(
      `Trilibre ${route} answered HTTP ${String(response.status)}${detail ? `: ${detail}` : ''}${hint}`,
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

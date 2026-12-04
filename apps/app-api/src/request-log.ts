// What the app-api logs of a request (#299). Fastify logs every request once as it comes in
// (`incoming request`, with the request) and once as it ends (`request completed`, with the status
// and the time); both lines and those of the route between them carry the request's `reqId`.
// Fastify's own serialiser of the request writes the address with its query, which may hold a
// sign-in's code and state, a search's text, or the route to return to. The log holds the path
// alone, as the web's nginx logs it (`apps/web/nginx.conf`, `log_format webarchi`), so the two
// logs of a stack follow one rule. No header is logged but the host that the request names (its
// `Host`, or `X-Forwarded-Host` from the trusted proxy): no cookie, no token, not the page the
// request came from, and not `accept-version`, which Fastify's serialiser logs as `version` and no
// route of the app-api reads.

import type { LogLevel } from './config.ts';

/** Where the lines of the log go: one call for every line, as JSON with a line end. */
export interface LogStream {
  write(line: string): void;
}

/** What the serialiser reads of a request: Fastify's request, or Node's in a line of its own. */
interface LoggedRequest {
  readonly method?: string | undefined;
  readonly url?: string | undefined;
  readonly host?: string | undefined;
  readonly ip?: string | undefined;
  readonly socket?: { readonly remotePort?: number | undefined } | null | undefined;
}

/**
 * The path of a request's address: up to the query, or up to a fragment, which no browser sends
 * and after which the router reads a query too. It is the path as the client sent it, not decoded.
 */
export function pathOf(url: string): string {
  const end = url.search(/[?#]/);
  return end === -1 ? url : url.slice(0, end);
}

/**
 * A request in the log: the fields of Fastify's own serialiser, with the path where that one has
 * the address with its query, and without its `version`, which is the text of a header that the
 * client chooses and the app-api has no use for (it has no versioned routes).
 */
export function loggedRequest(request: LoggedRequest) {
  const remotePort = request.socket?.remotePort;
  return {
    ...(request.method === undefined ? {} : { method: request.method }),
    ...(request.url === undefined ? {} : { url: pathOf(request.url) }),
    ...(request.host === undefined ? {} : { host: request.host }),
    ...(request.ip === undefined ? {} : { remoteAddress: request.ip }),
    ...(remotePort === undefined ? {} : { remotePort }),
  };
}

/**
 * The options of the app-api's logger: its level, the serialiser of a request above, and Fastify's
 * own for a response (the status) and an error. Without a stream the log goes to the standard
 * output.
 */
export function loggerOptions(level: LogLevel, stream?: LogStream) {
  return {
    level,
    serializers: { req: loggedRequest },
    ...(stream === undefined ? {} : { stream }),
  };
}

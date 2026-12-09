// What the app-api logs of a request (#299). Fastify logs every request once as it comes in
// (`incoming request`, with the request) and once as it ends (`request completed`, with the status
// and the time); both lines and those of the route between them carry the request's `reqId`.
// Fastify's own serialiser of the request writes the address with its query, which may hold a
// sign-in's code and state, a search's text, or the route to return to. The log holds the path
// alone, as the web's nginx logs it (`apps/web/nginx.conf`, `log_format webarchi`), so the two
// logs of a stack follow one rule. No header is logged but the host that the request names (its
// `Host`, or `X-Forwarded-Host` from the trusted proxy): no cookie, no token, not the page the
// request came from, and not `accept-version`, which Fastify's serialiser logs as `version` and no
// route of the app-api reads. Fastify's warning for a reply sent twice names the address too, which
// no serialiser reaches; the logger's hook cuts the query from it (#352, below).

import type { FastifyLogFn } from 'fastify';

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
 * Fastify's warning for a reply sent twice, the defect of a route, names the request's address with
 * its query, in two forms (#352). A second `reply.send` logs the error `FST_ERR_REP_ALREADY_SENT` as
 * `err`, with the address in its message and its stack, and pino writes that message as the line's
 * `msg` too, before any serialiser runs. A reply whose headers are already out logs a plain message
 * with the address. The texts are Fastify's (its `lib/errors.js` and `lib/reply.js`):
 *
 *   Reply was already sent, did you forget to "return reply" in "<address>" (<method>)?
 *   Reply was already sent, did you forget to "return reply" in the "<address>" (<method>) route?
 *
 * The pattern finds the address in either, also in the first line of the stack; a change of the
 * texts fails `apps/app-api/test/request-log.test.ts`, which makes a route answer twice.
 */
const ALREADY_SENT_CODE = 'FST_ERR_REP_ALREADY_SENT';
const ALREADY_SENT_TEXT = 'Reply was already sent, did you forget to "return reply" in ';
const ALREADY_SENT_ADDRESS =
  /(did you forget to "return reply" in (?:the )?")(.*)(" \([^()\n]*\)(?: route)?\?)/;

/** A text of the warning with the path of the address in place of the address. */
function alreadySentWithPath(text: string): string {
  return text.replace(
    ALREADY_SENT_ADDRESS,
    (_text, before: string, address: string, after: string) =>
      `${before}${pathOf(address)}${after}`,
  );
}

/**
 * The logger's hook of every call (pino's `hooks.logMethod`), before pino reads the arguments: the
 * warning for a reply sent twice gets the path in place of the address, in both forms. The error of
 * the first form is Fastify's own, made for this one line, so its message and stack are cut where
 * it stands. Every other call passes as it came.
 */
export function withoutQueryOfReplySentTwice(
  this: unknown,
  args: Parameters<FastifyLogFn>,
  method: FastifyLogFn,
): void {
  const [first] = args;
  if (typeof first === 'string' && first.startsWith(ALREADY_SENT_TEXT)) {
    args[0] = alreadySentWithPath(first);
  } else if (typeof first === 'object' && first !== null && 'err' in first) {
    const error = first.err;
    if (error instanceof Error && 'code' in error && error.code === ALREADY_SENT_CODE) {
      error.message = alreadySentWithPath(error.message);
      if (error.stack !== undefined) {
        error.stack = alreadySentWithPath(error.stack);
      }
    }
  }
  method.apply(this, args);
}

/**
 * The options of the app-api's logger: its level, the serialiser of a request above, Fastify's own
 * for a response (the status) and an error, and the hook above. Without a stream the log goes to
 * the standard output.
 */
export function loggerOptions(level: LogLevel, stream?: LogStream) {
  return {
    level,
    serializers: { req: loggedRequest },
    hooks: { logMethod: withoutQueryOfReplySentTwice },
    ...(stream === undefined ? {} : { stream }),
  };
}

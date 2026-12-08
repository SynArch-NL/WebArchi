// What the app-api logs of a request (#299). Fastify logs every request once as it comes in
// (`incoming request`, with the request) and once as it ends (`request completed`, with the status
// and the time); both lines and those of the route between them carry the request's `reqId`.
// Fastify's own serialiser of the request writes the address with its query, which may hold a
// sign-in's code and state, a search's text, or the route to return to. The log holds the path
// alone, as the web's nginx logs it (`apps/web/nginx.conf`, `log_format webarchi`), so the two
// logs of a stack follow one rule. No header is logged but the host that the request names (its
// `Host`, or `X-Forwarded-Host` from the trusted proxy): no cookie, no token, not the page the
// request came from, and not `accept-version`, which Fastify's serialiser logs as `version` and no
// route of the app-api reads. The client's address and the host are read with the proxies that the
// app-api trusts, as Fastify reads them for a route, also for a request that the router refuses,
// whose request Fastify builds without them (#373).

import type { IncomingMessage } from 'node:http';

import proxyAddr from '@fastify/proxy-addr';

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
  /** Node's request under Fastify's, from which the client is read behind a trusted proxy. */
  readonly raw?: IncomingMessage | undefined;
}

/** Whether an address, the given number of hops from the app-api, is a proxy that it trusts. */
type Trust = (address: string, hop: number) => boolean;

/**
 * The client's address and the host of a request behind the proxies that the app-api trusts: as
 * Fastify gives them to a routed request with the same `trustProxy` (`request.ip` from
 * `X-Forwarded-For`, by the same library; `request.host` from the last `X-Forwarded-Host` when
 * the connection comes from a trusted proxy, else from `Host`), here from Node's request. The
 * request of a router's refusal (`frameworkErrors`) is Fastify's base request, whose `ip` and
 * `host` are the connection's address and the `Host` header whatever the proxy (#373).
 */
function forwardedClient(raw: IncomingMessage, trust: Trust): { ip: string; host: string } {
  const peer = raw.socket.remoteAddress;
  // One text: Node joins the values of this header with commas when a request repeats it.
  const forwardedHost = raw.headers['x-forwarded-host'];
  const host =
    typeof forwardedHost === 'string' &&
    forwardedHost !== '' &&
    peer !== undefined &&
    trust(peer, 0)
      ? (forwardedHost.split(',').at(-1) ?? '').trim()
      : (raw.headers.host ?? '');
  return { ip: proxyAddr(raw, trust), host };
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
export function loggedRequest(request: LoggedRequest, trust?: Trust) {
  const remotePort = request.socket?.remotePort;
  const { host, ip } =
    trust === undefined || request.raw?.socket.remoteAddress === undefined
      ? request
      : forwardedClient(request.raw, trust);
  return {
    ...(request.method === undefined ? {} : { method: request.method }),
    ...(request.url === undefined ? {} : { url: pathOf(request.url) }),
    ...(host === undefined ? {} : { host }),
    ...(ip === undefined ? {} : { remoteAddress: ip }),
    ...(remotePort === undefined ? {} : { remotePort }),
  };
}

/**
 * The options of the app-api's logger: its level, the serialiser of a request above with the
 * proxies that the app-api trusts (`WEBARCHI_APP_API_TRUST_PROXY`, none by default), and Fastify's
 * own for a response (the status) and an error. Without a stream the log goes to the standard
 * output.
 */
export function loggerOptions(
  level: LogLevel,
  stream?: LogStream,
  trustProxy: readonly string[] = [],
) {
  const trust = trustProxy.length > 0 ? proxyAddr.compile([...trustProxy]) : undefined;
  return {
    level,
    serializers: { req: (request: LoggedRequest) => loggedRequest(request, trust) },
    ...(stream === undefined ? {} : { stream }),
  };
}

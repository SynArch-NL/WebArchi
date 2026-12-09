// The answers that Fastify's router and Node's HTTP parser give before any hook or route of the
// app-api runs, in the error shape of the app-api (development agreements §7, issue #373). Without
// these handlers, the router answered a parameter of a path above its limit (414) and a malformed
// percent-encoding (400) with Fastify's own body, which names the whole path in its message, and
// the parser answered a request that it cannot read (400, 408, 431) with `{error, message,
// statusCode}`. The message of every answer here is the app-api's own and names no part of the
// request; the field `path` of a router's refusal is the request's, as in every answer of the
// shape.

import { STATUS_CODES, ServerResponse } from 'node:http';
import type { Socket } from 'node:net';

import type {
  ConnectionError,
  FastifyError,
  FastifyInstance,
  FastifyReply,
  FastifyRequest,
} from 'fastify';

import { announcesBody } from './access/authentication.ts';
import { sendFailure, type ErrorResponse, type Failure } from './errors.ts';

/** What a refusal answers: its status, its reason code, and its message. */
export type Refusal = Pick<Failure, 'statusCode' | 'code' | 'message'>;

/** The router's refusals of a path, by the code of Fastify's error. */
const ROUTER_REFUSALS: Readonly<Record<string, Refusal>> = {
  // A parameter above the router's `maxParamLength`, 400 code units (`app.ts`, #326).
  FST_ERR_MAX_PARAM_LENGTH: {
    statusCode: 414,
    code: 'PathParameterTooLong',
    message: 'A parameter in the path is too long',
  },
  // A percent sign that encodes no byte, or an absolute address whose path cannot be read.
  FST_ERR_BAD_URL: {
    statusCode: 400,
    code: 'InvalidRequest',
    message: 'The path of the request is not a valid address',
  },
};

/**
 * Answers a request that the router refuses before any hook runs (Fastify's `frameworkErrors`):
 * in the error shape, to every caller whatever its session, as the answer to an unknown route is
 * (#295). Fastify has logged the request as it came in, by its path and with the client that the
 * trusted proxy names (`request-log.ts`); the line that ends it is written here, as no route's
 * listeners are set for it, with the time from the refusal to the answer's end, as Fastify's
 * `reply.elapsedTime` is 0 for such a request. The body that the request announced is not read:
 * the connection closes after the answer, as after the authentication's refusals (#298), so that
 * Node does not read and discard the rest of it. Another error of the router (an asynchronous
 * constraint, which no route of the app-api has) is a 500, logged.
 */
export function answerRouterRefusal(
  error: FastifyError,
  request: FastifyRequest,
  reply: FastifyReply,
): void {
  const start = performance.now();
  reply.raw.once('finish', () => {
    reply.log.info({ res: reply, responseTime: performance.now() - start }, 'request completed');
  });
  if (announcesBody(request)) {
    void reply.header('connection', 'close');
  }
  const refusal = ROUTER_REFUSALS[error.code];
  void sendFailure(
    request,
    reply,
    refusal ?? { statusCode: 500, code: 'InternalError', message: 'Internal server error', error },
  );
}

/**
 * The parser's refusals of a request that it cannot read, by the code of Node's error; any other
 * code is {@link UNREADABLE_REQUEST}. Their statuses are below 500, as the answer goes on the
 * connection without the line that `errors.ts` logs from 500 up (development agreements §7;
 * `failure-answers.test.ts` reads them).
 */
export const PARSER_REFUSALS: ReadonlyMap<string, Refusal> = new Map([
  // The request line and the headers together beyond Node's limit (16 KiB by default).
  [
    'HPE_HEADER_OVERFLOW',
    {
      statusCode: 431,
      code: 'RequestHeadersTooLarge',
      message: 'The headers of the request are too large',
    },
  ],
  // The headers did not arrive within Node's `headersTimeout`.
  [
    'ERR_HTTP_REQUEST_TIMEOUT',
    { statusCode: 408, code: 'RequestTimeout', message: 'The request did not arrive in time' },
  ],
]);
/** An unknown method, a malformed `content-length` or chunk, or anything else that is not HTTP. */
export const UNREADABLE_REQUEST: Refusal = {
  statusCode: 400,
  code: 'InvalidRequest',
  message: 'The request is not valid HTTP',
};

/**
 * The answer, as it goes on the connection, to a request that the parser cannot read: the error
 * shape with an empty `method` and `path`. They stay empty also when the parser read the request's
 * line and headers and failed on its body, as the answer does not depend on how far it read.
 */
export function parserAnswer(code: string, now: Date = new Date()): string {
  const { statusCode, ...refusal } = PARSER_REFUSALS.get(code) ?? UNREADABLE_REQUEST;
  const shape: ErrorResponse = {
    statusCode,
    ...refusal,
    method: '',
    path: '',
    timestamp: now.toISOString(),
  };
  const body = JSON.stringify(shape);
  return [
    `HTTP/1.1 ${String(statusCode)} ${STATUS_CODES[statusCode] ?? ''}`,
    'content-type: application/json; charset=utf-8',
    `content-length: ${String(Buffer.byteLength(body))}`,
    'connection: close',
    '',
    body,
  ].join('\r\n');
}

/**
 * Answers a connection whose request the HTTP parser cannot read (Fastify's `clientErrorHandler`,
 * bound to the app), as Fastify's own handler does but in the error shape: nothing on a connection
 * that the client has already closed, the answer when the connection can still take it, and then
 * the connection is closed. Like Node's own handler, it writes nothing while a response of an
 * earlier request on the connection is under way (a stream of events), whose body the answer
 * would cut into; a response whose request was read but whose body was not, and which has sent
 * nothing, gets the answer. A refusal below 500 is not logged (`errors.ts`), but for the line at
 * `trace` with the error, which Fastify's own handler wrote before and this one writes now: its
 * `rawPacket` holds the request's bytes (`docs/testing.md`, "Where a query can still reach a log";
 * what `trace` may hold is #352's).
 */
export function answerUnreadableRequest(
  this: FastifyInstance,
  error: ConnectionError,
  socket: Socket,
): void {
  if (error.code === 'ECONNRESET' || socket.destroyed) {
    return;
  }
  this.log.trace({ err: error }, 'client error');
  // Node's server keeps the response under way on its connection; its own handler reads it too.
  const underWay: unknown = Reflect.get(socket, '_httpMessage');
  if (socket.writable && !(underWay instanceof ServerResponse && underWay.headersSent)) {
    socket.write(parserAnswer(error.code));
  }
  socket.destroy(error);
}

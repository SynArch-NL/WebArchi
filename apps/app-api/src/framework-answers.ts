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
type Refusal = Pick<Failure, 'statusCode' | 'code' | 'message'>;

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
 * (#295). Fastify has logged the request as it came in, by its path (`request-log.ts`); the line
 * that ends it is written here, as no route's listeners are set for it. The body that the request
 * announced is not read: the connection closes after the answer, as after the authentication's
 * refusals (#298), so that Node does not read and discard the rest of it. Another error of the
 * router (an asynchronous constraint, which no route of the app-api has) is a 500, logged.
 */
export function answerRouterRefusal(
  error: FastifyError,
  request: FastifyRequest,
  reply: FastifyReply,
): void {
  reply.raw.once('finish', () => {
    reply.log.info({ res: reply, responseTime: reply.elapsedTime }, 'request completed');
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

/** The parser's refusal of a request that it cannot read, by the code of Node's error. */
function parserRefusal(code: string): Refusal {
  switch (code) {
    // The request line and the headers together beyond Node's limit (16 KiB by default).
    case 'HPE_HEADER_OVERFLOW':
      return {
        statusCode: 431,
        code: 'RequestHeadersTooLarge',
        message: 'The headers of the request are too large',
      };
    // The headers did not arrive within Node's `headersTimeout`.
    case 'ERR_HTTP_REQUEST_TIMEOUT':
      return {
        statusCode: 408,
        code: 'RequestTimeout',
        message: 'The request did not arrive in time',
      };
    // An unknown method, a malformed `content-length`, or anything else that is not HTTP.
    default:
      return { statusCode: 400, code: 'InvalidRequest', message: 'The request is not valid HTTP' };
  }
}

/**
 * The answer, as it goes on the connection, to a request that the parser cannot read: the error
 * shape with an empty `method` and `path`, as no request was read.
 */
export function parserAnswer(code: string, now: Date = new Date()): string {
  const { statusCode, ...refusal } = parserRefusal(code);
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
 * would cut into. A refusal below 500 is not logged (`errors.ts`), but for Fastify's own line at
 * `trace`, which this keeps (`docs/testing.md`, "Where a query can still reach a log").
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

import type { FastifyReply, FastifyRequest } from 'fastify';
import { Type, type Static } from 'typebox';

/** The error shape of the app-api, the same as HealthyData's (development agreements §7). */
export const ErrorResponse = Type.Object({
  statusCode: Type.Integer(),
  code: Type.Optional(
    Type.String({ description: 'Machine-readable reason, for example MetamodelNotInstalled.' }),
  ),
  message: Type.String(),
  method: Type.String(),
  path: Type.String(),
  timestamp: Type.String({ format: 'date-time' }),
  required: Type.Optional(
    Type.Object(
      { level: Type.Optional(Type.String()), role: Type.Optional(Type.String()) },
      { description: 'With 403 Forbidden: the level or the role the route needs (ADR-0016).' },
    ),
  ),
});

export type ErrorResponse = Static<typeof ErrorResponse>;

export function errorBody(
  request: FastifyRequest,
  statusCode: number,
  message: string,
  code?: string,
): ErrorResponse {
  return {
    statusCode,
    ...(code === undefined ? {} : { code }),
    message,
    method: request.method,
    path: request.url,
    timestamp: new Date().toISOString(),
  };
}

/** What the client reads when the metamodel could not be loaded, whatever the failed load said. */
export const METAMODEL_UNAVAILABLE_MESSAGE = 'The metamodel could not be loaded';

/**
 * What the client reads for a failure of the storage, whatever the storage said (#308, ADR-0015).
 * The message of such an error is internal: HealthyData's own text, with the route and the status
 * of the app-api's call, or the network error with its cause, which names hosts, addresses, and
 * files of the installation. It goes to the log; the client gets the reason code and these words.
 * `MetamodelUnavailable` is such a failure too: the metamodel is loaded from the storage, and the
 * error of a route that needs it has the failed load as its cause.
 */
export const STORAGE_FAILURE_MESSAGES: Readonly<Record<string, string>> = {
  MetamodelUnavailable: METAMODEL_UNAVAILABLE_MESSAGE,
  StorageUnavailable: 'The storage did not answer; nothing is known to be lost. Try again later',
  WritesDisabled:
    'The storage takes no changes from this installation now; its administrator finds the reason in the log',
  StorageRejected:
    'The storage refused the request, which a retry does not cure; the administrator finds the reason in the log',
};

/** What a failure answers: its status, its reason code, and the message that the client reads. */
export interface Failure {
  readonly statusCode: number;
  readonly code: string;
  readonly message: string;
  /** What the answer holds beside the error shape, such as the violations of a refused change. */
  readonly extras?: Readonly<Record<string, unknown>>;
  /** The error behind a 5xx, for the log alone: its type, its message, its causes, and its stack. */
  readonly error?: unknown;
}

/**
 * Sends a failure in the error shape of the app-api (#308). Every answer from 500 up leaves a line
 * in the log, with the reason code, the status, and the error with its causes: `error` for a 500,
 * a defect, and `warn` for the others, which say that something the app-api needs cannot do its
 * work now. The line carries the request's `reqId`, as every line of a request does, and nothing
 * of the request itself (`request-log.ts`). A refusal below 500 is the client's to read and is
 * not logged here.
 */
export function sendFailure(
  request: FastifyRequest,
  reply: FastifyReply,
  failure: Failure,
): FastifyReply {
  const { statusCode, code, message } = failure;
  if (statusCode >= 500) {
    const fields = {
      code,
      statusCode,
      ...(failure.error === undefined ? {} : { err: failure.error }),
    };
    if (statusCode === 500) {
      request.log.error(fields, 'request failed');
    } else {
      request.log.warn(fields, 'request failed');
    }
  }
  return reply
    .code(statusCode)
    .send({ ...errorBody(request, statusCode, message, code), ...failure.extras });
}

/**
 * Sends a domain error, an error of the app-api's own with a reason code, for every route file
 * (#308): the status of its code in the table of its kind (development agreements §7), the line
 * in the log from 500 up, and the body. The message is the error's own, written by the app-api
 * for the client, but for a failure of the storage, whose message is internal
 * ({@link STORAGE_FAILURE_MESSAGES}).
 */
export function sendDomainError<Code extends string>(
  request: FastifyRequest,
  reply: FastifyReply,
  error: Error & { readonly code: Code },
  statuses: Readonly<Record<Code, number>>,
  extras?: Readonly<Record<string, unknown>>,
): FastifyReply {
  return sendFailure(request, reply, {
    statusCode: statuses[error.code],
    code: error.code,
    message: STORAGE_FAILURE_MESSAGES[error.code] ?? error.message,
    ...(extras === undefined ? {} : { extras }),
    error,
  });
}

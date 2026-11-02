// What the routes of the end users share (ADR-0016): the session that the authorization
// guaranteed (authorization.ts enforces every route's declaration), and the status of every
// AccessError.

import type { FastifyReply, FastifyRequest } from 'fastify';

import { ErrorResponse, errorBody } from '../errors.ts';
import type { Session } from './authentication.ts';
import { AccessError } from './access-error.ts';

export const AccessErrorResponse = ErrorResponse;

/** The session that the authorization guaranteed on every route that is not public. */
export function sessionOf(request: FastifyRequest): Session {
  if (request.session === undefined) {
    throw new Error('the route runs without a session');
  }
  return request.session;
}

export const ACCESS_ERROR_STATUS: Readonly<
  Record<AccessError['code'], 400 | 404 | 409 | 500 | 503>
> = {
  UsernameTaken: 409,
  EmailTaken: 409,
  MailUnavailable: 503,
  UserNotFound: 404,
  LastAdmin: 400,
  LastOwner: 400,
  ModelNotFound: 404,
  StoredUserInvalid: 500,
  ValidationFailed: 400,
  ConflictingChange: 409,
  WritesDisabled: 503,
  StorageUnavailable: 503,
};

/** Answers an AccessError in the app-api's error shape; rethrows anything else. */
export function accessFailure(
  request: FastifyRequest,
  reply: FastifyReply,
  error: unknown,
): FastifyReply {
  if (!(error instanceof AccessError)) {
    throw error;
  }
  const status = ACCESS_ERROR_STATUS[error.code];
  return reply.code(status).send(errorBody(request, status, error.message, error.code));
}

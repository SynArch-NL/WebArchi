// What the routes of the end users share (ADR-0016): the session that the authorization
// guaranteed (authorization.ts enforces every route's declaration) and the caller's standing on the
// route's model or template, the status of every AccessError, and the schema of an e-mail address
// (ADR-0017).

import type { FastifyReply, FastifyRequest } from 'fastify';
import { Type } from 'typebox';

import { EMAIL_PATTERN } from '../config.ts';
import { ErrorResponse, sendDomainError } from '../errors.ts';
import type { Session } from './authentication.ts';
import { AccessError } from './access-error.ts';
import type { ModelAccess } from './requirement.ts';

/**
 * An e-mail address as the routes take it (ADR-0017): one `@` with something on either side, the
 * form of the configuration's `EMAIL_PATTERN`; the routes store and compare it in lower case.
 */
export const EmailAddress = Type.String({
  minLength: 3,
  maxLength: 320,
  pattern: EMAIL_PATTERN.source,
  description:
    'The address the user signs in with, in any case; stored and compared in lower case.',
});

export const AccessErrorResponse = ErrorResponse;

/**
 * The session that the authorization guaranteed on every route that is not public. A handler
 * reached without one fails here (500), whatever let the request through: a declaration that
 * changed, or a hook that did not run. It never answers as if everyone might see everything (#316).
 */
export function sessionOf(request: FastifyRequest): Session {
  if (request.session === undefined) {
    throw new Error('the route runs without a session');
  }
  return request.session;
}

/**
 * The caller's standing on the route's model or template, which the authorization set for every
 * route that declares one. Without it the route fails, as {@link sessionOf} does.
 */
export function modelAccessOf(request: FastifyRequest): ModelAccess {
  if (request.modelAccess === undefined) {
    throw new Error("the route runs without the caller's standing on its model or template");
  }
  return request.modelAccess;
}

export const ACCESS_ERROR_STATUS: Readonly<
  Record<AccessError['code'], 400 | 404 | 409 | 500 | 503>
> = {
  EmailTaken: 409,
  MailUnavailable: 503,
  UserNotFound: 404,
  IdentityTaken: 409,
  IdentityNotFound: 404,
  UnknownIssuer: 400,
  LastAdmin: 400,
  LastOwner: 400,
  ModelNotFound: 404,
  StoredUserInvalid: 500,
  ValidationFailed: 400,
  ConflictingChange: 409,
  WritesDisabled: 503,
  StorageUnavailable: 503,
};

/**
 * Answers an AccessError in the app-api's error shape, with its line in the log from 500 up
 * (`sendDomainError`, #308); rethrows anything else.
 */
export function accessFailure(
  request: FastifyRequest,
  reply: FastifyReply,
  error: unknown,
): FastifyReply {
  if (!(error instanceof AccessError)) {
    throw error;
  }
  return sendDomainError(request, reply, error, ACCESS_ERROR_STATUS);
}

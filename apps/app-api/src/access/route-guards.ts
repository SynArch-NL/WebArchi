// What the routes of the end users share (ADR-0016): the session that the authorization
// guaranteed (authorization.ts enforces every route's declaration) and the caller's standing on the
// route's model or template, the status of every AccessError, the refusal of too many attempts, and
// the schema of an e-mail address (ADR-0017).

import type { FastifyReply, FastifyRequest } from 'fastify';
import { Type } from 'typebox';

import { EMAIL_PATTERN } from '../config.ts';
import { ErrorResponse, errorBody, sendDomainError } from '../errors.ts';
import type { Authentication, Session } from './authentication.ts';
import { AccessError, userGone } from './access-error.ts';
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
  Record<AccessError['code'], 400 | 401 | 404 | 409 | 500 | 503>
> = {
  EmailTaken: 409,
  MailUnavailable: 503,
  UserNotFound: 404,
  // The routes answer it as a session that has ended (`sessionEnded`), or as a code that is no
  // longer valid.
  CredentialsChanged: 401,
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

/** The refusal of an attempt by a limit on them, with the seconds to wait (ADR-0017). */
export function tooManyAttempts(
  request: FastifyRequest,
  reply: FastifyReply,
  retryAfter: number,
): FastifyReply {
  return reply
    .code(429)
    .header('retry-after', String(retryAfter))
    .send(errorBody(request, 429, 'Too many attempts; try again later', 'TooManyAttempts'));
}

/**
 * The answer to a request whose session ended while it ran, after the authentication had read the
 * user (`endedMeanwhile`): what the next request of the session is told (ADR-0016). An admin deleted
 * the user (#385), or a change that ends the sessions was written before the request's own. The
 * cookie is treated as the authentication treats it: cleared for a deleted user, and left after such
 * a change, as the session may go on in the same browser with the new token of that change.
 */
export function sessionEnded(
  request: FastifyRequest,
  reply: FastifyReply,
  authentication: Pick<Authentication, 'forget' | 'revoke'>,
  error: unknown,
): FastifyReply {
  const { user } = sessionOf(request);
  const deleted = userGone(error);
  authentication.forget(user);
  if (deleted) {
    authentication.revoke(reply);
  }
  request.log.info(
    { userId: user.id },
    deleted ? 'the user was deleted during their request' : 'the session ended during its request',
  );
  return reply
    .code(401)
    .header('www-authenticate', 'Bearer')
    .send(errorBody(request, 401, 'The session has ended', 'Unauthenticated'));
}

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

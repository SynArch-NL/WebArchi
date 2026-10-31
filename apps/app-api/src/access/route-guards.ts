// What the routes of the end users share (ADR-0016): the guards that need a session or an admin,
// the session a guard guaranteed, and the status of every AccessError. Workset 6a replaces the
// guards by the declaration per route in its schema, enforced by one fail-closed preHandler.

import type { FastifyReply, FastifyRequest } from 'fastify';

import { ErrorResponse, errorBody } from '../errors.ts';
import type { Session } from './authentication.ts';
import { AccessError } from './store.ts';

export const AccessErrorResponse = ErrorResponse;

/** A route of a signed-in user answers 401 to a request without a session before its handler runs. */
export async function requireSession(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  if (request.session === undefined) {
    await reply
      .code(401)
      .header('www-authenticate', 'Bearer')
      .send(errorBody(request, 401, 'Sign in first', 'Unauthenticated'));
  }
}

/** A route of admins answers 401 without a session and 403 Forbidden to every other level. */
export async function requireAdmin(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  await requireSession(request, reply);
  if (reply.sent) {
    return;
  }
  if (request.session?.user.level !== 'admin') {
    await reply.code(403).send(errorBody(request, 403, 'Only an admin may do this', 'Forbidden'));
  }
}

/** The session that `requireSession` or `requireAdmin` guaranteed. */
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
  UserNotFound: 404,
  LastAdmin: 400,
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

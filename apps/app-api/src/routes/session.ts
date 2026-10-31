// The session routes (ADR-0016; docs/end-user-authentication-plan.md, section 2.5): the login with a
// username and a password, which reads only; the session of the caller; the logout; the change of
// one's own password; and signing out everywhere, which raises the credential version.

import type { FastifyReply, FastifyRequest } from 'fastify';
import { Type, type Static } from 'typebox';

import { SESSION_HEADER, type Authentication, type Session } from '../access/authentication.ts';
import {
  DUMMY_HASH,
  checkPassword,
  hashPassword,
  verifyPassword,
  type PasswordProblem,
} from '../access/password.ts';
import type { LoginLimiter } from '../access/rate-limit.ts';
import { issueToken, type SessionKeys } from '../access/session-token.ts';
import { AccessError, type AccessStore, type User } from '../access/store.ts';
import type { AppInstance } from '../app-instance.ts';
import { ErrorResponse, errorBody } from '../errors.ts';

export const LoginRequest = Type.Object({
  username: Type.String({ minLength: 1, maxLength: 256 }),
  password: Type.String({ minLength: 1, maxLength: 1024 }),
  bearer: Type.Optional(
    Type.Boolean({
      description:
        'For a shell on another origin: answer the token in the body and set no cookie. The ' +
        'shell sends it as Authorization: Bearer and takes a reissued one from x-webarchi-session.',
    }),
  ),
});
export type LoginRequest = Static<typeof LoginRequest>;

export const SessionUser = Type.Object({
  id: Type.String(),
  iri: Type.String({ description: 'The actor of the provenance and of x-on-behalf-of.' }),
  username: Type.Optional(Type.String()),
  displayName: Type.String(),
  level: Type.Union([Type.Literal('admin'), Type.Literal('model-admin'), Type.Literal('user')]),
  mustChangePassword: Type.Boolean({
    description:
      'Every route but the session routes answers 403 PasswordChangeRequired until then.',
  }),
});

export const SessionResponse = Type.Object({
  user: SessionUser,
  expiresAt: Type.String({
    format: 'date-time',
    description: 'When the token expires without use.',
  }),
  token: Type.Optional(Type.String({ description: 'The token, for a bearer client only.' })),
});
export type SessionResponse = Static<typeof SessionResponse>;

export const PasswordChangeRequest = Type.Object({
  currentPassword: Type.String({ minLength: 1, maxLength: 1024 }),
  newPassword: Type.String({ minLength: 1, maxLength: 1024 }),
});

export const SessionErrorResponse = ErrorResponse;

export interface SessionRouteDependencies {
  readonly store: Pick<
    AccessStore,
    'userByUsername' | 'credentialOf' | 'hasUsers' | 'setPassword' | 'endSessions'
  >;
  readonly authentication: Authentication;
  readonly keys: SessionKeys;
  readonly limiter: LoginLimiter;
  /** Seconds since the epoch. */
  readonly now?: () => number;
}

const PASSWORD_PROBLEMS: Readonly<Record<PasswordProblem, string>> = {
  TooShort: 'The password must have at least 12 characters',
  TooLong: 'The password may have at most 128 characters',
  EqualsUsername: 'The password may not be the username',
};

function toSessionUser(user: User, mustChangePassword: boolean): Static<typeof SessionUser> {
  return {
    id: user.id,
    iri: user.iri,
    ...(user.username === undefined ? {} : { username: user.username }),
    displayName: user.displayName,
    level: user.level,
    mustChangePassword,
  };
}

const ACCESS_ERROR_STATUS: Readonly<Record<AccessError['code'], 400 | 404 | 409 | 500 | 503>> = {
  UsernameTaken: 409,
  UserNotFound: 404,
  StoredUserInvalid: 500,
  ValidationFailed: 400,
  ConflictingChange: 409,
  WritesDisabled: 503,
  StorageUnavailable: 503,
};

export function registerSessionRoutes(app: AppInstance, deps: SessionRouteDependencies): void {
  const now = deps.now ?? (() => Math.floor(Date.now() / 1000));

  /** A route of a signed-in user answers 401 to an anonymous request before its handler runs. */
  async function requireSession(request: FastifyRequest, reply: FastifyReply): Promise<void> {
    if (request.session === undefined) {
      await reply
        .code(401)
        .header('www-authenticate', 'Bearer')
        .send(errorBody(request, 401, 'Sign in first', 'Unauthenticated'));
    }
  }

  /** The session that `requireSession` guaranteed. */
  function sessionOf(request: FastifyRequest): Session {
    if (request.session === undefined) {
      throw new Error('the route runs without a session');
    }
    return request.session;
  }

  function accessFailure(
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

  app.post(
    '/api/session',
    {
      schema: {
        summary: 'Sign in with a username and a password',
        description:
          'Verifies the password and answers the session: a Secure, HttpOnly, SameSite=Strict ' +
          'cookie for the web, or the token in the body for a bearer client. Writes nothing. ' +
          'Every refusal answers 401 InvalidCredentials and takes as long; five failures in ' +
          'fifteen minutes refuse the username for a minute (429).',
        tags: ['session'],
        body: LoginRequest,
        response: {
          200: SessionResponse,
          401: SessionErrorResponse,
          429: SessionErrorResponse,
          503: SessionErrorResponse,
        },
      },
    },
    async (request, reply) => {
      const { username, password, bearer = false } = request.body;
      const address = request.ip;
      const at = now();
      const retryAfter = deps.limiter.retryAfter(username, address, at);
      if (retryAfter > 0) {
        return reply
          .code(429)
          .header('retry-after', String(retryAfter))
          .send(
            errorBody(request, 429, 'Too many failed attempts; try again later', 'TooManyAttempts'),
          );
      }
      let user: User | undefined;
      let hash = DUMMY_HASH;
      let mustChangePassword = false;
      try {
        user = await deps.store.userByUsername(username);
        if (user !== undefined && user.enabled && user.deletedAt === undefined) {
          const credential = await deps.store.credentialOf(user);
          if (credential !== undefined) {
            hash = credential.passwordHash;
            mustChangePassword = credential.mustChangePassword;
          } else {
            user = undefined;
          }
        } else {
          user = undefined;
        }
      } catch (error: unknown) {
        return await accessFailure(request, reply, error);
      }
      // The same work for an unknown or disabled user as for a wrong password (the dummy hash).
      const verified = await verifyPassword(password, hash);
      if (user === undefined || !verified) {
        if (user === undefined && !(await deps.store.hasUsers())) {
          return reply
            .code(503)
            .send(
              errorBody(request, 503, 'No user is stored; the first admin is missing', 'NoUsers'),
            );
        }
        deps.limiter.failed(username, address, at);
        return reply
          .code(401)
          .send(
            errorBody(request, 401, 'The username or the password is wrong', 'InvalidCredentials'),
          );
      }
      deps.limiter.succeeded(username);
      const { token, claims } = issueToken(
        deps.keys,
        { userId: user.id, credentialVersion: user.credentialVersion },
        at,
      );
      if (!bearer) {
        deps.authentication.grant(reply, claims, token);
      }
      request.log.info({ userId: user.id, carrier: bearer ? 'bearer' : 'cookie' }, 'signed in');
      return reply.code(200).send({
        user: toSessionUser(user, mustChangePassword),
        expiresAt: new Date(claims.expiresAt * 1000).toISOString(),
        ...(bearer ? { token } : {}),
      });
    },
  );

  app.get(
    '/api/session',
    {
      schema: {
        summary: 'The session of the caller',
        description: 'Answers the signed-in user; reissues a token that has been in use for a day.',
        tags: ['session'],
        response: { 200: SessionResponse, 401: SessionErrorResponse },
      },
      preHandler: requireSession,
    },
    async (request, reply) => {
      const session = sessionOf(request);
      deps.authentication.reissue(request, reply);
      return reply.code(200).send({
        user: toSessionUser(session.user, session.mustChangePassword),
        expiresAt: new Date(session.claims.expiresAt * 1000).toISOString(),
      });
    },
  );

  app.delete(
    '/api/session',
    {
      schema: {
        summary: 'Sign out',
        description: 'Clears the cookie; a bearer client drops its token.',
        tags: ['session'],
        response: { 204: Type.Null(), 401: SessionErrorResponse },
      },
      preHandler: requireSession,
    },
    async (request, reply) => {
      sessionOf(request);
      deps.authentication.revoke(reply);
      return reply.code(204).send(null);
    },
  );

  app.post(
    '/api/session/password',
    {
      schema: {
        summary: "Change one's own password",
        description:
          'Needs the current password. Raises the credential version, so every other session of ' +
          'the user ends; this one gets a new token.',
        tags: ['session'],
        body: PasswordChangeRequest,
        response: {
          200: SessionResponse,
          400: SessionErrorResponse,
          401: SessionErrorResponse,
          503: SessionErrorResponse,
        },
      },
      preHandler: requireSession,
    },
    async (request, reply) => {
      const session = sessionOf(request);
      const { currentPassword, newPassword } = request.body;
      const problem = checkPassword(newPassword, session.user.username);
      if (problem !== undefined) {
        return reply
          .code(400)
          .send(errorBody(request, 400, PASSWORD_PROBLEMS[problem], 'WeakPassword'));
      }
      try {
        const credential = await deps.store.credentialOf(session.user);
        if (
          credential === undefined ||
          !(await verifyPassword(currentPassword, credential.passwordHash))
        ) {
          return await reply
            .code(401)
            .send(errorBody(request, 401, 'The current password is wrong', 'InvalidCredentials'));
        }
        const user = await deps.store.setPassword(
          session.user.id,
          await hashPassword(newPassword),
          false,
          session.user.iri,
        );
        deps.authentication.forget(user.id);
        const at = now();
        const { token, claims } = issueToken(
          deps.keys,
          { userId: user.id, credentialVersion: user.credentialVersion },
          at,
        );
        if (session.carrier === 'cookie') {
          deps.authentication.grant(reply, claims, token);
        }
        request.log.info({ userId: user.id }, 'password changed');
        return await reply.code(200).send({
          user: toSessionUser(user, false),
          expiresAt: new Date(claims.expiresAt * 1000).toISOString(),
          ...(session.carrier === 'bearer' ? { token } : {}),
        });
      } catch (error: unknown) {
        return await accessFailure(request, reply, error);
      }
    },
  );

  app.post(
    '/api/session/end-all',
    {
      schema: {
        summary: 'Sign out everywhere',
        description:
          "Raises the user's credential version: every token of the user ends, this one included.",
        tags: ['session'],
        response: { 204: Type.Null(), 401: SessionErrorResponse, 503: SessionErrorResponse },
      },
      preHandler: requireSession,
    },
    async (request, reply) => {
      const session = sessionOf(request);
      try {
        await deps.store.endSessions(session.user.id, session.user.iri);
      } catch (error: unknown) {
        return await accessFailure(request, reply, error);
      }
      deps.authentication.forget(session.user.id);
      deps.authentication.revoke(reply);
      request.log.info({ userId: session.user.id }, 'signed out everywhere');
      return reply.code(204).send(null);
    },
  );
}

export { SESSION_HEADER };

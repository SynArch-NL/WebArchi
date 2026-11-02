// The session routes (ADR-0016; docs/end-user-authentication-plan.md, sections 2.5 and 9): the
// sign-in with an e-mail address and a password, which reads only unless the address still needs
// its verification; the one-time code by mail and the sign-in with it (ADR-0017), which verifies
// the address; the session of the caller; the logout; the change of one's own password, or a first
// one; and signing out everywhere, which raises the credential version.

import type { FastifyReply, FastifyRequest } from 'fastify';
import { Type, type Static } from 'typebox';

import { SESSION_HEADER, type Authentication } from '../access/authentication.ts';
import {
  DUMMY_HASH,
  PASSWORD_PROBLEM_MESSAGES,
  checkPassword,
  hashPassword,
  verifyPassword,
} from '../access/password.ts';
import { setActor } from '../access/actor-context.ts';
import { codeMail, type CodeStore } from '../access/codes.ts';
import type { LoginLimiter, RequestLimiter } from '../access/rate-limit.ts';
import { AccessErrorResponse, accessFailure, sessionOf } from '../access/route-guards.ts';
import { issueToken, type SessionKeys } from '../access/session-token.ts';
import type { AccessStore, Credential, User } from '../access/store.ts';
import type { AppInstance } from '../app-instance.ts';
import type { Mailer } from '../mail/mailer.ts';
import { errorBody } from '../errors.ts';

/** An e-mail address as the routes take it (ADR-0017): one `@` with something on either side. */
export const EmailAddress = Type.String({
  minLength: 3,
  maxLength: 320,
  pattern: '^[^@\\s]+@[^@\\s]+$',
  description: 'The address, in any case; stored and compared in lower case.',
});

const Bearer = Type.Optional(
  Type.Boolean({
    description:
      'For a shell on another origin: answer the token in the body and set no cookie. The ' +
      'shell sends it as Authorization: Bearer and takes a reissued one from x-webarchi-session.',
  }),
);

export const LoginRequest = Type.Object({
  email: EmailAddress,
  password: Type.String({ minLength: 1, maxLength: 1024 }),
  bearer: Bearer,
});
export type LoginRequest = Static<typeof LoginRequest>;

export const CodeRequest = Type.Object({ email: EmailAddress });

export const CodeVerifyRequest = Type.Object({
  email: EmailAddress,
  code: Type.String({ pattern: '^\\s*\\d{6}\\s*$', description: 'The six digits of the mail.' }),
  bearer: Bearer,
});

export const CodeAccepted = Type.Object({
  message: Type.String({
    description: 'The same for every address: whether a code was sent is not told.',
  }),
});

export const SessionUser = Type.Object({
  id: Type.String(),
  iri: Type.String({ description: 'The actor of the provenance and of x-on-behalf-of.' }),
  email: Type.Optional(Type.String({ description: 'The address the user signs in with.' })),
  emailVerified: Type.Boolean({
    description: 'Whether a code sent to the address has been entered (ADR-0017).',
  }),
  hasPassword: Type.Boolean({
    description: 'Whether the user has a password; one without signs in by code.',
  }),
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
  currentPassword: Type.Optional(
    Type.String({
      minLength: 1,
      maxLength: 1024,
      description: 'Required when the user has a password; a user without one sets a first.',
    }),
  ),
  newPassword: Type.String({ minLength: 1, maxLength: 1024 }),
});

export const SessionErrorResponse = AccessErrorResponse;

export interface SessionRouteDependencies {
  readonly store: Pick<
    AccessStore,
    | 'userByEmail'
    | 'credentialOf'
    | 'hasUsers'
    | 'setPassword'
    | 'endSessions'
    | 'markEmailVerified'
  >;
  readonly authentication: Authentication;
  readonly keys: SessionKeys;
  readonly limiter: LoginLimiter;
  /** The mail of the one-time codes (ADR-0017); NO_MAILER when the installation sends none. */
  readonly mailer: Mailer;
  /** The one-time codes (ADR-0017), in the app-api's memory. */
  readonly codes: CodeStore;
  /** The limits on code requests: per address, and per client address. */
  readonly codeRequests: {
    readonly perAddress: RequestLimiter;
    readonly perClient: RequestLimiter;
  };
  /** Seconds since the epoch. */
  readonly now?: () => number;
}

function toSessionUser(
  user: User,
  mustChangePassword: boolean,
  hasPassword: boolean,
): Static<typeof SessionUser> {
  return {
    id: user.id,
    iri: user.iri,
    ...(user.email === undefined ? {} : { email: user.email }),
    emailVerified: user.emailVerifiedAt !== undefined,
    hasPassword,
    displayName: user.displayName,
    level: user.level,
    mustChangePassword,
  };
}

/** Whether a stored user may sign in at all: enabled, not deleted, and with an address. */
function canSignIn(user: User | undefined): user is User & { readonly email: string } {
  return (
    user !== undefined && user.enabled && user.deletedAt === undefined && user.email !== undefined
  );
}

export function registerSessionRoutes(app: AppInstance, deps: SessionRouteDependencies): void {
  const now = deps.now ?? (() => Math.floor(Date.now() / 1000));

  /** The session of a signed-in user: the cookie for the web, or the token for a bearer client. */
  function signedIn(
    reply: FastifyReply,
    user: User,
    credential: Credential | undefined,
    bearer: boolean,
    at: number,
  ) {
    const { token, claims } = issueToken(
      deps.keys,
      { userId: user.id, credentialVersion: user.credentialVersion },
      at,
    );
    if (!bearer) {
      deps.authentication.grant(reply, claims, token);
    }
    return {
      user: toSessionUser(user, credential?.mustChangePassword ?? false, credential !== undefined),
      expiresAt: new Date(claims.expiresAt * 1000).toISOString(),
      ...(bearer ? { token } : {}),
    };
  }

  /** Mails a new code to the user's address (ADR-0017); the earlier code is void. */
  async function sendCode(user: User & { readonly email: string }): Promise<void> {
    const code = deps.codes.issue(user.id, now());
    await deps.mailer.send({ to: user.email, ...codeMail(code, deps.mailer.publicWebUrl) });
  }

  function tooMany(request: FastifyRequest, reply: FastifyReply, retryAfter: number) {
    return reply
      .code(429)
      .header('retry-after', String(retryAfter))
      .send(errorBody(request, 429, 'Too many attempts; try again later', 'TooManyAttempts'));
  }

  app.post(
    '/api/session',
    {
      schema: {
        'x-access': { public: true },
        summary: 'Sign in with an e-mail address and a password',
        description:
          'Verifies the password and answers the session: a Secure, HttpOnly, SameSite=Strict ' +
          'cookie for the web, or the token in the body for a bearer client. Every refusal ' +
          'answers 401 InvalidCredentials and takes as long; five failures in fifteen minutes ' +
          'refuse the address for a minute (429). With the right password and an address that ' +
          'is not verified yet, a code is mailed to it and the answer is 403 EmailNotVerified: ' +
          'the code then signs in (POST /api/session/code/verify) and verifies the address ' +
          '(ADR-0017); without mail, 503 MailUnavailable.',
        tags: ['session'],
        body: LoginRequest,
        response: {
          200: SessionResponse,
          401: SessionErrorResponse,
          403: SessionErrorResponse,
          429: SessionErrorResponse,
          503: SessionErrorResponse,
        },
      },
    },
    async (request, reply) => {
      const { password, bearer = false } = request.body;
      const email = request.body.email.trim().toLowerCase();
      const address = request.ip;
      const at = now();
      // The attempt counts from here until it ends, so that parallel attempts never exceed the
      // limit together; a 429 before it begins counts nothing.
      const retryAfter = deps.limiter.begin(email, address, at);
      if (retryAfter > 0) {
        return tooMany(request, reply, retryAfter);
      }
      let user: User | undefined;
      let credential: Credential | undefined;
      try {
        const found = await deps.store.userByEmail(email);
        if (canSignIn(found)) {
          credential = await deps.store.credentialOf(found);
          user = credential === undefined ? undefined : found;
        }
      } catch (error: unknown) {
        deps.limiter.release(email, address);
        return await accessFailure(request, reply, error);
      }
      // The same work for an unknown or disabled user as for a wrong password (the dummy hash).
      const verified = await verifyPassword(password, credential?.passwordHash ?? DUMMY_HASH);
      if (user === undefined || !verified) {
        if (user === undefined && !(await deps.store.hasUsers())) {
          deps.limiter.release(email, address);
          return reply
            .code(503)
            .send(
              errorBody(request, 503, 'No user is stored; the first admin is missing', 'NoUsers'),
            );
        }
        deps.limiter.failed(email, address, at);
        return reply
          .code(401)
          .send(
            errorBody(
              request,
              401,
              'The e-mail address or the password is wrong',
              'InvalidCredentials',
            ),
          );
      }
      deps.limiter.succeeded(email, address);
      if (user.emailVerifiedAt === undefined) {
        // The right password, an address not shown to reach the user yet (ADR-0017, 9.4).
        if (!deps.mailer.available) {
          return reply
            .code(503)
            .send(
              errorBody(
                request,
                503,
                'The address must be verified first, and this installation sends no mail',
                'MailUnavailable',
              ),
            );
        }
        try {
          await sendCode(user as User & { readonly email: string });
        } catch (error: unknown) {
          request.log.error({ err: error, userId: user.id }, 'the code could not be mailed');
          return reply
            .code(503)
            .send(errorBody(request, 503, 'The code could not be mailed', 'MailUnavailable'));
        }
        request.log.info({ userId: user.id }, 'a code was mailed to verify the address');
        return reply
          .code(403)
          .send(
            errorBody(
              request,
              403,
              'The address is not verified yet; a code was mailed to it',
              'EmailNotVerified',
            ),
          );
      }
      request.log.info({ userId: user.id, carrier: bearer ? 'bearer' : 'cookie' }, 'signed in');
      return reply.code(200).send(signedIn(reply, user, credential, bearer, at));
    },
  );

  app.post(
    '/api/session/code',
    {
      schema: {
        'x-access': { public: true },
        summary: 'Mail a one-time code to an address',
        description:
          'Answers 202 for every address of a valid form, the same way and as soon, and mails a ' +
          'code only to the address of an enabled user, after answering (ADR-0017): whether an ' +
          'account has the address is not told. The code is six digits, valid for ten minutes ' +
          'and one sign-in; a new code voids the earlier one. Three requests per address and ' +
          'twenty per client address in fifteen minutes (429); without mail, 503 MailUnavailable.',
        tags: ['session'],
        body: CodeRequest,
        response: {
          202: CodeAccepted,
          429: SessionErrorResponse,
          503: SessionErrorResponse,
        },
      },
    },
    async (request, reply) => {
      const email = request.body.email.trim().toLowerCase();
      const at = now();
      if (!deps.mailer.available) {
        return reply
          .code(503)
          .send(errorBody(request, 503, 'This installation sends no mail', 'MailUnavailable'));
      }
      const retryAfter = Math.max(
        deps.codeRequests.perClient.take(request.ip, at),
        deps.codeRequests.perAddress.take(email, at),
      );
      if (retryAfter > 0) {
        return tooMany(request, reply, retryAfter);
      }
      await reply.code(202).send({
        message:
          'If an account has this address, a code is on its way; it is valid for ten minutes.',
      });
      // After the answer, so that neither its content nor its time tells whether the user exists.
      try {
        const user = await deps.store.userByEmail(email);
        if (canSignIn(user)) {
          await sendCode(user);
          request.log.info({ userId: user.id }, 'a sign-in code was mailed');
        }
      } catch (error: unknown) {
        request.log.error({ err: error }, 'a sign-in code could not be mailed');
      }
      return reply;
    },
  );

  app.post(
    '/api/session/code/verify',
    {
      schema: {
        'x-access': { public: true },
        summary: 'Sign in with a one-time code',
        description:
          'Checks the code mailed to the address and answers the session as the password ' +
          'sign-in does; the address counts as verified from then on (ADR-0017). A wrong or ' +
          'expired code answers 401 InvalidCode; five wrong entries void the code, and wrong ' +
          'codes count in the limit of failed sign-ins of the address (429).',
        tags: ['session'],
        body: CodeVerifyRequest,
        response: {
          200: SessionResponse,
          401: SessionErrorResponse,
          429: SessionErrorResponse,
          503: SessionErrorResponse,
        },
      },
    },
    async (request, reply) => {
      const email = request.body.email.trim().toLowerCase();
      const bearer = request.body.bearer ?? false;
      const address = request.ip;
      const at = now();
      const retryAfter = deps.limiter.begin(email, address, at);
      if (retryAfter > 0) {
        return tooMany(request, reply, retryAfter);
      }
      let user: User | undefined;
      try {
        user = await deps.store.userByEmail(email);
      } catch (error: unknown) {
        deps.limiter.release(email, address);
        return await accessFailure(request, reply, error);
      }
      const check = canSignIn(user) ? deps.codes.check(user.id, request.body.code, at) : 'none';
      if (user === undefined || check !== 'accepted') {
        deps.limiter.failed(email, address, at);
        return reply
          .code(401)
          .send(errorBody(request, 401, 'The code is wrong or no longer valid', 'InvalidCode'));
      }
      deps.limiter.succeeded(email, address);
      try {
        if (user.emailVerifiedAt === undefined) {
          // The user verifies their own address: the actor of the change is the user.
          setActor(user.iri);
          user = await deps.store.markEmailVerified(user.id, user.iri);
          deps.authentication.forget(user.id);
        }
        const credential = await deps.store.credentialOf(user);
        request.log.info(
          { userId: user.id, carrier: bearer ? 'bearer' : 'cookie' },
          'signed in by code',
        );
        return await reply.code(200).send(signedIn(reply, user, credential, bearer, at));
      } catch (error: unknown) {
        return await accessFailure(request, reply, error);
      }
    },
  );

  app.get(
    '/api/session',
    {
      schema: {
        'x-access': { signedIn: true },
        summary: 'The session of the caller',
        description: 'Answers the signed-in user; reissues a token that has been in use for a day.',
        tags: ['session'],
        response: { 200: SessionResponse, 401: SessionErrorResponse },
      },
    },
    async (request, reply) => {
      const session = sessionOf(request);
      deps.authentication.reissue(request, reply);
      return reply.code(200).send({
        user: toSessionUser(session.user, session.mustChangePassword, session.hasPassword),
        expiresAt: new Date(session.claims.expiresAt * 1000).toISOString(),
      });
    },
  );

  app.delete(
    '/api/session',
    {
      schema: {
        'x-access': { signedIn: true },
        summary: 'Sign out',
        description: 'Clears the cookie; a bearer client drops its token.',
        tags: ['session'],
        response: { 204: Type.Null(), 401: SessionErrorResponse },
      },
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
        'x-access': { signedIn: true },
        summary: "Change one's own password, or set a first one",
        description:
          'Needs the current password when the user has one; a user who signs in by code only ' +
          'sets a first one without (ADR-0017). Raises the credential version, so every other ' +
          'session of the user ends; this one gets a new token.',
        tags: ['session'],
        body: PasswordChangeRequest,
        response: {
          200: SessionResponse,
          400: SessionErrorResponse,
          401: SessionErrorResponse,
          503: SessionErrorResponse,
        },
      },
    },
    async (request, reply) => {
      const session = sessionOf(request);
      const { currentPassword, newPassword } = request.body;
      const problem = checkPassword(newPassword, session.user.email, session.user.username);
      if (problem !== undefined) {
        return reply
          .code(400)
          .send(errorBody(request, 400, PASSWORD_PROBLEM_MESSAGES[problem], 'WeakPassword'));
      }
      try {
        const credential = await deps.store.credentialOf(session.user);
        if (
          credential !== undefined &&
          (currentPassword === undefined ||
            !(await verifyPassword(currentPassword, credential.passwordHash)))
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
          user: toSessionUser(user, false, true),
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
        'x-access': { signedIn: true },
        summary: 'Sign out everywhere',
        description:
          "Raises the user's credential version: every token of the user ends, this one included.",
        tags: ['session'],
        response: { 204: Type.Null(), 401: SessionErrorResponse, 503: SessionErrorResponse },
      },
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

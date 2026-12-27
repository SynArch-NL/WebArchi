// The session routes (ADR-0016; docs/end-user-authentication-plan.md, sections 2.5 and 9): the
// sign-in with an e-mail address and a password, which reads only unless the address still needs
// its verification; the one-time code by mail and the sign-in with it (ADR-0017), which verifies
// the address; the session of the caller; the logout; the change of one's own password, or a first
// one, which a session begun with a code sets without a current one, and no other session does; and
// signing out everywhere, which raises the credential version. A wrong current password at
// the change counts as a failed sign-in (#297), per pair of address and client under a ceiling per
// client and per address (#296), in the check that the routes of the users share
// (access/current-password.ts); the verification mail of a password sign-in has limits per address of
// its own (#297).

import type { FastifyReply, FastifyRequest } from 'fastify';
import { Type, type Static } from 'typebox';

import { endedMeanwhile } from '../access/access-error.ts';
import { SESSION_HEADER, type Authentication } from '../access/authentication.ts';
import {
  breakGlassHolds as breakGlassHeld,
  localLoginOf as localLoginOfUser,
  localLoginTakes as takesLocally,
  type SignInMethodsConfig,
} from '../access/local-login.ts';
import {
  DUMMY_HASH,
  PASSWORD_PROBLEM_MESSAGES,
  checkPassword,
  hashPassword,
  verifyPassword,
} from '../access/password.ts';
import { setActor } from '../access/actor-context.ts';
import { IPV6_CLIENT_TEXT, clientOf } from '../access/client-address.ts';
import type { CurrentPassword } from '../access/current-password.ts';
import { CODE_TRIES, CODE_TRIES_PER_CLIENT, codeMail, type CodeStore } from '../access/codes.ts';
import {
  CODE_REQUEST_LIMITS,
  FAILURE_LIMITS,
  SESSIONS_END_LIMIT,
  VERIFICATION_MAIL_LIMITS,
  createFailureCount,
  createVerificationMailLimiter,
  duringAttempt,
  limitText,
  type CodeRequestLimiter,
  type SignInAttempt,
  type SignInLimiter,
} from '../access/rate-limit.ts';
import {
  AccessErrorResponse,
  EmailAddress,
  accessFailure,
  sessionEnded,
  sessionOf,
  tooManyAttempts,
} from '../access/route-guards.ts';
import { issueToken, type SessionKeys } from '../access/session-token.ts';
import type { AccessStore, Credential, User } from '../access/store.ts';
import type { AppInstance } from '../app-instance.ts';
import type { Mailer } from '../mail/mailer.ts';
import { errorBody, sendFailure } from '../errors.ts';

const Bearer = Type.Optional(
  Type.Boolean({
    description:
      'For a shell on another origin: answer the token in the body and set no cookie. The ' +
      'shell sends it as Authorization: Bearer and takes a reissued one from x-webarchi-session.',
  }),
);

/** What the limits on failed attempts do, in the description of every route that they guard. */
const FAILURES_LIMITED =
  'Failed attempts are limited (429, with the seconds to wait in Retry-After): ' +
  `${limitText(FAILURE_LIMITS.pairPerMinute)} and ${limitText(FAILURE_LIMITS.pair)} of one client ` +
  'address at one e-mail address, so that the attempts of one client refuse no other; ' +
  `${limitText(FAILURE_LIMITS.client)} of one client address at every e-mail address; and ` +
  `${limitText(FAILURE_LIMITS.address)} of every client together at one e-mail address. ` +
  IPV6_CLIENT_TEXT;

export const LoginRequest = Type.Object({
  email: EmailAddress,
  password: Type.String({ minLength: 1, maxLength: 1024 }),
  bearer: Bearer,
});
export type LoginRequest = Static<typeof LoginRequest>;

export const CodeRequest = Type.Object({ email: EmailAddress });

export const CodeVerifyRequest = Type.Object({
  email: EmailAddress,
  code: Type.String({
    pattern: '^\\s*\\d{6,8}\\s*$',
    description:
      'The eight digits of the mail. Six or seven are never right: they are taken, so that a code ' +
      'mailed before the codes had eight digits answers 401 InvalidCode, as any code that is no ' +
      'longer valid.',
  }),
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
  currentPasswordRequired: Type.Boolean({
    description:
      'Whether a change of the password needs the current one: always, unless this session began ' +
      'with a one-time code (ADR-0017). True for a user without a password (hasPassword) means ' +
      'that this session sets no first one.',
  }),
  displayName: Type.String(),
  level: Type.Union([Type.Literal('admin'), Type.Literal('model-admin'), Type.Literal('user')]),
  mustChangePassword: Type.Boolean({
    description:
      'Every route that needs a session answers 403 PasswordChangeRequired until then, but ' +
      'the read and the end of the session and the change of the password; a route that ' +
      'needs no session answers as it does without one.',
  }),
  signedInWith: Type.Union(
    [Type.Literal('password'), Type.Literal('code'), Type.Literal('provider')],
    {
      description:
        'How this session began: with the password, with a one-time code, or through the ' +
        'OpenID Connect provider (iteration 20b); kept through every reissue.',
    },
  ),
  localLogin: Type.Boolean({
    description:
      'Whether the password and the code take this user here: the local login is on, or the ' +
      "user holds the first admin's break-glass (iteration 20b); the web offers a password only then.",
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
      description:
        'Required, unless the session began with a one-time code (currentPasswordRequired).',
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
  /** The limits on failed sign-ins, per pair of address and client, per client, and per address. */
  readonly limiter: SignInLimiter;
  /** The check of the current password, shared with the routes of the users. */
  readonly currentPassword: CurrentPassword;
  /** The mail of the one-time codes (ADR-0017); NO_MAILER when the installation sends none. */
  readonly mailer: Mailer;
  /** The one-time codes (ADR-0017), in the app-api's memory. */
  readonly codes: CodeStore;
  /** The limits on code requests, in the same three ways. */
  readonly codeRequests: CodeRequestLimiter;
  /** Seconds since the epoch. */
  readonly now?: () => number;
  /**
   * The ways to sign in that the installation offers (iteration 20b): whether the local login
   * (the password and the code) is on, and the provider of single sign-on, by its name.
   */
  readonly methods: SignInMethodsConfig;
}

export type { SignInMethodsConfig } from '../access/local-login.ts';

export const SignInMethods = Type.Object(
  {
    password: Type.Boolean({ description: 'Whether the password login is offered.' }),
    code: Type.Boolean({
      description: 'Whether a one-time code by mail is offered: the local login with mail.',
    }),
    provider: Type.Union([Type.Object({ name: Type.String() }), Type.Null()], {
      description: 'The provider of single sign-on, by its name; null without one.',
    }),
    breakGlass: Type.Boolean({
      description:
        'Whether the password login is off for everyone but the first admin, who still signs ' +
        'in with it: the sign-in screen then keeps a way to the password form.',
    }),
  },
  {
    description:
      'The ways to sign in that this installation offers, for the sign-in screen (iteration ' +
      '20b). The first admin signs in locally either way, the break-glass.',
  },
);

export function toSessionUser(
  user: User,
  mustChangePassword: boolean,
  hasPassword: boolean,
  byCode: boolean,
  byProvider: boolean,
  localLogin: boolean,
): Static<typeof SessionUser> {
  return {
    id: user.id,
    iri: user.iri,
    ...(user.email === undefined ? {} : { email: user.email }),
    emailVerified: user.emailVerifiedAt !== undefined,
    hasPassword,
    currentPasswordRequired: !byCode,
    displayName: user.displayName,
    level: user.level,
    mustChangePassword,
    signedInWith: byProvider ? 'provider' : byCode ? 'code' : 'password',
    localLogin,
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
  // The local login's reach (decision 10.2; access/local-login.ts): decided on the address alone
  // before any lookup, so that a refusal tells nothing of who exists; the break-glass held by an
  // enabled admin alone; and per user, which the session answers (iteration 20b).
  const localLoginTakes = (email: string): boolean => takesLocally(deps.methods, email);
  const breakGlassHolds = (found: User | undefined): boolean => breakGlassHeld(deps.methods, found);
  const localLoginOf = (user: User): boolean => localLoginOfUser(deps.methods, user);
  // The codes that password sign-ins mail to verify an address, counted per address and apart from
  // the code requests (#297; ADR-0017).
  const verificationMails = createVerificationMailLimiter();
  // The changes of a password under way that need no current one, in sessions begun with a code, per
  // user, as those that need it are counted by its check (access/current-password.ts). None of these
  // is a failure, so what is under way is all that it counts.
  const changesUnderWay = createFailureCount(SESSIONS_END_LIMIT);
  const localLoginOff = (request: FastifyRequest, reply: FastifyReply) =>
    reply
      .code(403)
      .send(
        errorBody(
          request,
          403,
          'The password and code logins are off: sign in through the provider',
          'LocalLoginOff',
        ),
      );

  /** The session of a signed-in user: the cookie for the web, or the token for a bearer client. */
  function signedIn(
    reply: FastifyReply,
    user: User,
    credential: Credential | undefined,
    bearer: boolean,
    at: number,
    byCode = false,
  ) {
    const { token, claims } = issueToken(
      deps.keys,
      { userId: user.id, credentialVersion: user.credentialVersion, byCode },
      at,
    );
    if (!bearer) {
      deps.authentication.grant(reply, claims, token);
    }
    return {
      user: toSessionUser(
        user,
        credential?.mustChangePassword ?? false,
        credential !== undefined,
        byCode,
        false,
        localLoginOf(user),
      ),
      expiresAt: new Date(claims.expiresAt * 1000).toISOString(),
      ...(bearer ? { token } : {}),
    };
  }

  /** Mails a new code to the user's address (ADR-0017); the earlier code is void. */
  async function sendCode(user: User & { readonly email: string }): Promise<void> {
    const code = deps.codes.issue(user.id, user.email, now());
    await deps.mailer.send({
      to: user.email,
      ...codeMail(code, user, deps.mailer.publicWebUrl),
    });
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
          `answers 401 InvalidCredentials and takes as long. ${FAILURES_LIMITED} ` +
          'With the right password and an address that ' +
          'is not verified yet, a code is mailed to it and the answer is 403 EmailNotVerified: ' +
          'the code then signs in (POST /api/session/code/verify) and verifies the address ' +
          '(ADR-0017). These mails have limits per address of their own, so that the requests of ' +
          'POST /api/session/code do not refuse them: beyond ' +
          `${limitText(VERIFICATION_MAIL_LIMITS.address)} or ` +
          `${limitText(VERIFICATION_MAIL_LIMITS.addressPerDay)} no code is mailed, and the answer ` +
          'is 403 EmailNotVerified all the same, for the code step: the last code mailed signs in ' +
          'while it is valid, else another one is asked for (POST /api/session/code). Without ' +
          'mail, 503 MailUnavailable. With the local login off ' +
          "(WEBARCHI_LOCAL_LOGIN=false, iteration 20b) every address but the first admin's is " +
          "refused with 403 LocalLoginOff before any lookup, and the first admin's only while " +
          'an enabled admin holds it.',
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
      if (!localLoginTakes(email)) {
        return localLoginOff(request, reply);
      }
      const attempt: SignInAttempt = {
        address: email,
        client: clientOf(request.ip),
        by: 'password',
      };
      const at = now();
      // The attempt counts from here until it ends, so that parallel attempts never exceed the
      // limits together; a 429 before it begins counts nothing.
      const retryAfter = deps.limiter.begin(attempt, at);
      if (retryAfter > 0) {
        return tooManyAttempts(request, reply, retryAfter);
      }
      let signIn:
        | { readonly user: User; readonly credential: Credential }
        | 'localLoginOff'
        | 'noUsers'
        | 'refused';
      try {
        signIn = await duringAttempt(deps.limiter, attempt, at, async (end) => {
          const found = await deps.store.userByEmail(email);
          if (!breakGlassHolds(found)) {
            return 'localLoginOff';
          }
          const user = canSignIn(found) ? found : undefined;
          const credential = user === undefined ? undefined : await deps.store.credentialOf(user);
          // The same work for an unknown or disabled user as for a wrong password (the dummy hash).
          const verified = await verifyPassword(password, credential?.passwordHash ?? DUMMY_HASH);
          if (user !== undefined && credential !== undefined && verified) {
            end.succeeded();
            return { user, credential };
          }
          if (credential === undefined && !(await deps.store.hasUsers())) {
            return 'noUsers';
          }
          end.failed();
          return 'refused';
        });
      } catch (error: unknown) {
        // The storage did not answer; anything else, such as a stored hash that scrypt refuses
        // (corrupt data alone holds one), is thrown on.
        return await accessFailure(request, reply, error);
      }
      if (signIn === 'localLoginOff') {
        return localLoginOff(request, reply);
      }
      if (signIn === 'noUsers') {
        return sendFailure(request, reply, {
          statusCode: 503,
          code: 'NoUsers',
          message: 'No user is stored; the first admin is missing',
        });
      }
      if (signIn === 'refused') {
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
      const { user, credential } = signIn;
      if (user.emailVerifiedAt === undefined) {
        // The right password, an address not shown to reach the user yet (ADR-0017, 9.4).
        if (!deps.mailer.available) {
          return sendFailure(request, reply, {
            statusCode: 503,
            code: 'MailUnavailable',
            message: 'The address must be verified first, and this installation sends no mail',
          });
        }
        // The mail has limits per address of its own, apart from the code requests' (#297), so that
        // sign-ins with the right password neither mail without bound nor void the code mailed
        // before, and a stranger's code requests do not hold the sign-in up. Beyond them no code is
        // mailed, and the answer still leads to the code step, where the last code mailed is
        // entered while it is valid (it may have expired, or a mail that failed voided it), or
        // another one asked for.
        if (verificationMails.take(email, at) > 0) {
          request.log.info({ userId: user.id }, 'no new code to verify the address: the limit');
          return reply
            .code(403)
            .send(
              errorBody(
                request,
                403,
                'The address is not verified yet, and no new code is mailed now: enter the last code mailed while it is valid, or ask for another one',
                'EmailNotVerified',
              ),
            );
        }
        try {
          await sendCode(user as User & { readonly email: string });
        } catch (error: unknown) {
          request.log.error({ err: error, userId: user.id }, 'the code could not be mailed');
          return sendFailure(request, reply, {
            statusCode: 503,
            code: 'MailUnavailable',
            message: 'The code could not be mailed',
          });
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

  app.get(
    '/api/session/methods',
    {
      schema: {
        'x-access': { public: true },
        summary: 'The ways to sign in',
        description:
          'Which of the password, the code by mail, and single sign-on this installation ' +
          'offers, for the sign-in screen; no session needed.',
        tags: ['session'],
        response: { 200: SignInMethods },
      },
    },
    async (_request, reply) =>
      reply.code(200).send({
        password: deps.methods.localLogin,
        code: deps.methods.localLogin && deps.mailer.available,
        provider: deps.methods.provider === undefined ? null : { name: deps.methods.provider.name },
        breakGlass: !deps.methods.localLogin,
      }),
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
          'account has the address is not told. The code is eight digits, valid for ten minutes ' +
          'and one sign-in; a new code voids the earlier one, whoever asked for it. Requests are ' +
          'limited (429, with the seconds to wait in Retry-After): ' +
          `${limitText(CODE_REQUEST_LIMITS.pair)} and ${limitText(CODE_REQUEST_LIMITS.pairPerDay)} ` +
          'of one client address for one e-mail address, so that the requests of one client ' +
          `refuse no other; ${limitText(CODE_REQUEST_LIMITS.client)} of one client address for ` +
          `every e-mail address; and ${limitText(CODE_REQUEST_LIMITS.addressPerDay)} of every ` +
          'client together for one e-mail address. A refused request counts nowhere. ' +
          `${IPV6_CLIENT_TEXT} Without mail, 503 MailUnavailable. ` +
          'With the local login off (WEBARCHI_LOCAL_LOGIN=false, iteration 20b) every address ' +
          "but the first admin's is refused with 403 LocalLoginOff, before any lookup; the " +
          "first admin's address gets a code only while an enabled admin holds it.",
        tags: ['session'],
        body: CodeRequest,
        response: {
          403: SessionErrorResponse,
          202: CodeAccepted,
          429: SessionErrorResponse,
          503: SessionErrorResponse,
        },
      },
    },
    async (request, reply) => {
      const email = request.body.email.trim().toLowerCase();
      if (!localLoginTakes(email)) {
        return localLoginOff(request, reply);
      }
      const at = now();
      if (!deps.mailer.available) {
        return sendFailure(request, reply, {
          statusCode: 503,
          code: 'MailUnavailable',
          message: 'This installation sends no mail',
        });
      }
      const retryAfter = deps.codeRequests.take(email, clientOf(request.ip), at);
      if (retryAfter > 0) {
        return tooManyAttempts(request, reply, retryAfter);
      }
      await reply.code(202).send({
        message:
          'If an account has this address, a code is on its way; it is valid for ten minutes.',
      });
      // After the answer, so that neither its content nor its time tells whether the user exists.
      try {
        const user = await deps.store.userByEmail(email);
        if (canSignIn(user) && breakGlassHolds(user)) {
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
          `expired code answers 401 InvalidCode; ${String(CODE_TRIES_PER_CLIENT)} wrong entries ` +
          'of one client address leave that client no other try at the code, and ' +
          `${String(CODE_TRIES)} of every client together void it. ${FAILURES_LIMITED} A wrong ` +
          'code counts as such a failure, and for the client address also in a limit of ' +
          `${limitText(FAILURE_LIMITS.clientCodesPerDay)}, at every e-mail address together.` +
          " With the local login off (iteration 20b) every address but the first admin's is " +
          "refused with 403 LocalLoginOff, and the first admin's only while an enabled admin " +
          'holds it.',
        tags: ['session'],
        body: CodeVerifyRequest,
        response: {
          403: SessionErrorResponse,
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
      if (!localLoginTakes(email)) {
        return localLoginOff(request, reply);
      }
      const attempt: SignInAttempt = { address: email, client: clientOf(request.ip), by: 'code' };
      const at = now();
      const retryAfter = deps.limiter.begin(attempt, at);
      if (retryAfter > 0) {
        return tooManyAttempts(request, reply, retryAfter);
      }
      let entered: User | 'localLoginOff' | 'refused';
      try {
        entered = await duringAttempt(deps.limiter, attempt, at, async (end) => {
          const found = await deps.store.userByEmail(email);
          if (!breakGlassHolds(found)) {
            return 'localLoginOff';
          }
          // The code counts for the address it was mailed to: the user's address now, as entered.
          if (
            canSignIn(found) &&
            deps.codes.check(found.id, found.email, request.body.code, attempt.client, at) ===
              'accepted'
          ) {
            end.succeeded();
            return found;
          }
          end.failed();
          return 'refused';
        });
      } catch (error: unknown) {
        return await accessFailure(request, reply, error);
      }
      if (entered === 'localLoginOff') {
        return localLoginOff(request, reply);
      }
      if (entered === 'refused') {
        return reply
          .code(401)
          .send(errorBody(request, 401, 'The code is wrong or no longer valid', 'InvalidCode'));
      }
      let user = entered;
      try {
        if (user.emailVerifiedAt === undefined) {
          // The user verifies their own address: the actor of the change is the user.
          setActor(user.iri);
          // The code counted for the address and the credentials that the user had: a change of
          // either that was written meanwhile leaves it no longer valid.
          user = await deps.store.markEmailVerified(user.id, user.iri, user.credentialVersion);
          deps.authentication.forget(user);
        }
        const credential = await deps.store.credentialOf(user);
        request.log.info(
          { userId: user.id, carrier: bearer ? 'bearer' : 'cookie' },
          'signed in by code',
        );
        return await reply.code(200).send(signedIn(reply, user, credential, bearer, at, true));
      } catch (error: unknown) {
        // An admin deleted the user after the code was checked, or the user has another address by
        // now: the answer is the one for an address without a user (ADR-0017; #385).
        if (endedMeanwhile(error)) {
          return await reply
            .code(401)
            .send(errorBody(request, 401, 'The code is wrong or no longer valid', 'InvalidCode'));
        }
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
        user: toSessionUser(
          session.user,
          session.mustChangePassword,
          session.hasPassword,
          session.claims.byCode,
          session.claims.byProvider,
          localLoginOf(session.user),
        ),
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
          'Needs the current password, unless the session began with a one-time code, which proves ' +
          'the address as a reset link by mail would: a user who forgot the password, or never got ' +
          'a given one, signs in by code and sets a new one, and so does a user without a password ' +
          'who sets a first one (ADR-0017). In any other session a user without a password is ' +
          'refused with 403 PasswordNotSet. Raises the credential ' +
          'version, so every other session of the user ends; this one gets a new token. A wrong ' +
          'current password answers 401 InvalidCredentials and counts as a failed sign-in at the ' +
          "user's address from this client address, within the same limits (POST /api/session): " +
          'while they refuse, the change answers 429 with Retry-After before the password is ' +
          `verified; the wrong current password that makes ${limitText(SESSIONS_END_LIMIT)} of ` +
          'the user, from whatever clients and at whichever route that asks for it (also PATCH ' +
          "/api/users/{userId} and POST /api/users/{userId}/identities on an admin's own account), " +
          'ends every session of the user, this one included (401 ' +
          "Unauthenticated), and the user's changes under way count towards that limit (429 " +
          'while they would exceed it, and for the ones of the sessions that ended so). Of the ' +
          `changes that need no current password ${String(SESSIONS_END_LIMIT.times)} of a user ` +
          'may be under way at once (429 with Retry-After beyond them). ' +
          'Refused with 403 LocalLoginOff for a user whom the password does not take: the local ' +
          "login off and the user not the first admin's break-glass (iteration 20b).",
        tags: ['session'],
        body: PasswordChangeRequest,
        response: {
          200: SessionResponse,
          400: SessionErrorResponse,
          401: SessionErrorResponse,
          403: SessionErrorResponse,
          429: SessionErrorResponse,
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
      // A password that no sign-in would take (the local login off, the user not the first admin)
      // is not set or changed: the same refusal as the sign-in's.
      if (!localLoginOf(session.user)) {
        return localLoginOff(request, reply);
      }
      const write = async () =>
        deps.store.setPassword(
          session.user.id,
          await hashPassword(newPassword),
          false,
          session.user.iri,
          // A session that ended meanwhile, as by a change of the address, writes nothing.
          session.claims.credentialVersion,
        );
      try {
        let user: User | undefined;
        // The code proved the address: only a session that began with one sets a password without the
        // current one. An account that has none is refused in any other, as at every change that
        // the current password confirms (ADR-0017).
        if (!session.claims.byCode) {
          user = await deps.currentPassword.confirm(request, reply, {
            credential: await deps.store.credentialOf(session.user),
            given: currentPassword,
            raisesVersion: true,
            change: write,
          });
          if (user === undefined) {
            return await reply;
          }
        } else {
          const wait = changesUnderWay.begin(session.user.id, now());
          if (wait > 0) {
            return await tooManyAttempts(request, reply, wait);
          }
          try {
            user = await write();
          } finally {
            changesUnderWay.release(session.user.id);
          }
        }
        deps.authentication.forget(user);
        const { token, claims } = deps.authentication.goOn(request, reply, user);
        request.log.info({ userId: user.id }, 'password changed');
        return await reply.code(200).send({
          user: toSessionUser(
            user,
            false,
            true,
            false,
            session.claims.byProvider,
            localLoginOf(user),
          ),
          expiresAt: new Date(claims.expiresAt * 1000).toISOString(),
          ...(session.carrier === 'bearer' ? { token } : {}),
        });
      } catch (error: unknown) {
        if (endedMeanwhile(error)) {
          return await sessionEnded(request, reply, deps.authentication, error);
        }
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
        deps.authentication.forget(await deps.store.endSessions(session.user.id, session.user.iri));
      } catch (error: unknown) {
        if (endedMeanwhile(error)) {
          return await sessionEnded(request, reply, deps.authentication, error);
        }
        return await accessFailure(request, reply, error);
      }
      deps.authentication.revoke(reply);
      request.log.info({ userId: session.user.id }, 'signed out everywhere');
      return reply.code(204).send(null);
    },
  );
}

export { SESSION_HEADER };

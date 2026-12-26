// The sign-in through the OpenID Connect provider (iteration 20b; docs/end-user-authentication-
// plan.md, sections 2.9 and 10.3): the start route sends the browser to the provider with the
// state, the nonce, the PKCE verifier, and the route to return to in a signed `SameSite=Lax`
// cookie under the callback's path; the callback exchanges the code, verifies the ID token, finds
// the user by the identity, and issues the same session as the local login, or returns to the
// sign-in screen with a reason. An identity that no user holds is refused and kept for an admin
// (`none`), or provisioned (`user`, `disabled`), by the configuration (decision 5.20). The attempts
// route lists what was kept, for admins. Without a provider the routes answer 404.

import { Type } from 'typebox';
import type { FastifyReply, FastifyRequest } from 'fastify';
import * as oidc from 'openid-client';

import { EMAIL_PATTERN, type OidcProvision } from '../config.ts';
import type { AppInstance } from '../app-instance.ts';
import { errorBody, sendFailure } from '../errors.ts';
import type { AttemptStore } from '../access/attempts.ts';
import type { Authentication } from '../access/authentication.ts';
import type { CookieSettings } from '../access/cookies.ts';
import { IPV6_CLIENT_TEXT, clientOf } from '../access/client-address.ts';
import { readCookie } from '../access/cookies.ts';
import { oneLineName } from '../access/display-name.ts';
import { OidcError, type OidcClaims, type OidcClient } from '../access/oidc-client.ts';
import {
  clearedOidcStateCookie,
  oidcCookieName,
  oidcStateCookie,
  readOidcState,
  returnRouteOf,
} from '../access/oidc-state.ts';
import type { RequestLimiter } from '../access/rate-limit.ts';
import { AccessErrorResponse, accessFailure } from '../access/route-guards.ts';
import { issueToken, type SessionKeys } from '../access/session-token.ts';
import { AccessError, type AccessStore, type User } from '../access/store.ts';

/** The provider's settings that the routes need, beside the client. */
export interface OidcRouteSettings {
  readonly provision: OidcProvision;
  /** The web's address: the callback is under it, and the sign-in returns to it. */
  readonly publicWebUrl: URL;
}

export interface OidcRouteDependencies {
  /** The client of the provider; none when no provider is configured. */
  readonly client: OidcClient | undefined;
  readonly settings: OidcRouteSettings | undefined;
  readonly store: Pick<AccessStore, 'userByIdentity' | 'userByEmail' | 'createUser'>;
  readonly authentication: Pick<Authentication, 'grant'>;
  readonly keys: SessionKeys;
  /** The session cookie's settings; the state cookie takes its name with a suffix. */
  readonly cookie: CookieSettings;
  readonly attempts: AttemptStore;
  /** The limit on starts per client address, as `clientOf` counts it. */
  readonly starts: RequestLimiter;
  /** The limit on callbacks, per client address too: each one asks the provider for a token. */
  readonly callbacks: RequestLimiter;
  /** The system actor: the actor of a provisioned user and its identity. */
  readonly systemActor: string;
  /** Seconds since the epoch. */
  readonly now?: () => number;
}

/** Why a sign-in through the provider returned to the sign-in screen (`?sso=`). */
export type SsoReason = 'unlinked' | 'disabled' | 'failed';

export const CALLBACK_PATH = '/api/session/oidc/callback';
/**
 * The starts and the callbacks per client address (`clientOf`) in a window. A start is stateless
 * and cheap (the cookie carries everything), and a callback costs one token request at the
 * provider, which limits its own; the limit is against one abuser, not against the many users an
 * office sends through one address (every user signs in through it, so the address is busy at the
 * start of a day), nor against a test suite that signs in a few times per run.
 */
export const STARTS_PER_CLIENT = 100;
export const STARTS_WINDOW_SECONDS = 15 * 60;

const StartQuery = Type.Object({
  return: Type.Optional(
    Type.String({
      maxLength: 2048,
      description:
        'The hash route of the web to return to, such as #/models/<id>; the library without it.',
    }),
  ),
});

const CallbackQuery = Type.Object(
  {
    code: Type.Optional(Type.String({ maxLength: 4096 })),
    state: Type.Optional(Type.String({ maxLength: 1024 })),
    error: Type.Optional(Type.String({ maxLength: 256 })),
    error_description: Type.Optional(Type.String({ maxLength: 2048 })),
  },
  { additionalProperties: true },
);

export const AttemptRecord = Type.Object(
  {
    issuer: Type.String(),
    subject: Type.String(),
    email: Type.Optional(
      Type.String({ description: 'The address the token named, as it gave it.' }),
    ),
    emailVerified: Type.Optional(Type.Boolean()),
    name: Type.Optional(Type.String()),
    at: Type.String({ format: 'date-time', description: 'When the identity last tried.' }),
  },
  {
    description:
      'A sign-in through the provider by an identity that no user holds, kept for an hour for ' +
      'an admin to link to a user or to create a user from (decision 10.6).',
  },
);

export const AttemptList = Type.Object({
  items: Type.Array(AttemptRecord, { description: 'The latest first.' }),
});

/** The states spent by a callback, so that a kept cookie is not replayed; pruned as they expire. */
interface SpentStates {
  spend(state: string, expiresAt: number, nowSeconds: number): boolean;
}

function createSpentStates(): SpentStates {
  const spent = new Map<string, number>();
  return {
    spend(state, expiresAt, nowSeconds) {
      for (const [each, until] of spent) {
        if (until <= nowSeconds) {
          spent.delete(each);
        }
      }
      if (spent.has(state)) {
        return false;
      }
      spent.set(state, expiresAt);
      return true;
    },
  };
}

/**
 * The address an identity's claims name, if any, as the configuration takes an address: the
 * `email` claim, or `preferred_username` when that is an address; verified only when it is the
 * `email` claim and the token says `email_verified`, which vouches for no other claim.
 */
export function addressOf(
  claims: OidcClaims,
): { readonly address: string; readonly verified: boolean } | undefined {
  for (const [candidate, fromEmail] of [
    [claims.email, true],
    [claims.preferredUsername, false],
  ] as const) {
    const address = candidate?.trim().toLowerCase();
    if (address !== undefined && address.length <= 320 && EMAIL_PATTERN.test(address)) {
      return { address, verified: fromEmail && claims.emailVerified === true };
    }
  }
  return undefined;
}

/** The web's address with a trailing slash: a path, as behind a prefixed proxy, is kept. */
function webBaseOf(publicWebUrl: URL): string {
  const base = new URL(publicWebUrl.href);
  base.search = '';
  base.hash = '';
  return base.href.endsWith('/') ? base.href : `${base.href}/`;
}

export function registerOidcRoutes(app: AppInstance, deps: OidcRouteDependencies): void {
  const now = deps.now ?? (() => Math.floor(Date.now() / 1000));
  const spentStates = createSpentStates();
  // Read when a request comes, not at the registration: the contract is generated from an app
  // whose handlers never run.
  const stateCookie = (): CookieSettings => ({
    name: oidcCookieName(deps.cookie.name),
    secure: deps.cookie.secure,
  });
  const webBase = (settings: OidcRouteSettings) => webBaseOf(settings.publicWebUrl);
  const redirectUri = (settings: OidcRouteSettings) =>
    new URL(CALLBACK_PATH.slice(1), webBase(settings)).href;

  const noProvider = (request: FastifyRequest, reply: FastifyReply) =>
    reply
      .code(404)
      .send(
        errorBody(request, 404, 'This installation has no single sign-on', 'ProviderNotConfigured'),
      );

  /** Back to the sign-in screen with the reason, the state cookie gone. */
  const backToSignIn = (reply: FastifyReply, settings: OidcRouteSettings, reason: SsoReason) =>
    reply
      .header('set-cookie', clearedOidcStateCookie(stateCookie()))
      .header('cache-control', 'no-store')
      .redirect(`${webBase(settings)}#/?sso=${reason}`, 303);

  /** The session of the signed-in user, as the local login issues it, and the way back. */
  const signedIn = (
    reply: FastifyReply,
    settings: OidcRouteSettings,
    user: User,
    returnTo: string,
  ) => {
    const { token, claims } = issueToken(
      deps.keys,
      {
        userId: user.id,
        credentialVersion: user.credentialVersion,
        byCode: false,
        byProvider: true,
      },
      now(),
    );
    deps.authentication.grant(reply, claims, token);
    const session = reply.getHeader('set-cookie');
    const cookies = [
      ...(Array.isArray(session) ? session : session === undefined ? [] : [String(session)]),
      clearedOidcStateCookie(stateCookie()),
    ];
    return reply
      .header('set-cookie', cookies)
      .header('cache-control', 'no-store')
      .redirect(`${webBase(settings)}${returnTo}`, 303);
  };

  app.get(
    '/api/session/oidc/start',
    {
      schema: {
        'x-access': { public: true },
        summary: 'Start a sign-in through the provider',
        description:
          'Sends the browser to the OpenID Connect provider (the authorization code flow with ' +
          'PKCE) and keeps the state, the nonce, the verifier, and the route to return to in a ' +
          'signed SameSite=Lax cookie under the callback for ten minutes. A hundred starts per ' +
          `client address in fifteen minutes (429). ${IPV6_CLIENT_TEXT} Without a provider 404; a ` +
          'provider that cannot be reached, 503.',
        tags: ['session'],
        querystring: StartQuery,
        response: {
          303: Type.Null(),
          404: AccessErrorResponse,
          429: AccessErrorResponse,
          503: AccessErrorResponse,
        },
      },
    },
    async (request, reply) => {
      if (deps.client === undefined || deps.settings === undefined) {
        return noProvider(request, reply);
      }
      const retryAfter = deps.starts.take(clientOf(request.ip), now());
      if (retryAfter > 0) {
        return reply
          .code(429)
          .header('retry-after', String(retryAfter))
          .send(
            errorBody(
              request,
              429,
              'Too many sign-ins started; try again later',
              'TooManyAttempts',
            ),
          );
      }
      const state = oidc.randomState();
      const nonce = oidc.randomNonce();
      const codeVerifier = oidc.randomPKCECodeVerifier();
      let url: URL;
      try {
        url = await deps.client.authorizationUrl({
          state,
          nonce,
          codeChallenge: await oidc.calculatePKCECodeChallenge(codeVerifier),
          redirectUri: redirectUri(deps.settings),
        });
      } catch (error: unknown) {
        request.log.error({ err: error }, 'the provider could not be reached for a sign-in');
        return sendFailure(request, reply, {
          statusCode: 503,
          code: 'ProviderUnavailable',
          message: 'The provider cannot be reached',
        });
      }
      const returnTo = returnRouteOf(request.query.return);
      const cookie = oidcStateCookie(
        stateCookie(),
        deps.keys,
        { state, nonce, codeVerifier, returnTo },
        now(),
      );
      return reply
        .header('set-cookie', cookie.header)
        .header('cache-control', 'no-store')
        .redirect(url.href, 303);
    },
  );

  app.get(
    '/api/session/oidc/callback',
    {
      schema: {
        'x-access': { public: true },
        summary: 'The return from the provider',
        description:
          'Exchanges the code for the ID token, verifies it (the issuer, the audience, the nonce, ' +
          'the signature, the expiry), finds the user by the identity, and issues the session ' +
          'cookie with a redirect to the route the sign-in started from. A GET, as the ' +
          "provider's redirect with response_mode=query is, on which alone the SameSite=Lax " +
          'state cookie travels; its effects are bound to the one-time signed state, the nonce, ' +
          'and the PKCE verifier, so a replayed or forged request does nothing. Without a user for the ' +
          'identity, or with a disabled user, or on any failure, redirects to the sign-in screen ' +
          'with ?sso=unlinked, disabled, or failed; an unknown identity is kept for an admin ' +
          '(provisioning none), or made a user (user, disabled). A state is spent by its first ' +
          'callback; a hundred callbacks per client address in fifteen minutes (429), counted once ' +
          "the state cookie and the query's state agree, so that a forged request charges nobody. " +
          `${IPV6_CLIENT_TEXT} Without a provider 404.`,
        tags: ['session'],
        querystring: CallbackQuery,
        response: { 303: Type.Null(), 404: AccessErrorResponse, 429: AccessErrorResponse },
      },
    },
    async (request, reply) => {
      if (deps.client === undefined || deps.settings === undefined) {
        return noProvider(request, reply);
      }
      const settings = deps.settings;
      const state = readOidcState(
        readCookie(request.headers.cookie, stateCookie().name),
        deps.keys,
        now(),
      );
      if (state === undefined) {
        request.log.warn('a sign-in through the provider came back without its state cookie');
        return backToSignIn(reply, settings, 'failed');
      }
      // The query's state against the cookie's before anything is spent or cleared: a cross-site
      // GET with a made-up state, on which the Lax cookie travels too, must not end the sign-in
      // under way, so the cookie stays for the provider's own return.
      if (request.query.state !== state.state) {
        request.log.warn(
          'a sign-in through the provider came back with another state than its cookie holds',
        );
        return reply
          .header('cache-control', 'no-store')
          .redirect(`${webBase(settings)}#/?sso=failed`, 303);
      }
      if (request.query.error !== undefined) {
        request.log.warn(
          { error: request.query.error, description: request.query.error_description },
          'the provider refused a sign-in',
        );
        return backToSignIn(reply, settings, 'failed');
      }
      // The limit counts a callback only once its cookie and state agree: a forged cross-site
      // request from a victim's browser charges nobody. A refused one keeps its state for later.
      const retryAfter = deps.callbacks.take(clientOf(request.ip), now());
      if (retryAfter > 0) {
        return reply
          .code(429)
          .header('retry-after', String(retryAfter))
          .send(errorBody(request, 429, 'Too many sign-ins; try again later', 'TooManyAttempts'));
      }
      // A state is spent by its first callback: a kept cookie is not replayed.
      if (!spentStates.spend(state.state, state.expiresAt, now())) {
        request.log.warn('a sign-in through the provider came back a second time with its state');
        return backToSignIn(reply, settings, 'failed');
      }
      const currentUrl = new URL(redirectUri(settings));
      currentUrl.search = request.url.includes('?')
        ? request.url.slice(request.url.indexOf('?'))
        : '';
      let claims: OidcClaims;
      try {
        claims = await deps.client.exchange({
          currentUrl,
          codeVerifier: state.codeVerifier,
          expectedState: state.state,
          expectedNonce: state.nonce,
        });
      } catch (error: unknown) {
        request.log.warn(
          { err: error, code: error instanceof OidcError ? error.code : undefined },
          'a sign-in through the provider failed',
        );
        return backToSignIn(reply, settings, 'failed');
      }
      try {
        const held = await deps.store.userByIdentity(claims.issuer, claims.subject);
        if (held !== undefined) {
          if (!held.user.enabled) {
            request.log.info(
              { userId: held.user.id },
              'a disabled user signed in through the provider',
            );
            return await backToSignIn(reply, settings, 'disabled');
          }
          request.log.info(
            { userId: held.user.id, issuer: claims.issuer },
            'signed in through the provider',
          );
          return await signedIn(reply, settings, held.user, state.returnTo);
        }
        return await provision(request, reply, settings, claims, state.returnTo);
      } catch (error: unknown) {
        if (error instanceof AccessError) {
          request.log.error({ err: error }, 'a sign-in through the provider met the store');
          return backToSignIn(reply, settings, 'failed');
        }
        throw error;
      }
    },
  );

  /** An identity that no user holds: kept, or made a user, by the configuration (decision 5.20). */
  async function provision(
    request: FastifyRequest,
    reply: FastifyReply,
    settings: OidcRouteSettings,
    claims: OidcClaims,
    returnTo: string,
  ) {
    const named = addressOf(claims);
    // The name claim on one line, as a display name is stored (#168): for the user made here, and
    // for the attempt an admin makes a user from. Without a visible character it is no name.
    const name = claims.name === undefined ? undefined : oneLineName(claims.name);
    const keep = (why: string) => {
      deps.attempts.record(
        {
          issuer: claims.issuer,
          subject: claims.subject,
          ...(named === undefined ? {} : { email: named.address, emailVerified: named.verified }),
          ...(name === undefined ? {} : { name }),
        },
        now(),
      );
      request.log.info(
        { issuer: claims.issuer, subject: claims.subject, why },
        'an unknown identity signed in through the provider; kept for an admin',
      );
      return backToSignIn(reply, settings, 'unlinked');
    };
    if (settings.provision === 'none') {
      return keep('provisioning none');
    }
    if (named === undefined) {
      return keep('the token names no address');
    }
    if ((await deps.store.userByEmail(named.address)) !== undefined) {
      return keep('the address is in use');
    }
    // The user, its identity, and its state in one change, so that no user ever stands without
    // the identity, and one made disabled is never enabled for a moment.
    const user = await deps.store.createUser(
      {
        email: named.address,
        emailVerified: named.verified,
        // The address stands in for a missing name, as before.
        displayName: name ?? named.address,
        level: 'user',
        mustChangePassword: false,
        identity: { issuer: claims.issuer, subject: claims.subject },
        enabled: settings.provision !== 'disabled',
      },
      deps.systemActor,
    );
    // An attempt kept earlier for this identity (no address then, or one in use) is settled.
    deps.attempts.take(claims.issuer, claims.subject);
    if (settings.provision === 'disabled') {
      request.log.info(
        { userId: user.id, issuer: claims.issuer },
        'a user was made disabled from a sign-in through the provider',
      );
      return backToSignIn(reply, settings, 'disabled');
    }
    request.log.info(
      { userId: user.id, issuer: claims.issuer },
      'a user was made from a sign-in through the provider',
    );
    return signedIn(reply, settings, user, returnTo);
  }

  app.get(
    '/api/session/oidc/attempts',
    {
      schema: {
        'x-access': { level: 'admin' },
        summary: 'The sign-ins by identities that no user holds',
        description:
          'For admins: the identities refused under provisioning none in the last hour, the ' +
          'latest first, with the claims of their verified tokens, to link to a user or to ' +
          'create a user from; a linked identity leaves the list.',
        tags: ['session'],
        response: {
          200: AttemptList,
          401: AccessErrorResponse,
          403: AccessErrorResponse,
        },
      },
    },
    async (request, reply) => {
      try {
        return await reply.code(200).send({
          items: deps.attempts.list(now()).map((attempt) => ({
            issuer: attempt.issuer,
            subject: attempt.subject,
            ...(attempt.email === undefined ? {} : { email: attempt.email }),
            ...(attempt.emailVerified === undefined
              ? {}
              : { emailVerified: attempt.emailVerified }),
            ...(attempt.name === undefined ? {} : { name: attempt.name }),
            at: new Date(attempt.at * 1000).toISOString(),
          })),
        });
      } catch (error: unknown) {
        return await accessFailure(request, reply, error);
      }
    },
  );
}

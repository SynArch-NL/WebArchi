// The authentication of every request (ADR-0016): the session token from the cookie or the bearer
// header, verified and matched against the user as stored (the user and its credential's flag are
// cached for 30 s per instance), the request's actor set for the provenance and `x-on-behalf-of`,
// the Origin of a cookie-carrying mutation checked, and the forced password change enforced. A
// request without a session is refused on every route but the ones declared public (authorization.ts);
// a request for which no route exists answers 404, which the app's hook gives before this runs
// (app.ts, #295, #298).

import type { FastifyReply, FastifyRequest } from 'fastify';

import { errorBody } from '../errors.ts';
import { setActor } from './actor-context.ts';
import { localLoginOf, type SignInMethodsConfig } from './local-login.ts';
import { createLookupCache } from './lookup-cache.ts';
import { isPublic } from './requirement.ts';
import { clearedSessionCookie, readCookie, sessionCookie, type CookieSettings } from './cookies.ts';
import {
  isReissueDue,
  reissueToken,
  verifyToken,
  type SessionClaims,
  type SessionKeys,
} from './session-token.ts';
import type { AccessData } from './access-data.ts';
import type { AccessStore, User } from './store.ts';

/** How long a user record serves requests before it is read again. */
export const USER_CACHE_SECONDS = 30;

/** The header that carries a reissued token to a bearer client; exposed through CORS. */
export const SESSION_HEADER = 'x-webarchi-session';

/** What a request knows of its user once authenticated. */
export interface Session {
  readonly user: User;
  readonly mustChangePassword: boolean;
  /** Whether the user has a password; one who signs in by code only has none (ADR-0017). */
  readonly hasPassword: boolean;
  readonly claims: SessionClaims;
  readonly carrier: 'cookie' | 'bearer';
}

declare module 'fastify' {
  interface FastifyRequest {
    /** The signed-in user of the request, or `undefined` for an anonymous one. */
    session: Session | undefined;
  }
}

export interface AuthenticationOptions {
  readonly store: Pick<AccessStore, 'userById' | 'credentialOf'>;
  /**
   * The writes of users and grants: after one that failed, which HealthyData may still commit, no
   * user is kept until its time limit has passed (#256).
   */
  readonly writes: Pick<AccessData, 'onFailedWrite'>;
  readonly keys: SessionKeys;
  readonly cookie: CookieSettings;
  /**
   * The local login's reach (iteration 20b): a required password change binds only a user whom
   * the password takes; one it does not take (the local login off, not the break-glass) would
   * stand before a change the app-api refuses. Everyone's when absent.
   */
  readonly methods?: SignInMethodsConfig;
  /** Seconds since the epoch. */
  readonly now?: () => number;
}

/** A user as the authentication looks it up, with what it needs of the credential. */
interface CachedUser {
  readonly user: User | undefined;
  readonly mustChangePassword: boolean;
  readonly hasPassword: boolean;
}

export interface Authentication {
  /**
   * Reads and verifies the request's token, sets the user and the actor; answers 401 or 403. It
   * runs at the headers (#298). While a write of users and grants that failed may still be
   * committed (#256), a request that comes with a body has only its token checked here, as has one
   * whose user would come from a lookup asked for within that time, and its user is read by
   * `confirm` once the body has come.
   */
  authenticate(request: FastifyRequest, reply: FastifyReply): Promise<void>;
  /**
   * Hands a reissued token to the client when its token is due, on the routes that reissue. Not when
   * the credential version of its user was raised while the request ran, by the request itself or by
   * another one: the session has ended, and the browser may have the token of the one that goes on
   * (`goOn`) by now, which one of the version before would replace.
   */
  reissue(request: FastifyRequest, reply: FastifyReply): void;
  /** Sets the cookie of a new session; a bearer client takes the token from the body instead. */
  grant(reply: FastifyReply, claims: SessionClaims, token: string): void;
  /**
   * Goes on with the request's session after a change of its own user that raised the credential
   * version and so ended every session of the user (ADR-0017): a change of the password, or of the
   * own address. The new token is of the version that `user` has now, as the write answered it. The
   * web gets it as its cookie; a bearer client takes it from the answer, where the route puts it.
   *
   * The session that goes on began through the provider if it did before, and with a code no more:
   * the user has a password from here on, and its changes ask for that. The route has forgotten the
   * user as its write answered it (`forget`), so that the reissue after the answer (app.ts) adds no
   * token of the version before.
   *
   * It keeps the login time: nobody signed in anew, so the 30 days after the login stay as they are
   * (ADR-0016).
   */
  goOn(
    request: FastifyRequest,
    reply: FastifyReply,
    user: User,
  ): { readonly token: string; readonly claims: SessionClaims };
  /** Ends the cookie session. */
  revoke(reply: FastifyReply): void;
  /**
   * Forgets a cached user, after a write that changed it or its credential, and notes the credential
   * version that the write left it with (`reissue`).
   */
  forget(user: Pick<User, 'id' | 'credentialVersion'>): void;
  /**
   * Whether a session that a request authenticated still holds, for a response that outlives the
   * request (an event stream, ADR-0019): its token not expired, its user stored, enabled, of the
   * same credential version, and not bound to a password change. The user is read as a request
   * reads it, from the cache of 30 s.
   */
  holds(session: Session): Promise<boolean>;
  /**
   * Authenticates a request once its body has come (#298): in full when `authenticate` left its
   * user for after the body, and again when something may have changed since `authenticate` read
   * the user at the headers: its token has expired, the user it read is older than the cache keeps
   * one, a user was forgotten, or a write of users and grants failed. Otherwise it does nothing and
   * looks no user up: what `authenticate` would read now is what it read then, as the user it read
   * is the one the cache still keeps, or one that a request without a body read just before.
   */
  confirm(request: FastifyRequest, reply: FastifyReply): Promise<void>;
}

/**
 * Whether a request comes with a body, which Fastify reads after the `onRequest` hooks: a
 * `content-length` above 0 or a `transfer-encoding` (chunked).
 */
export function announcesBody(request: FastifyRequest): boolean {
  const length = request.headers['content-length'];
  return (
    request.headers['transfer-encoding'] !== undefined || (length !== undefined && length !== '0')
  );
}

/**
 * The routes that need a session which a user with a required password change may still call; a
 * public route refuses no session for its state (`check`).
 */
export function allowedWithPasswordChange(method: string, url: string): boolean {
  const path = url.split('?')[0];
  return (
    path === '/api/session/password' ||
    (path === '/api/session' && (method === 'GET' || method === 'DELETE')) ||
    path === '/api/health'
  );
}

export function createAuthentication(options: AuthenticationOptions): Authentication {
  const now = options.now ?? (() => Math.floor(Date.now() / 1000));
  /** The same clock in milliseconds, by which the users are kept. */
  const nowMs = () => now() * 1000;
  /**
   * The users, kept for USER_CACHE_SECONDS from when they were asked for and looked up once for
   * requests that arrive together (performance plan F2, #246; lookup-cache.ts). They are kept by the
   * clock of the tokens, which counts whole seconds.
   */
  const users = createLookupCache({
    lookup: lookUp,
    keptMs: USER_CACHE_SECONDS * 1000,
    now: nowMs,
  });
  /**
   * Raised by every change that a user read earlier may not show (a user forgotten, a write that
   * failed); a request's authentication notes it before it reads the user, and until when the
   * user it read is kept (`confirm`).
   */
  let changes = 0;
  /**
   * The credential version of each user that a write of this instance changed, one number per user:
   * a token of a lower one is of a session that has ended (`reissue`).
   */
  const versions = new Map<string, number>();
  /**
   * Per request authenticated at its headers: the counter as it was before its user was read and
   * until when that user is kept, or `afterBody` when its user is to be read once its body has
   * come. Within the time limit of a write that failed, no user is kept, as HealthyData may still
   * commit the write at any moment without the instance hearing of it; a user read at the headers
   * would then miss a commit while the body arrives, so such a request reads its user after the
   * body, as every request did before #298, and once. So does a request with a body whose headers
   * come after that limit but share a lookup asked for within it, which read a user that is not
   * kept either.
   */
  const seen = new WeakMap<
    FastifyRequest,
    { readonly changes: number; readonly until: number } | 'afterBody'
  >();
  options.writes.onFailedWrite((holdMs) => {
    changes += 1;
    // A lookup asked for before then keeps nothing: the write may still be committed. One second
    // more: the clock counts whole seconds, rounded down, so the failure may have come up to a
    // second after `now()`.
    users.hold((Math.ceil(holdMs / 1000) + 1) * 1000);
  });

  /** The user and its credential, read from the store. */
  async function lookUp(userId: string): Promise<CachedUser> {
    // One after the other on purpose: read at once, they saved about 1.5 ms of a round trip, and
    // cost about 17 ms whenever HealthyData had to open a second connection to PostgreSQL (#246,
    // #249).
    const user = await options.store.userById(userId);
    const credential = user === undefined ? undefined : await options.store.credentialOf(user);
    return {
      user,
      mustChangePassword:
        (credential?.mustChangePassword ?? false) &&
        (options.methods === undefined ||
          user === undefined ||
          localLoginOf(options.methods, user)),
      hasPassword: credential !== undefined,
    };
  }

  function tokenOf(
    request: FastifyRequest,
  ): { token: string; carrier: 'cookie' | 'bearer' } | undefined {
    const authorization = request.headers.authorization;
    if (typeof authorization === 'string' && /^Bearer\s+\S+$/i.test(authorization)) {
      return { token: authorization.replace(/^Bearer\s+/i, ''), carrier: 'bearer' };
    }
    const cookie = readCookie(request.headers.cookie, options.cookie.name);
    return cookie === undefined ? undefined : { token: cookie, carrier: 'cookie' };
  }

  /** Refuses a token, and has the browser drop its cookie unless `leavesCookie`. */
  async function unauthenticated(
    request: FastifyRequest,
    reply: FastifyReply,
    message: string,
    leavesCookie = false,
  ) {
    if (!leavesCookie) {
      void reply.header('set-cookie', clearedSessionCookie(options.cookie));
    }
    await reply
      .code(401)
      .header('www-authenticate', 'Bearer')
      .send(errorBody(request, 401, message, 'Unauthenticated'));
  }

  /**
   * The authentication of a request, at its headers or (`atHeaders` false) once its body has come.
   */
  async function check(request: FastifyRequest, reply: FastifyReply, atHeaders: boolean) {
    request.session = undefined;
    // A request for which no route exists needs no session: it answers 404 whatever its token,
    // anonymous or not (#295). The app's hook answers it before this runs (app.ts); this guard keeps
    // the answer 404 if the authentication is ever called for one.
    if (request.is404) {
      return;
    }
    const found = tokenOf(request);
    if (found === undefined) {
      if (!isPublic(request)) {
        await reply
          .code(401)
          .header('www-authenticate', 'Bearer')
          .send(errorBody(request, 401, 'Sign in first', 'Unauthenticated'));
      }
      return;
    }
    // A public route (the login, the health route, the OpenAPI document) takes a token it cannot
    // use for no token: a stale cookie must not keep a user from signing in again, and a route
    // that needs no session refuses nobody for one that ended. Nor does it refuse a session that
    // must change its password first (#327): the sign-in screen reads the ways to sign in, and the
    // user signs in as someone else, with that session's cookie still there.
    const stale = isPublic(request);
    const verified = verifyToken(options.keys, found.token, now());
    if ('problem' in verified) {
      if (stale) {
        return;
      }
      await unauthenticated(
        request,
        reply,
        verified.problem === 'Expired'
          ? 'The session has expired'
          : 'The session token is not valid',
      );
      return;
    }
    // While a write that failed may still be committed, the user of a request with a body is read
    // once its body has come (`seen`); its token is checked now.
    if (atHeaders && nowMs() < users.heldUntil() && announcesBody(request)) {
      seen.set(request, 'afterBody');
      return;
    }
    const changesBefore = changes;
    const { value, asked, until } = await users.get(verified.claims.userId);
    const { user, mustChangePassword, hasPassword } = value;
    // A user read by a lookup asked for within that time limit is not kept (`hold`), and a
    // request with a body does not keep it either while its body arrives: one whose headers came
    // after the limit but shared such a lookup, or one whose lookup a write that failed overtook,
    // reads its user once its body has come too.
    if (atHeaders && asked < users.heldUntil() && announcesBody(request)) {
      seen.set(request, 'afterBody');
      return;
    }
    const signsIn = user !== undefined && user.deletedAt === undefined && user.enabled;
    if (!signsIn || user.credentialVersion !== verified.claims.credentialVersion) {
      if (!stale) {
        // A token of another credential version leaves the cookie: the session may go on in the same
        // browser with a new token (`goOn`), which another tab's request, sent before it came, would
        // take away. A token that stays behind is refused at every request until the next sign-in
        // replaces it.
        await unauthenticated(request, reply, 'The session has ended', signsIn);
      }
      return;
    }
    // A cookie rides along with every same-site request, another port of this host included,
    // so a mutation with it must come from the web's own origin (ADR-0016).
    if (found.carrier === 'cookie' && !['GET', 'HEAD', 'OPTIONS'].includes(request.method)) {
      const origin = request.headers.origin;
      const own = `${request.protocol}://${request.host}`;
      const sameOrigin =
        origin === own ||
        (origin === undefined && request.headers['sec-fetch-site'] === 'same-origin');
      if (!sameOrigin) {
        await reply
          .code(403)
          .send(
            errorBody(
              request,
              403,
              `A request with the session cookie must come from ${own}`,
              'CrossOrigin',
            ),
          );
        return;
      }
    }
    request.session = {
      user,
      mustChangePassword,
      hasPassword,
      claims: verified.claims,
      carrier: found.carrier,
    };
    seen.set(request, { changes: changesBefore, until });
    setActor(user.iri);
    if (mustChangePassword && !stale && !allowedWithPasswordChange(request.method, request.url)) {
      await reply
        .code(403)
        .send(
          errorBody(request, 403, 'The password must be changed first', 'PasswordChangeRequired'),
        );
    }
  }

  function grant(reply: FastifyReply, claims: SessionClaims, token: string): void {
    void reply.header('set-cookie', sessionCookie(options.cookie, token, claims.expiresAt - now()));
  }

  return {
    authenticate(request, reply) {
      return check(request, reply, true);
    },

    reissue(request, reply) {
      const session = request.session;
      if (
        session === undefined ||
        !isReissueDue(session.claims, now()) ||
        (versions.get(session.user.id) ?? 0) > session.claims.credentialVersion
      ) {
        return;
      }
      const { token, claims } = reissueToken(options.keys, session.claims, now());
      if (session.carrier === 'cookie') {
        grant(reply, claims, token);
      } else {
        void reply.header(SESSION_HEADER, token);
      }
    },

    grant,

    goOn(request, reply, user) {
      const { session } = request;
      if (session === undefined) {
        throw new Error('the request has no session to go on with');
      }
      const issued = reissueToken(
        options.keys,
        {
          userId: user.id,
          credentialVersion: user.credentialVersion,
          authTime: session.claims.authTime,
          byProvider: session.claims.byProvider,
        },
        now(),
      );
      if (session.carrier === 'cookie') {
        grant(reply, issued.claims, issued.token);
      }
      return issued;
    },

    revoke(reply) {
      void reply.header('set-cookie', clearedSessionCookie(options.cookie));
    },

    forget({ id, credentialVersion }) {
      changes += 1;
      users.forget(id);
      // The highest: a request whose session ended meanwhile forgets the user as it read it.
      versions.set(id, Math.max(credentialVersion, versions.get(id) ?? 0));
    },

    async holds(session) {
      if (session.claims.expiresAt <= now()) {
        return false;
      }
      const { user, mustChangePassword } = (await users.get(session.claims.userId)).value;
      return (
        user !== undefined &&
        user.deletedAt === undefined &&
        user.enabled &&
        user.credentialVersion === session.claims.credentialVersion &&
        !mustChangePassword
      );
    },

    async confirm(request, reply) {
      const noted = seen.get(request);
      if (noted === 'afterBody') {
        await check(request, reply, false);
        return;
      }
      const session = request.session;
      if (
        session === undefined ||
        (noted?.changes === changes && noted.until > nowMs() && session.claims.expiresAt > now())
      ) {
        return;
      }
      await check(request, reply, false);
    },
  };
}

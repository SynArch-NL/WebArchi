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

interface CachedUser {
  readonly user: User | undefined;
  readonly mustChangePassword: boolean;
  readonly hasPassword: boolean;
  /** When the lookup that read the user was asked for. */
  readonly asked: number;
  readonly until: number;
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
  /** Hands a reissued token to the client when its token is due, on the routes that reissue. */
  reissue(request: FastifyRequest, reply: FastifyReply): void;
  /** Sets the cookie of a new session; a bearer client takes the token from the body instead. */
  grant(reply: FastifyReply, claims: SessionClaims, token: string): void;
  /** Ends the cookie session. */
  revoke(reply: FastifyReply): void;
  /** Forgets a cached user, after a write that changed it or its credential. */
  forget(userId: string): void;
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
  const cache = new Map<string, CachedUser>();
  /**
   * The lookups under way, which requests for the same user that arrive together share (F2). Only
   * the lookup that is still here when it answers is kept: `forget` takes the user's out.
   */
  const underWay = new Map<string, Promise<CachedUser>>();
  /** A lookup asked for before this second keeps nothing: a failed write may still be committed. */
  let heldUntil = Number.NEGATIVE_INFINITY;
  /**
   * Raised by every change that a user read earlier may not show (a user forgotten, a write that
   * failed); a request's authentication notes it before it reads the user, and until when the
   * user it read is kept (`confirm`).
   */
  let changes = 0;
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
    cache.clear();
    underWay.clear();
    // One second more: the clock counts whole seconds, rounded down, so the failure may have come
    // up to a second after `now()`.
    heldUntil = Math.max(heldUntil, now() + Math.ceil(holdMs / 1000) + 1);
  });

  /** The user and its credential, read from the store; the entry is kept for USER_CACHE_SECONDS. */
  async function lookUp(userId: string, asked: number): Promise<CachedUser> {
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
      asked,
      until: asked + USER_CACHE_SECONDS,
    };
  }

  /**
   * The user, kept for USER_CACHE_SECONDS from when it was asked for, and looked up once for
   * requests that arrive together (performance plan F2, #246). A lookup under way when the
   * instance's own write forgets the user keeps nothing, nor one asked for within the time limit
   * of a write that failed (#256).
   */
  function cachedUser(userId: string): Promise<CachedUser> {
    const at = now();
    const cached = cache.get(userId);
    if (cached !== undefined && cached.until > at) {
      return Promise.resolve(cached);
    }
    const pending = underWay.get(userId);
    if (pending !== undefined) {
      return pending;
    }
    const lookup: Promise<CachedUser> = lookUp(userId, at).then((entry) => {
      // A user forgotten meanwhile may have changed after this lookup read it: nothing is kept.
      if (underWay.get(userId) === lookup && at >= heldUntil) {
        cache.set(userId, entry);
      }
      return entry;
    });
    underWay.set(userId, lookup);
    const settled = () => {
      if (underWay.get(userId) === lookup) {
        underWay.delete(userId);
      }
    };
    lookup.then(settled, settled);
    return lookup;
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

  async function unauthenticated(request: FastifyRequest, reply: FastifyReply, message: string) {
    await reply
      .code(401)
      .header('www-authenticate', 'Bearer')
      .header('set-cookie', clearedSessionCookie(options.cookie))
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
    // that needs no session refuses nobody for one that ended; the next route that needs the
    // session clears the cookie. Nor does it refuse a session that must change its password
    // first (#327): the sign-in screen reads the ways to sign in, and the user signs in as
    // someone else, with that session's cookie still there.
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
    if (atHeaders && now() < heldUntil && announcesBody(request)) {
      seen.set(request, 'afterBody');
      return;
    }
    const changesBefore = changes;
    const { user, mustChangePassword, hasPassword, asked, until } = await cachedUser(
      verified.claims.userId,
    );
    // A user read by a lookup asked for within that time limit is not kept (`cachedUser`), and a
    // request with a body does not keep it either while its body arrives: one whose headers came
    // after the limit but shared such a lookup, or one whose lookup a write that failed overtook,
    // reads its user once its body has come too.
    if (atHeaders && asked < heldUntil && announcesBody(request)) {
      seen.set(request, 'afterBody');
      return;
    }
    if (
      user === undefined ||
      user.deletedAt !== undefined ||
      !user.enabled ||
      user.credentialVersion !== verified.claims.credentialVersion
    ) {
      if (!stale) {
        await unauthenticated(request, reply, 'The session has ended');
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

  return {
    authenticate(request, reply) {
      return check(request, reply, true);
    },

    reissue(request, reply) {
      const session = request.session;
      if (session === undefined || !isReissueDue(session.claims, now())) {
        return;
      }
      const { token, claims } = reissueToken(options.keys, session.claims, now());
      if (session.carrier === 'cookie') {
        void reply.header(
          'set-cookie',
          sessionCookie(options.cookie, token, claims.expiresAt - now()),
        );
      } else {
        void reply.header(SESSION_HEADER, token);
      }
    },

    grant(reply, claims, token) {
      void reply.header(
        'set-cookie',
        sessionCookie(options.cookie, token, claims.expiresAt - now()),
      );
    },

    revoke(reply) {
      void reply.header('set-cookie', clearedSessionCookie(options.cookie));
    },

    forget(userId) {
      changes += 1;
      cache.delete(userId);
      // Sets the lookup under way aside: its answer is not kept, and a request after it asks again.
      underWay.delete(userId);
    },

    async holds(session) {
      if (session.claims.expiresAt <= now()) {
        return false;
      }
      const { user, mustChangePassword } = await cachedUser(session.claims.userId);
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
      const at = now();
      if (
        session === undefined ||
        (noted?.changes === changes && noted.until > at && session.claims.expiresAt > at)
      ) {
        return;
      }
      await check(request, reply, false);
    },
  };
}

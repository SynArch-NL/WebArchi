// The current password as the confirmation of a change of a way to sign in (ADR-0017, "A change of a
// way to sign in is confirmed with the current password"): one check for every route that asks for
// it, the change of one's own password (routes/session.ts) and, on an admin's own account, the change
// of the address and the link of an identity (routes/users.ts). A wrong password therefore counts the
// same wherever it is given, and in the same counts: as a failed sign-in at the user's address from
// the client (#297, #296), and per user, where five in fifteen minutes end every session of the user.
// The check answers the request itself when it lets the change not go ahead, also when the session
// ended while the request ran.

import type { FastifyReply, FastifyRequest } from 'fastify';

import { errorBody } from '../errors.ts';
import { endedMeanwhile } from './access-error.ts';
import type { Authentication } from './authentication.ts';
import { clientOf } from './client-address.ts';
import { verifyPassword } from './password.ts';
import {
  SESSIONS_END_LIMIT,
  createFailureCount,
  duringAttempt,
  type SignInAttempt,
  type SignInLimiter,
} from './rate-limit.ts';
import { sessionEnded, sessionOf, tooManyAttempts } from './route-guards.ts';
import type { AccessStore, Credential } from './store.ts';

export interface CurrentPasswordDependencies {
  readonly store: Pick<AccessStore, 'endSessions'>;
  readonly authentication: Pick<Authentication, 'forget' | 'revoke'>;
  /** The limits on failed sign-ins, the ones of the sign-in itself. */
  readonly limiter: SignInLimiter;
  /** Seconds since the epoch. */
  readonly now?: () => number;
}

/** A change of the signed-in user's own account that the current password confirms. */
export interface ConfirmedChange<T> {
  /** The user's credential as it is stored; none for a user without a password. */
  readonly credential: Credential | undefined;
  /** The current password as the request gives it. */
  readonly given: string | undefined;
  /** Whether the change raises the user's credential version, which ends the sessions before it. */
  readonly raisesVersion: boolean;
  readonly change: () => Promise<T>;
}

export interface CurrentPassword {
  /**
   * Makes the change once the current password is verified, and answers what the change does.
   * `undefined` when the password did not confirm it, or when the session ended meanwhile: the
   * request is answered then, and nothing is changed. Any other error of the change is thrown on.
   */
  confirm<T extends object>(
    request: FastifyRequest,
    reply: FastifyReply,
    asked: ConfirmedChange<T>,
  ): Promise<T | undefined>;
}

export function createCurrentPassword(deps: CurrentPasswordDependencies): CurrentPassword {
  const now = deps.now ?? (() => Math.floor(Date.now() / 1000));
  // The wrong current passwords, per user and credential version apart from the limits on failed
  // sign-ins (#297; ADR-0017), and from whatever clients and at whichever route they come: five in
  // fifteen minutes end every session of the user. Failures at the sign-in, which anyone may
  // cause, end none; the attempts under way count towards it.
  const wrongCurrentPasswords = createFailureCount(SESSIONS_END_LIMIT);

  const wrong = (request: FastifyRequest, reply: FastifyReply) =>
    reply
      .code(401)
      .send(errorBody(request, 401, 'The current password is wrong', 'InvalidCredentials'));

  /**
   * Whether the password is the current one, or the seconds to wait while the limits refuse the
   * attempt, which are checked before it is verified, as the sign-in does (#297, #296). A wrong one
   * counts as a failed sign-in at the user's address from this client, a user without an address by
   * its IRI. A right one stays under way in the user's own count, which the caller ends.
   */
  async function verify(
    request: FastifyRequest,
    credential: Credential,
    given: string,
    userKey: string,
    at: number,
  ): Promise<boolean | number> {
    const { user } = sessionOf(request);
    const attempt: SignInAttempt = {
      address: user.email ?? user.iri,
      client: clientOf(request.ip),
      by: 'password',
    };
    const retryAfter = deps.limiter.begin(attempt, at);
    if (retryAfter > 0) {
      return retryAfter;
    }
    // The user's own count is begun too, so that the attempts under way never take it beyond five,
    // also when they come from several clients, each with a count of its own.
    return duringAttempt(deps.limiter, attempt, at, async (end) => {
      const userWait = wrongCurrentPasswords.begin(userKey, at);
      if (userWait > 0) {
        return userWait;
      }
      try {
        const right = await verifyPassword(given, credential.passwordHash);
        if (right) {
          end.succeeded();
        } else {
          end.failed();
        }
        return right;
      } catch (error: unknown) {
        wrongCurrentPasswords.release(userKey);
        throw error;
      }
    });
  }

  async function confirmed<T extends object>(
    request: FastifyRequest,
    reply: FastifyReply,
    { credential, given, raisesVersion, change }: ConfirmedChange<T>,
  ): Promise<T | undefined> {
    const { user, claims } = sessionOf(request);
    if (credential === undefined) {
      await reply
        .code(403)
        .send(
          errorBody(
            request,
            403,
            'This change is confirmed with the current password, and the account has none: sign in with a code to set a first one, or ask an admin other than yourself',
            'PasswordNotSet',
          ),
        );
      return undefined;
    }
    // Without a password there is no guess to count.
    if (given === undefined) {
      await wrong(request, reply);
      return undefined;
    }
    // The user's count is kept per credential version, the sessions' own: the fifth failure raises
    // the version and leaves the count of the old one full, so that the attempts of the ended
    // sessions that were under way meanwhile, authenticated before it, are refused unverified, and
    // the user's next sessions begin with an empty count.
    const userKey = `${user.id} ${String(claims.credentialVersion)}`;
    const at = now();
    const verified = await verify(request, credential, given, userKey, at);
    if (typeof verified === 'number') {
      await tooManyAttempts(request, reply, verified);
      return undefined;
    }
    if (!verified) {
      if (!wrongCurrentPasswords.failed(userKey, at)) {
        await wrong(request, reply);
        return undefined;
      }
      // Every session of the user ends, the one that guessed included: a token is stateless, so
      // only the credential version ends a copy of it (ADR-0017). A write that fails answers 503
      // and leaves the failures counted: no further guess is verified while five are in the
      // window, and the wrong one that again makes five tries the write again.
      deps.authentication.forget(await deps.store.endSessions(user.id, user.iri));
      deps.authentication.revoke(reply);
      request.log.warn(
        { userId: user.id },
        'wrong current passwords ended every session of the user',
      );
      await reply
        .code(401)
        .header('www-authenticate', 'Bearer')
        .send(
          errorBody(
            request,
            401,
            'Too many wrong passwords; every session has ended',
            'Unauthenticated',
          ),
        );
      return undefined;
    }
    // Until the change is made, the right password's attempt counts as under way, so that no other
    // is verified beyond the five meanwhile. A change that raised the version ended the sessions
    // of this count: its failures stay, so that their attempts still under way, authenticated
    // before the change, are not verified beyond the five either (the third review of pull request
    // #341). So they do when the change was refused because the version was raised meanwhile.
    // Otherwise the version stands, also when the change failed, and the sessions keep the count:
    // the right password forgets its failures, as a success at the sign-in forgets the pair's.
    let raised = false;
    try {
      const done = await change();
      raised = raisesVersion;
      return done;
    } catch (error: unknown) {
      raised = endedMeanwhile(error);
      throw error;
    } finally {
      if (raised) {
        wrongCurrentPasswords.release(userKey);
      } else {
        wrongCurrentPasswords.succeeded(userKey);
      }
    }
  }

  return {
    async confirm(request, reply, asked) {
      try {
        return await confirmed(request, reply, asked);
      } catch (error: unknown) {
        // The write met the end of the session: the change, or the end that the fifth wrong password
        // makes, which the deletion of the user made already (#385).
        if (!endedMeanwhile(error)) {
          throw error;
        }
        await sessionEnded(request, reply, deps.authentication, error);
        return undefined;
      }
    },
  };
}

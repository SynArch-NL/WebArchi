// The session of the web app (ADR-0016; docs/end-user-authentication-plan.md, section 2.6): one
// query holds the signed-in user, or that there is none. Signing in, out, and out everywhere, and
// the change of one's own password go through the app-api's session routes with the cookie the
// browser keeps for /api; the web never sees the token. A `401 Unauthenticated` from any later call
// means the session has ended: the guard puts the query back to anonymous and drops every other
// query, so that the login shows with the hash route kept and the screens read again after the next
// login. The web decides nothing about access itself (AGENTS.md); it shows what the app-api answers.

import { queryOptions, type QueryClient } from '@tanstack/react-query';
import {
  answered,
  AppApiError,
  expectData,
  type SessionUser,
  type SignInMethods,
  getApiSessionMethods,
  getApiSession,
  postApiSession,
  postApiSessionCode,
  postApiSessionCodeVerify,
  deleteApiSession,
  postApiSessionEndAll,
  postApiSessionPassword,
} from '@webarchi/app-api-client';

import { api } from '../api/queries.ts';

export const SESSION_KEY = ['session'] as const;
/** Under `session`, so that the end of a session keeps it: the methods do not change with it. */
export const METHODS_KEY = ['session', 'methods'] as const;

/**
 * The ways to sign in that this installation offers (iteration 20b): the password, the code, the
 * provider by its name, and whether the local login is the first admin's break-glass alone. Read
 * once per page; the web shows what the app-api says and decides nothing (AGENTS.md).
 */
export function methodsOptions() {
  return queryOptions({
    queryKey: METHODS_KEY,
    queryFn: ({ signal }): Promise<SignInMethods> =>
      expectData(getApiSessionMethods({ client: api, signal })),
    staleTime: Infinity,
  });
}

/**
 * Where the provider's button goes: the start route, a plain navigation (the app-api answers a
 * redirect to the provider and sets the state cookie), with the hash route to return to.
 */
export function providerStartHref(returnTo: string): string {
  return `/api/session/oidc/start?return=${encodeURIComponent(returnTo)}`;
}

/** Why a sign-in through the provider returned to the login (`#/?sso=…`, the callback's answer). */
export type SsoReason = 'unlinked' | 'disabled' | 'failed';

export function ssoReasonOf(hash: string): SsoReason | undefined {
  const query = hash.indexOf('?');
  if (query < 0) {
    return undefined;
  }
  const reason = new URLSearchParams(hash.slice(query + 1)).get('sso');
  return reason === 'unlinked' || reason === 'disabled' || reason === 'failed' ? reason : undefined;
}

/** The hash route without the reason, shown once: the route the provider's button returns to. */
export function withoutSsoReason(hash: string): string {
  const query = hash.indexOf('?');
  if (query < 0) {
    return hash;
  }
  const params = new URLSearchParams(hash.slice(query + 1));
  params.delete('sso');
  const rest = params.toString();
  return hash.slice(0, query) + (rest === '' ? '' : `?${rest}`);
}

export type SessionState =
  | { readonly kind: 'signedIn'; readonly user: SessionUser }
  /** No session; `ended` when one ended under the user: an expiry, or a sign-out elsewhere. */
  | { readonly kind: 'anonymous'; readonly ended?: boolean };

export interface Credentials {
  readonly email: string;
  readonly password: string;
}

/** A one-time code mailed to the address (ADR-0017). */
export interface CodeCredentials {
  readonly email: string;
  readonly code: string;
}

export interface PasswordChange {
  /** Required when the user has a password; a user who signs in by code sets a first one. */
  readonly currentPassword?: string;
  readonly newPassword: string;
}

/** The app-api's refusal of a call without a body to expect, from its error body. */
function refusal(response: Response, error: unknown): AppApiError {
  const body =
    typeof error === 'object' && error !== null
      ? (error as { message?: unknown; code?: unknown })
      : {};
  return new AppApiError(
    response.status,
    typeof body.message === 'string'
      ? body.message
      : `The app-api answered ${String(response.status)}`,
    typeof body.code === 'string' ? body.code : undefined,
  );
}

/** The session as the app-api has it: a 401 is no error here, it is the absence of a session. */
export async function readSession(signal?: AbortSignal): Promise<SessionState> {
  const { data, error, response } = answered(
    await getApiSession({ client: api, ...(signal === undefined ? {} : { signal }) }),
  );
  if (response.status === 401) {
    return { kind: 'anonymous' };
  }
  if (data === undefined || !response.ok) {
    throw refusal(response, error);
  }
  return { kind: 'signedIn', user: data.user };
}

export function sessionOptions() {
  return queryOptions({
    queryKey: SESSION_KEY,
    queryFn: ({ signal }) => readSession(signal),
  });
}

/** Whether a failed call says the session has ended: a 401 that is not a refused login. */
export function endsSession(error: unknown): boolean {
  return (
    error instanceof AppApiError && error.status === 401 && error.code !== 'InvalidCredentials'
  );
}

/** Puts the session to anonymous and drops every other query: what the screens read was the user's. */
export function endSession(client: QueryClient, ended: boolean): void {
  const state: SessionState = { kind: 'anonymous', ...(ended ? { ended: true } : {}) };
  client.setQueryData(SESSION_KEY, state);
  client.removeQueries({ predicate: (query) => query.queryKey[0] !== SESSION_KEY[0] });
}

export async function signIn(client: QueryClient, credentials: Credentials): Promise<SessionUser> {
  const data = await expectData(postApiSession({ client: api, body: { ...credentials } }));
  const user: SessionUser = data.user;
  client.removeQueries({ predicate: (query) => query.queryKey[0] !== SESSION_KEY[0] });
  const state: SessionState = { kind: 'signedIn', user };
  client.setQueryData(SESSION_KEY, state);
  return user;
}

/** Asks for a code by mail; the app-api answers the same for every address (ADR-0017). */
export async function requestCode(email: string): Promise<void> {
  const { error, response } = answered(await postApiSessionCode({ client: api, body: { email } }));
  if (!response.ok) {
    throw refusal(response, error);
  }
}

/** Signs in with a code from the mail, which also verifies the address (ADR-0017). */
export async function signInWithCode(
  client: QueryClient,
  credentials: CodeCredentials,
): Promise<SessionUser> {
  const data = await expectData(
    postApiSessionCodeVerify({ client: api, body: { ...credentials } }),
  );
  const user: SessionUser = data.user;
  client.removeQueries({ predicate: (query) => query.queryKey[0] !== SESSION_KEY[0] });
  const state: SessionState = { kind: 'signedIn', user };
  client.setQueryData(SESSION_KEY, state);
  return user;
}

export async function signOut(client: QueryClient): Promise<void> {
  try {
    const { error, response } = answered(await deleteApiSession({ client: api }));
    if (!response.ok && response.status !== 401) {
      throw refusal(response, error);
    }
  } finally {
    endSession(client, false);
  }
}

export async function signOutEverywhere(client: QueryClient): Promise<void> {
  try {
    const { error, response } = answered(await postApiSessionEndAll({ client: api }));
    if (!response.ok && response.status !== 401) {
      throw refusal(response, error);
    }
  } finally {
    endSession(client, false);
  }
}

export async function changePassword(
  client: QueryClient,
  change: PasswordChange,
): Promise<SessionUser> {
  const data = await expectData(
    postApiSessionPassword({
      client: api,
      body: {
        newPassword: change.newPassword,
        ...(change.currentPassword === undefined
          ? {}
          : { currentPassword: change.currentPassword }),
      },
    }),
  );
  const user: SessionUser = data.user;
  const state: SessionState = { kind: 'signedIn', user };
  client.setQueryData(SESSION_KEY, state);
  return user;
}

/**
 * Watches every query and mutation for a 401 that ends the session (an expired token, a password
 * changed elsewhere, "sign out everywhere" on another device); answers the way to stop watching.
 */
export function attachSessionGuard(client: QueryClient): () => void {
  const onError = (error: unknown) => {
    if (endsSession(error)) {
      endSession(client, true);
    }
  };
  const queries = client.getQueryCache().subscribe((event) => {
    if (event.type === 'updated' && event.action.type === 'error') {
      onError(event.action.error);
    }
  });
  const mutations = client.getMutationCache().subscribe((event) => {
    if (event.type === 'updated' && event.action.type === 'error') {
      onError(event.action.error);
    }
  });
  return () => {
    queries();
    mutations();
  };
}

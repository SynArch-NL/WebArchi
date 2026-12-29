// The session of the web app (ADR-0016; docs/end-user-authentication-plan.md, section 2.6): one
// query holds the signed-in user, or that there is none. Signing in, out, and out everywhere, and
// the change of one's own password go through the app-api's session routes with the cookie the
// browser keeps for /api; the web never sees the token. A `401 Unauthenticated` from any later call
// means the session has ended: the guard puts the query back to anonymous and drops every other
// query, so that the login shows with the hash route kept and the screens read again after the next
// login. The web decides nothing about access itself (AGENTS.md); it shows what the app-api answers.
//
// What the web holds of a user goes with the user's session (#301; ADR-0016, "What the browser
// keeps"): the queries, and what the browser's storage and the page's modules keep of the user's
// models (browserStorage.ts). `follow` is the one place for it, which every way a session begins,
// ends, or is read passes: the sign-in, the sign-out here or everywhere once the app-api has
// answered it, the change of the password, a 401 of any call, the read of the session when the page
// loads, as after the return from the sign-in provider, and a sign-out or a sign-in in another tab
// of the browser.

import { queryOptions, skipToken, type QueryClient } from '@tanstack/react-query';
import {
  answered,
  AppApiError,
  expectData,
  expectOk,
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

import { READ_AGAIN_MS } from '../api/answeredAgain.ts';
import { changesOver, editAsked, editsGivenUp, editsOver } from '../api/changesUnderWay.ts';
import { api } from '../api/queries.ts';
import { keepContentOf, onSessionElsewhere } from '../browserStorage.ts';
import { leaveField } from '../focusMoves.ts';

export const SESSION_KEY = ['session'] as const;
/** Under `session`, so that the end of a session keeps it: the methods do not change with it. */
export const METHODS_KEY = ['session', 'methods'] as const;
/** Under `session` too: whether an edit may be lost, for the sign-in screen (`editMayBeLost`). */
const LOST_KEY = ['session', 'editMayBeLost'] as const;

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
  /**
   * The user signs out, and the app-api has not answered it: the session holds until then, as the
   * cookie is the browser's and only the app-api can clear it. `Leaving.tsx` asks for the end.
   */
  | { readonly kind: 'leaving'; readonly user: SessionUser; readonly everywhere: boolean }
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
  /** Required, unless the session began with a code (`currentPasswordRequired`). */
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

const userOf = (state: SessionState | undefined) =>
  state === undefined || state.kind === 'anonymous' ? undefined : state.user.id;

/** How many sessions ended on this page, here or by what another tab told. */
let sessionsOver = 0;

/** A mark of the session that the page has: an edit is sent only in the one that it was made in. */
export const sessionNow = (): number => sessionsOver;

/** The mark of the session of the user who signed in last, or who the page found signed in. */
let lastUsers = 0;

/**
 * The session of the page ended, or is another user's: every query but the session's goes, as what
 * the screens read was the user's. The edits that are not over are not sent any more: the sign-in screen
 * tells of them, and a sign-out of the next user does not wait for them (#612), but for a call of them that
 * has no answer yet (`askForTheEnd`).
 */
function dropQueries(client: QueryClient): void {
  sessionsOver += 1;
  if (editsGivenUp()) {
    client.setQueryData(LOST_KEY, true);
  }
  client.removeQueries({ predicate: (query) => query.queryKey[0] !== SESSION_KEY[0] });
}

/**
 * Makes what the web holds follow the session, from the state the page had to the one it gets: the
 * queries go unless the same user stays, also when the page had no user, so that nothing read
 * without a session stays; and the browser keeps the content of this user's models alone, or of
 * nobody's (`keepContentOf`). A page that reads its session for the first time has read nothing
 * yet.
 */
function follow(client: QueryClient, before: SessionState | undefined, now: SessionState): void {
  const user = userOf(now);
  if (user === undefined || (before !== undefined && userOf(before) !== user)) {
    dropQueries(client);
  }
  if (user !== undefined) {
    lastUsers = sessionsOver;
    client.setQueryData(LOST_KEY, false);
  }
  keepContentOf(user);
}

/** Drops a read of the session that is under way: it began before what the page does with it now. */
function stopReading(client: QueryClient): void {
  void client.cancelQueries({ queryKey: SESSION_KEY, exact: true });
}

export function editLostOptions() {
  return queryOptions<boolean>({ queryKey: LOST_KEY, queryFn: skipToken });
}

/**
 * Counts an edit of the session `session` as asked for, until the answer is called (`editAsked`). One that is
 * handed over once that session is over is not sent any more (#571), and holds no sign-out of the next user.
 */
export function editAskedIn(session: number): () => void {
  return session === sessionsOver ? editAsked() : () => undefined;
}

/**
 * An edit that was asked for in the session `session` (`sessionNow`) was not made, or it is not known to be.
 * Without a signed-in user, from the click on a sign-out on, its screens are gone and tell nothing: the
 * sign-in screen does (#612). It does not say what the edit was, as the next user may read it (#571); and
 * once somebody signed in since, it is not told of any more, also not after that session.
 */
export function editMayBeLost(client: QueryClient, session: number): void {
  if (session >= lastUsers && client.getQueryData<SessionState>(SESSION_KEY)?.kind !== 'signedIn') {
    client.setQueryData(LOST_KEY, true);
  }
}

/**
 * Counts what the user asked for as an edit from now on, until `flow` ends, however it ends: one that reads
 * what it needs, or a file, before it hands its edit over. A sign-out waits for it, and the sign-in screen
 * tells when it fails (#612). What the user has not entered or confirmed is no edit, and goes without: a
 * field that is typed in, or a delete before the answer to its question. A gesture that takes its place in
 * the order of a view counts by that (`EditingActions.askedIn`).
 */
export async function forAnEdit<T>(client: QueryClient, flow: Promise<T>): Promise<T> {
  const session = sessionNow();
  const over = editAsked();
  try {
    return await flow;
  } catch (error: unknown) {
    editMayBeLost(client, session);
    throw error;
  } finally {
    over();
  }
}

/** Puts the session to a state that a call of this page made, and has the web follow it. */
function become(client: QueryClient, state: SessionState): void {
  stopReading(client);
  const before = client.getQueryData<SessionState>(SESSION_KEY);
  client.setQueryData(SESSION_KEY, state);
  follow(client, before, state);
}

export function sessionOptions() {
  return queryOptions({
    queryKey: SESSION_KEY,
    queryFn: async ({ signal, client }) => {
      const state = await readSession(signal);
      // Dropped just after its answer came (`stopReading`): the web follows it no more.
      signal.throwIfAborted();
      // The session may be another's than the page had: it expired, or the page came back from
      // the sign-in provider or from a sign-in in another tab as another user.
      follow(client, client.getQueryData<SessionState>(SESSION_KEY), state);
      return state;
    },
    // While the user signs out, the answer to that decides, and no read of the session.
    enabled: ({ state }) => state.data?.kind !== 'leaving',
    // For the screens of a signed-in user, which stay when a read fails (#580). The login needs no
    // session, and a page without either offers to try again.
    refetchInterval: ({ state }) =>
      state.status === 'error' && state.data?.kind === 'signedIn' ? READ_AGAIN_MS : false,
  });
}

/** Whether a failed call says the session has ended: a 401 that is not a refused login. */
export function endsSession(error: unknown): boolean {
  return (
    error instanceof AppApiError && error.status === 401 && error.code !== 'InvalidCredentials'
  );
}

/**
 * Puts the session to anonymous, drops every other query, and removes what the browser keeps of
 * the user's models: what the screens read and kept was the user's.
 */
export function endSession(client: QueryClient, ended: boolean): void {
  become(client, { kind: 'anonymous', ...(ended ? { ended: true } : {}) });
}

export async function signIn(client: QueryClient, credentials: Credentials): Promise<SessionUser> {
  const data = await expectData(postApiSession({ client: api, body: { ...credentials } }));
  const user: SessionUser = data.user;
  become(client, { kind: 'signedIn', user });
  return user;
}

/** Asks for a code by mail; the app-api answers the same for every address (ADR-0017). */
export async function requestCode(email: string): Promise<void> {
  await expectOk(postApiSessionCode({ client: api, body: { email } }));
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
  become(client, { kind: 'signedIn', user });
  return user;
}

/**
 * The user signs out, here or everywhere: the page asks the app-api for the end of the session from
 * here on (`Leaving.tsx`), and reads the session no more. What the web holds of the user stays until
 * the answer, and the other tabs hear nothing before it, as the session holds there too. The field
 * that holds the focus is left first, as by a press elsewhere, so that its text applies: a field that
 * goes as the session ends or changes sends nothing (`model/leaving.ts`, #571).
 */
function leave(client: QueryClient, everywhere: boolean): void {
  const state = client.getQueryData<SessionState>(SESSION_KEY);
  if (state?.kind === 'signedIn') {
    leaveField();
    stopReading(client);
    const leaving: SessionState = { kind: 'leaving', user: state.user, everywhere };
    client.setQueryData(SESSION_KEY, leaving);
  }
}

export function signOut(client: QueryClient): void {
  leave(client, false);
}

export function signOutEverywhere(client: QueryClient): void {
  leave(client, true);
}

/**
 * How long a sign-out waits for the edits of the page to go out, so that it ends the session however
 * long they take. An edit needs one second at most, and what it reads first ten (development agreements
 * §9), so this is as long as a try to sign out gets (`ASK_AGAIN_MS` in Leaving.tsx).
 */
const EDITS_GO_OUT_MS = READ_AGAIN_MS;

/**
 * Asks the app-api to end the session, here or everywhere, and throws unless it answered so before
 * `signal` ends the call. A sign-out comes after the changes of this page. The `first` try waits for the
 * edits that are not over, for `EDITS_GO_OUT_MS` at most: one that waits for its turn, or for what it reads,
 * would come without the session after the end (#612). And while a call that changes something still has no
 * answer after the end, that is asked for once more after it. This wait has no limit of its own, as the
 * browser and the proxy end such a call: `onWait` tells that a wait for changes begins, and `onAsk` that it
 * is over and the next call for the end goes out, which has a limit again.
 */
export async function askForTheEnd(
  everywhere: boolean,
  signal: AbortSignal,
  {
    first,
    onWait,
    onAsk,
  }: { readonly first: boolean; readonly onWait: () => void; readonly onAsk: () => void },
): Promise<void> {
  const stopped = new Promise((resolve) => {
    signal.addEventListener('abort', resolve, { once: true });
  });
  // Once the page has gone on without this try, the next call throws without being sent.
  const waitFor = async (...over: readonly Promise<unknown>[]) => {
    onWait();
    await Promise.race([...over, stopped]);
    onAsk();
  };
  const edits = first ? editsOver() : undefined;
  if (edits !== undefined) {
    let limit: ReturnType<typeof setTimeout> | undefined;
    const passed = new Promise((resolve) => {
      limit = setTimeout(resolve, EDITS_GO_OUT_MS);
    });
    await waitFor(edits, passed);
    clearTimeout(limit);
  }
  await askOnce(everywhere, signal);
  for (let changes = changesOver(); changes !== undefined; changes = changesOver()) {
    await waitFor(changes);
    await askOnce(everywhere, signal);
  }
}

/**
 * Asks once, and throws unless the app-api answered that the session ended: `204`, or its own `401`,
 * as the session had ended already, also by an earlier try whose answer did not come. Anything else,
 * as the page that a proxy answers in its place, whatever its status, says nothing about the session.
 */
async function askOnce(everywhere: boolean, signal: AbortSignal): Promise<void> {
  const { error, response } = answered(
    await (everywhere
      ? postApiSessionEndAll({ client: api, signal })
      : deleteApiSession({ client: api, signal })),
  );
  if (response.status === 204) {
    return;
  }
  const refused = refusal(response, error);
  if (refused.status !== 401 || refused.code !== 'Unauthenticated') {
    throw refused;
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
  // The user stays, with a new session: the queries and the content stay too. The sessions that
  // the change ended elsewhere end there by their 401. Only while the page has the user signed in: a
  // sign-out that is under way waits for this change and asks for the end of the new session, and one
  // that has ended stands, also when the rest of this answer comes after it.
  const now = client.getQueryData<SessionState>(SESSION_KEY);
  if (now?.kind === 'signedIn' && now.user.id === user.id) {
    become(client, { kind: 'signedIn', user });
  }
  return user;
}

/**
 * Watches every query and mutation for a 401 that ends the session (an expired token, a password
 * changed elsewhere, "sign out everywhere" on another device), and the other tabs of the browser
 * for a sign-out or a sign-in there, after which the session of this page is read again: the
 * cookie is the browser's, so the session there is the session here. Answers the way to stop
 * watching.
 */
export function attachSessionGuard(client: QueryClient): () => void {
  const onError = (error: unknown) => {
    // While the user signs out, the answer to that decides (`askForTheEnd`), and no other call's.
    const leaving = client.getQueryData<SessionState>(SESSION_KEY)?.kind === 'leaving';
    if (endsSession(error) && !leaving) {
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
  const elsewhere = onSessionElsewhere((userId) => {
    if (userId !== userOf(client.getQueryData<SessionState>(SESSION_KEY))) {
      // The screens go at once, with what they read, and come back for whoever the session is of.
      dropQueries(client);
      void client.resetQueries({ queryKey: SESSION_KEY, exact: true });
    }
  });
  return () => {
    queries();
    mutations();
    elsewhere();
  };
}

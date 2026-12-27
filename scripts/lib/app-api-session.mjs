// The session of the host-side callers (ADR-0016, iteration 20 workset 4b): the smoke suite, the
// measurements, and the fixture recorders sign in to the app-api as the smoke stack's first admin
// with the bearer form (POST /api/session with `bearer: true`) and send the token as
// `Authorization: Bearer …`. `createSession` holds that session: the token is taken at the first call
// that needs it, while the app-api's start may still be creating the first admin (503 NoUsers), and
// again with `renew()` after "sign out everywhere" ended it. The smoke suite hands it to its admin's
// client. `installSession` is for the measurements and the recorders, until they take a client too
// (#322): it wraps this process's global `fetch`, so that every call to the app-api carries the token
// unless the caller sends its own `authorization` or `cookie` header or marks the call `anonymous`.

import { SMOKE_ADMIN_EMAIL, SMOKE_ADMIN_PASSWORD } from './app-api-secrets.mjs';

/** A header that marks a call as deliberately anonymous; the wrapper removes it and adds nothing. */
export const ANONYMOUS_HEADER = 'x-webarchi-anonymous';

/** The `init` of a `fetch` that must go without the session, for the steps that test the refusal. */
export function anonymous(init = {}) {
  const headers = new Headers(init.headers);
  headers.set(ANONYMOUS_HEADER, 'true');
  return { ...init, headers };
}

/**
 * Signs in by e-mail address with the bearer form (ADR-0017), through the `fetch` that it is given,
 * and answers the token, the user, and the expiry. A `503 NoUsers` (the first admin is still being created after the app-api's start)
 * is retried until `waitForUsersMs` have passed; a `403 EmailNotVerified` (a user an admin made,
 * at the first sign-in) is completed with the code that `codeOf(email, after)` reads from the mail
 * (scripts/lib/mailpit.mjs), when given; anything else but `200` is an error.
 * @param {object} options
 * @param {string} options.appApiUrl
 * @param {string} [options.email]
 * @param {string} [options.password]
 * @param {(email: string, after: number) => Promise<string>} [options.codeOf]
 * @param {typeof fetch} options.fetch
 * @param {number} [options.waitForUsersMs]
 * @param {number} [options.retryMs]
 * @param {number} [options.timeoutMs] the limit of one call
 * @returns {Promise<{ token: string, user: any, expiresAt: string }>}
 */
export async function signIn({
  appApiUrl,
  email = SMOKE_ADMIN_EMAIL,
  password = SMOKE_ADMIN_PASSWORD,
  codeOf,
  fetch: doFetch,
  waitForUsersMs = 90_000,
  retryMs = 5_000,
  timeoutMs = 10_000,
}) {
  const deadline = Date.now() + waitForUsersMs;
  /** @type {(path: string, body: object) => Promise<{ response: Response, json: any }>} */
  const post = async (path, body) => {
    const response = await doFetch(`${appApiUrl}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    return { response, json: await response.json().catch(() => ({})) };
  };
  for (;;) {
    const asked = Date.now();
    let { response, json } = await post('/api/session', { email, password, bearer: true });
    if (response.status === 503 && json.code === 'NoUsers' && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, retryMs));
      continue;
    }
    if (response.status === 403 && json.code === 'EmailNotVerified' && codeOf !== undefined) {
      ({ response, json } = await post('/api/session/code/verify', {
        email,
        code: await codeOf(email, asked),
        bearer: true,
      }));
    }
    if (response.status !== 200 || typeof json.token !== 'string') {
      throw new Error(
        `the sign-in of ${email} at ${appApiUrl} answered HTTP ${response.status}` +
          (typeof json.code === 'string' ? ` ${json.code}` : ''),
      );
    }
    return { token: json.token, user: json.user, expiresAt: json.expiresAt };
  }
}

/**
 * The session of one user: `current()` signs in at the first call that needs it, and answers the same
 * session from then on; `renew()` signs in again, after "sign out everywhere" ended the token.
 * @param {Parameters<typeof signIn>[0]} options
 */
export function createSession(options) {
  /** @type {ReturnType<typeof signIn> | undefined} */
  let pending;
  const current = () => (pending ??= signIn(options));
  return {
    current,
    async renew() {
      pending = undefined;
      return current();
    },
  };
}

function urlOf(input) {
  if (typeof input === 'string') {
    return input;
  }
  if (input instanceof URL) {
    return input.href;
  }
  return input.url;
}

/**
 * Wraps the process's `fetch`: a call to `${appApiUrl}/api/…` (or `${webUrl}/api/…`) without an
 * `authorization` or `cookie` header of its own, other than the login itself, carries the session's
 * bearer token. The session is taken at the first such call. `fetch` names the fetch to call
 * (the global one by default); `uninstall()` restores the global fetch of before. Answers a handle
 * with `current()`, `renew()`, and `uninstall()`.
 */
export function installSession({
  appApiUrl,
  webUrl,
  email,
  password,
  codeOf,
  fetch: fetchOption,
  waitForUsersMs,
  retryMs,
}) {
  const previous = globalThis.fetch;
  const original = fetchOption ?? previous;
  const prefixes = [`${appApiUrl}/api/`, ...(webUrl === undefined ? [] : [`${webUrl}/api/`])];
  const { current, renew } = createSession({
    appApiUrl,
    email,
    password,
    codeOf,
    fetch: original,
    waitForUsersMs,
    retryMs,
  });
  const wrapped = async (input, init) => {
    const headers = new Headers(
      init?.headers ?? (input instanceof Request ? input.headers : undefined),
    );
    if (headers.has(ANONYMOUS_HEADER)) {
      headers.delete(ANONYMOUS_HEADER);
      return original(input, { ...init, headers });
    }
    const url = urlOf(input);
    const method = (
      init?.method ?? (input instanceof Request ? input.method : 'GET')
    ).toUpperCase();
    const login = method === 'POST' && /\/api\/session(\?.*)?$/.test(url);
    if (
      login ||
      !prefixes.some((prefix) => url.startsWith(prefix)) ||
      headers.has('authorization') ||
      headers.has('cookie')
    ) {
      return original(input, init);
    }
    const { token } = await current();
    headers.set('authorization', `Bearer ${token}`);
    return original(input, { ...init, headers });
  };
  globalThis.fetch = wrapped;
  return {
    /** The session, taken at the first call that needs it. */
    current,
    /** Signs in again, after "sign out everywhere" ended the token. */
    renew,
    /** Restores the original `fetch`. */
    uninstall() {
      if (globalThis.fetch === wrapped) {
        globalThis.fetch = previous;
      }
    },
  };
}

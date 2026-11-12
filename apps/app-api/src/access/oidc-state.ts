// The state of a sign-in through the provider between the start and the callback (iteration
// 20b; the authentication plan's section 2.9): the `state`, the `nonce`, the PKCE verifier, and
// the route to return to, in a cookie signed with the session key, `SameSite=Lax` under the
// callback's path and short-lived, as the callback is a cross-site top-level navigation from the
// provider on which a `Strict` cookie would not travel. One cookie per stack, beside the session's.

import { createHmac, timingSafeEqual } from 'node:crypto';

import type { CookieSettings } from './cookies.ts';
import type { SessionKeys } from './session-token.ts';

export const OIDC_STATE_MAX_AGE_SECONDS = 10 * 60;
export const OIDC_COOKIE_PATH = '/api/session/oidc';

export interface OidcState {
  readonly state: string;
  readonly nonce: string;
  readonly codeVerifier: string;
  /** The hash route the user wanted, `#/...`. */
  readonly returnTo: string;
  /** When the cookie expires, in seconds since the epoch. */
  readonly expiresAt: number;
}

/** The name of the state cookie of a stack: the session cookie's name with a suffix. */
export function oidcCookieName(sessionCookieName: string): string {
  return `${sessionCookieName}_oidc`;
}

const sign = (key: Buffer, payload: string): Buffer =>
  createHmac('sha256', key).update(`webarchi-oidc-state:${payload}`).digest();

/** A Set-Cookie header that keeps the state until the callback, under the callback's path. */
export function oidcStateCookie(
  settings: CookieSettings,
  keys: SessionKeys,
  state: Omit<OidcState, 'expiresAt'>,
  nowSeconds: number,
): { readonly header: string; readonly expiresAt: number } {
  const expiresAt = nowSeconds + OIDC_STATE_MAX_AGE_SECONDS;
  const payload = Buffer.from(
    JSON.stringify({
      s: state.state,
      n: state.nonce,
      v: state.codeVerifier,
      r: state.returnTo,
      e: expiresAt,
    }),
  ).toString('base64url');
  const value = `${payload}.${sign(keys.current, payload).toString('base64url')}`;
  return {
    header:
      `${settings.name}=${value}; Path=${OIDC_COOKIE_PATH}; HttpOnly; SameSite=Lax; ` +
      `Max-Age=${String(OIDC_STATE_MAX_AGE_SECONDS)}` +
      (settings.secure ? '; Secure' : ''),
    expiresAt,
  };
}

/** A Set-Cookie header that removes the state cookie, once the callback has used it. */
export function clearedOidcStateCookie(settings: CookieSettings): string {
  return `${settings.name}=; Path=${OIDC_COOKIE_PATH}; HttpOnly; SameSite=Lax; Max-Age=0${settings.secure ? '; Secure' : ''}`;
}

/** The state of a cookie's value, or `undefined` for a missing, forged, or expired one. */
export function readOidcState(
  value: string | undefined,
  keys: SessionKeys,
  nowSeconds: number,
): OidcState | undefined {
  if (value === undefined) {
    return undefined;
  }
  const separator = value.lastIndexOf('.');
  if (separator <= 0) {
    return undefined;
  }
  const payload = value.slice(0, separator);
  const given = Buffer.from(value.slice(separator + 1), 'base64url');
  const signed = keys.accepted.some((key) => {
    const expected = sign(key, payload);
    return expected.length === given.length && timingSafeEqual(expected, given);
  });
  if (!signed) {
    return undefined;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    return undefined;
  }
  if (typeof parsed !== 'object' || parsed === null) {
    return undefined;
  }
  const { s, n, v, r, e } = parsed as Record<string, unknown>;
  if (
    typeof s !== 'string' ||
    typeof n !== 'string' ||
    typeof v !== 'string' ||
    typeof r !== 'string' ||
    typeof e !== 'number' ||
    e <= nowSeconds
  ) {
    return undefined;
  }
  return { state: s, nonce: n, codeVerifier: v, returnTo: r, expiresAt: e };
}

/**
 * A route to return to after the sign-in: a hash route of the web (`#/...`), nothing else, so
 * that the callback never sends the browser elsewhere. Anything else returns to the library.
 */
export function returnRouteOf(given: string | undefined): string {
  if (given === undefined) {
    return '#/';
  }
  const route = given.startsWith('#') ? given : `#${given}`;
  return /^#\/(?![/\\])[A-Za-z0-9%._~!$&'()*+,;=:@/?-]*$/.test(route) && route.length <= 2048
    ? route
    : '#/';
}

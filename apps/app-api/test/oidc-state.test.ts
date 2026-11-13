// The state of a sign-in through the provider between the start and the callback (iteration
// 20b): the cookie carries the state, the nonce, the verifier, and the route to return to, signed
// with the session key, under the callback's path and short-lived; a forged, a tampered, or an
// expired cookie is nothing; the route to return to is a hash route of the web, nothing else.

import { describe, expect, it } from 'vitest';

import {
  OIDC_STATE_MAX_AGE_SECONDS,
  clearedOidcStateCookie,
  oidcCookieName,
  oidcStateCookie,
  readOidcState,
  returnRouteOf,
} from '../src/access/oidc-state.ts';
import { randomSessionKeys } from '../src/access/session-token.ts';

const settings = { name: oidcCookieName('webarchi_session_test'), secure: true };
const state = { state: 's', nonce: 'n', codeVerifier: 'v'.repeat(43), returnTo: '#/models/m1' };

const valueOf = (header: string) => header.split(';')[0]?.split('=').slice(1).join('=') ?? '';

describe('the state cookie of a sign-in through the provider', () => {
  it('keeps the state under the callback, Lax, for ten minutes, and reads it back', () => {
    const keys = randomSessionKeys();
    const { header, expiresAt } = oidcStateCookie(settings, keys, state, 1000);
    expect(header).toMatch(/^webarchi_session_test_oidc=/);
    expect(header).toContain('Path=/api/session/oidc');
    expect(header).toContain('SameSite=Lax');
    expect(header).toContain('HttpOnly');
    expect(header).toContain('Secure');
    expect(header).toContain(`Max-Age=${String(OIDC_STATE_MAX_AGE_SECONDS)}`);
    expect(expiresAt).toBe(1000 + OIDC_STATE_MAX_AGE_SECONDS);
    expect(readOidcState(valueOf(header), keys, 1500)).toEqual({ ...state, expiresAt });
    expect(clearedOidcStateCookie(settings)).toContain('Max-Age=0');
  });

  it('is nothing when missing, tampered, signed by another key, or expired', () => {
    const keys = randomSessionKeys();
    const { header } = oidcStateCookie(settings, keys, state, 1000);
    const value = valueOf(header);
    expect(readOidcState(undefined, keys, 1500)).toBeUndefined();
    expect(readOidcState('nonsense', keys, 1500)).toBeUndefined();
    const [payload, signature] = value.split('.');
    const forged = `${Buffer.from(JSON.stringify({ s: 'x', n: 'n', v: 'v', r: '#/', e: 9999 })).toString('base64url')}.${signature ?? ''}`;
    expect(readOidcState(forged, keys, 1500)).toBeUndefined();
    expect(readOidcState(`${payload ?? ''}.AAAA`, keys, 1500)).toBeUndefined();
    expect(readOidcState(value, randomSessionKeys(), 1500)).toBeUndefined();
    expect(readOidcState(value, keys, 1000 + OIDC_STATE_MAX_AGE_SECONDS)).toBeUndefined();
    // A key kept during a rotation still verifies.
    const rotated = { current: randomSessionKeys().current, accepted: [keys.current] };
    expect(readOidcState(value, rotated, 1500)).toBeDefined();
  });

  it('returns to a hash route of the web only', () => {
    expect(returnRouteOf(undefined)).toBe('#/');
    expect(returnRouteOf('#/')).toBe('#/');
    expect(returnRouteOf('#/models/m1/views/v1')).toBe('#/models/m1/views/v1');
    expect(returnRouteOf('/models/m1')).toBe('#/models/m1');
    expect(returnRouteOf('https://evil.example/')).toBe('#/');
    expect(returnRouteOf('#//evil.example')).toBe('#/');
    expect(returnRouteOf('#/models/<script>')).toBe('#/');
    expect(returnRouteOf(`#/${'a'.repeat(3000)}`)).toBe('#/');
  });
});

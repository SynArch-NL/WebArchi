// The session token (ADR-0016, decision 5.2): `v1.<payload>.<signature>`, the payload base64url JSON
// with the user, the credential version, the login time, the issue time, the expiry, and whether
// the sign-in was by a one-time code (ADR-0017); the
// signature HMAC-SHA-256 with the key of WEBARCHI_SESSION_KEY_FILE. A token expires after 7 days
// without use and in any case 30 days after the login; a request after a day of its use gets a new
// one with the same login time, and so does the session that goes on after a change of the own
// password or address (`goOn`, authentication.ts). Nothing is stored: the credential version on the
// user revokes.

import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export const SESSION_IDLE_SECONDS = 7 * 24 * 60 * 60;
export const SESSION_ABSOLUTE_SECONDS = 30 * 24 * 60 * 60;
/** A token older than this is reissued by the routes that reissue. */
export const SESSION_REISSUE_AFTER_SECONDS = 24 * 60 * 60;
/** A key shorter than this is refused (32 random bytes, or more). */
export const SESSION_KEY_MIN_BYTES = 32;

export interface SessionClaims {
  readonly userId: string;
  readonly credentialVersion: number;
  /** When the user signed in, in seconds since the epoch; kept through every reissue. */
  readonly authTime: number;
  /** When this token was issued, in seconds since the epoch. */
  readonly issuedAt: number;
  /** When this token expires, in seconds since the epoch. */
  readonly expiresAt: number;
  /**
   * Whether the user signed in with a one-time code mailed to the address (ADR-0017); kept
   * through every reissue. Such a session sets a new password without the current one.
   */
  readonly byCode: boolean;
  /**
   * Whether the user signed in through the OpenID Connect provider (iteration 20b); kept through
   * every reissue, so that the web can say so and hide the password for a user without one.
   */
  readonly byProvider: boolean;
}

interface Payload {
  readonly u: string;
  readonly v: number;
  readonly a: number;
  readonly i: number;
  readonly e: number;
  /** `1` for a sign-in by code; absent otherwise, as in the tokens of before iteration 20c. */
  readonly c?: 1;
  /** `1` for a sign-in through the provider; absent otherwise, as in the tokens of before 20b. */
  readonly p?: 1;
}

export type TokenProblem = 'Malformed' | 'BadSignature' | 'Expired';

export interface SessionKeys {
  /** The key that signs new tokens. */
  readonly current: Buffer;
  /** The keys that verify: the current one and, during a rotation, the one before it. */
  readonly accepted: readonly Buffer[];
}

/**
 * The keys from the content of WEBARCHI_SESSION_KEY_FILE: one key per non-empty line, base64 or
 * base64url or hex, the first one current; a line that starts with `not-secret:` is a documented
 * key of the smoke stack, which the app-api refuses outside that stack (`config.ts`).
 */
export function parseSessionKeys(text: string): SessionKeys {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '' && !line.startsWith('#'));
  if (lines.length === 0 || lines.length > 2) {
    throw new Error('the session key file must hold one key, or two during a rotation');
  }
  const keys = lines.map((line) => {
    // eslint-disable-next-line no-restricted-syntax -- a line of the key file, not an IRI.
    const value = line.startsWith('not-secret:') ? line.slice('not-secret:'.length) : line;
    const key = Buffer.from(value, /^[0-9a-f]+$/i.test(value) ? 'hex' : 'base64url');
    if (key.length < SESSION_KEY_MIN_BYTES) {
      throw new Error(
        `a session key must be at least ${String(SESSION_KEY_MIN_BYTES)} bytes (base64url or hex)`,
      );
    }
    return key;
  });
  return { current: keys[0] as Buffer, accepted: keys };
}

/** Whether a key file's content is a documented, not secret key (the smoke stack's). */
export function hasNotSecretKey(text: string): boolean {
  return text.split(/\r?\n/).some((line) => line.trim().startsWith('not-secret:'));
}

/** A fresh random key, for an app-api without a key file (a development server). */
export function randomSessionKeys(): SessionKeys {
  const key = randomBytes(SESSION_KEY_MIN_BYTES);
  return { current: key, accepted: [key] };
}

function sign(payload: string, key: Buffer): string {
  return createHmac('sha256', key).update(payload).digest('base64url');
}

function encode(claims: SessionClaims): string {
  const payload: Payload = {
    u: claims.userId,
    v: claims.credentialVersion,
    a: claims.authTime,
    i: claims.issuedAt,
    e: claims.expiresAt,
    ...(claims.byCode ? { c: 1 as const } : {}),
    ...(claims.byProvider ? { p: 1 as const } : {}),
  };
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
}

/** The expiry of a token issued now for a login at `authTime`: the idle and the absolute limit. */
export function expiryOf(authTime: number, now: number): number {
  return Math.min(now + SESSION_IDLE_SECONDS, authTime + SESSION_ABSOLUTE_SECONDS);
}

/** A new token at a login; `byCode` for a sign-in with a one-time code. */
export function issueToken(
  keys: SessionKeys,
  user: {
    readonly userId: string;
    readonly credentialVersion: number;
    readonly byCode?: boolean;
    readonly byProvider?: boolean;
  },
  nowSeconds: number,
): { readonly token: string; readonly claims: SessionClaims } {
  return reissueToken(keys, { ...user, authTime: nowSeconds }, nowSeconds);
}

/** A token with the same login time as an earlier one, for a request that keeps a session alive. */
export function reissueToken(
  keys: SessionKeys,
  session: {
    readonly userId: string;
    readonly credentialVersion: number;
    readonly authTime: number;
    readonly byCode?: boolean;
    readonly byProvider?: boolean;
  },
  nowSeconds: number,
): { readonly token: string; readonly claims: SessionClaims } {
  const claims: SessionClaims = {
    userId: session.userId,
    credentialVersion: session.credentialVersion,
    authTime: session.authTime,
    issuedAt: nowSeconds,
    expiresAt: expiryOf(session.authTime, nowSeconds),
    byCode: session.byCode ?? false,
    byProvider: session.byProvider ?? false,
  };
  const payload = encode(claims);
  return { token: `v1.${payload}.${sign(payload, keys.current)}`, claims };
}

/** Whether a token has been in use long enough for a reissue, and has room for one. */
export function isReissueDue(claims: SessionClaims, nowSeconds: number): boolean {
  return (
    nowSeconds - claims.issuedAt >= SESSION_REISSUE_AFTER_SECONDS &&
    expiryOf(claims.authTime, nowSeconds) > claims.expiresAt
  );
}

const PAYLOAD_SHAPE = /^[A-Za-z0-9_-]+$/;

/** The claims of a token, or the problem with it. */
export function verifyToken(
  keys: SessionKeys,
  token: string,
  nowSeconds: number,
): { readonly claims: SessionClaims } | { readonly problem: TokenProblem } {
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'v1') {
    return { problem: 'Malformed' };
  }
  const [, payload, signature] = parts as [string, string, string];
  if (!PAYLOAD_SHAPE.test(payload) || !PAYLOAD_SHAPE.test(signature)) {
    return { problem: 'Malformed' };
  }
  const given = Buffer.from(signature, 'base64url');
  const signed = keys.accepted.some((key) => {
    const expected = Buffer.from(sign(payload, key), 'base64url');
    return expected.length === given.length && timingSafeEqual(expected, given);
  });
  if (!signed) {
    return { problem: 'BadSignature' };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    return { problem: 'Malformed' };
  }
  if (!isPayload(parsed)) {
    return { problem: 'Malformed' };
  }
  const claims: SessionClaims = {
    userId: parsed.u,
    credentialVersion: parsed.v,
    authTime: parsed.a,
    issuedAt: parsed.i,
    expiresAt: parsed.e,
    byCode: parsed.c === 1,
    byProvider: parsed.p === 1,
  };
  if (claims.expiresAt <= nowSeconds || claims.authTime + SESSION_ABSOLUTE_SECONDS <= nowSeconds) {
    return { problem: 'Expired' };
  }
  return { claims };
}

function isPayload(value: unknown): value is Payload {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const record = value as Record<string, unknown>;
  return (
    typeof record.u === 'string' &&
    record.u !== '' &&
    (record.c === undefined || record.c === 1) &&
    (record.p === undefined || record.p === 1) &&
    [record.v, record.a, record.i, record.e].every(
      (field) => typeof field === 'number' && Number.isInteger(field) && field >= 0,
    )
  );
}

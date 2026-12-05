import { randomBytes } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import {
  SESSION_ABSOLUTE_SECONDS,
  SESSION_IDLE_SECONDS,
  SESSION_REISSUE_AFTER_SECONDS,
  hasNotSecretKey,
  isReissueDue,
  issueToken,
  parseSessionKeys,
  randomSessionKeys,
  reissueToken,
  verifyToken,
} from '../src/access/session-token.ts';

const NOW = 1_800_000_000;
const USER = { userId: '0f8fad5b-d9cb-469f-a165-70867728950e', credentialVersion: 2 };

/**
 * A signature with one bit of its first or its last byte flipped (#416): it differs from the real
 * one for every signature, where a fixed replacement of its last characters gives the real one
 * back when it already ends in them.
 */
function forgedSignature(signature: string, at: 'first' | 'last'): string {
  const bytes = Buffer.from(signature, 'base64url');
  const index = at === 'first' ? 0 : bytes.length - 1;
  bytes.writeUInt8(bytes.readUInt8(index) ^ 0x01, index);
  return bytes.toString('base64url');
}

describe('the session keys', () => {
  it('read one or two keys in base64url or hex, the first current, and refuse short or many', () => {
    const a = randomBytes(32);
    const b = randomBytes(48);
    const keys = parseSessionKeys(
      `# the keys\n${a.toString('base64url')}\n\n${b.toString('hex')}\n`,
    );
    expect(keys.current.equals(a)).toBe(true);
    expect(keys.accepted.map((key) => key.toString('hex'))).toEqual([
      a.toString('hex'),
      b.toString('hex'),
    ]);
    expect(() => parseSessionKeys('')).toThrow(/one key/);
    expect(() =>
      parseSessionKeys(`${a.toString('hex')}\n${a.toString('hex')}\n${a.toString('hex')}`),
    ).toThrow(/one key/);
    expect(() => parseSessionKeys(randomBytes(16).toString('base64url'))).toThrow(/32 bytes/);
  });

  it('know a documented key of the smoke stack by its marker', () => {
    const key = randomBytes(32).toString('base64url');
    expect(hasNotSecretKey(`not-secret:${key}\n`)).toBe(true);
    expect(parseSessionKeys(`not-secret:${key}\n`).current.toString('base64url')).toBe(key);
    expect(hasNotSecretKey(`${key}\n`)).toBe(false);
  });
});

describe('session tokens', () => {
  const keys = randomSessionKeys();

  it('carry a sign-in by code through every reissue (ADR-0017), and none in a token without it', () => {
    const { token, claims } = issueToken(keys, { ...USER, byCode: true }, NOW);
    expect(claims.byCode).toBe(true);
    expect(verifyToken(keys, token, NOW + 1)).toEqual({ claims });
    const later = NOW + SESSION_REISSUE_AFTER_SECONDS;
    const renewed = reissueToken(keys, claims, later);
    expect(renewed.claims.byCode).toBe(true);
    expect(verifyToken(keys, renewed.token, later + 1)).toEqual({ claims: renewed.claims });
    // A token of before iteration 20c has no `c` in its payload: no sign-in by code.
    const plain = issueToken(keys, USER, NOW);
    const payload = JSON.parse(
      Buffer.from(plain.token.split('.')[1] ?? '', 'base64url').toString('utf8'),
    ) as Record<string, unknown>;
    expect(payload).not.toHaveProperty('c');
    expect(verifyToken(keys, plain.token, NOW + 1)).toEqual({
      claims: expect.objectContaining({ byCode: false }) as unknown,
    });
  });

  it('carry a sign-in through the provider through every reissue (iteration 20b), apart from one by code', () => {
    const { token, claims } = issueToken(keys, { ...USER, byProvider: true }, NOW);
    expect(claims).toMatchObject({ byProvider: true, byCode: false });
    expect(verifyToken(keys, token, NOW + 1)).toEqual({ claims });
    const renewed = reissueToken(keys, claims, NOW + SESSION_REISSUE_AFTER_SECONDS);
    expect(renewed.claims.byProvider).toBe(true);
    // A token of before iteration 20b has no `p` in its payload: no sign-in through the provider.
    const plain = issueToken(keys, USER, NOW);
    const payload = JSON.parse(
      Buffer.from(plain.token.split('.')[1] ?? '', 'base64url').toString('utf8'),
    ) as Record<string, unknown>;
    expect(payload).not.toHaveProperty('p');
    expect(verifyToken(keys, plain.token, NOW + 1)).toEqual({
      claims: expect.objectContaining({ byProvider: false }) as unknown,
    });
  });

  it('carry the user, the version, the login time, and expire after 7 days of no use', () => {
    const { token, claims } = issueToken(keys, USER, NOW);
    expect(token).toMatch(/^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
    expect(claims).toEqual({
      ...USER,
      authTime: NOW,
      issuedAt: NOW,
      expiresAt: NOW + SESSION_IDLE_SECONDS,
      byCode: false,
      byProvider: false,
    });
    expect(verifyToken(keys, token, NOW + 100)).toEqual({ claims });
    expect(verifyToken(keys, token, NOW + SESSION_IDLE_SECONDS)).toEqual({ problem: 'Expired' });
  });

  it('are reissued after a day of use with the same login time, never beyond 30 days of it', () => {
    const { claims } = issueToken(keys, USER, NOW);
    expect(isReissueDue(claims, NOW + 3600)).toBe(false);
    expect(isReissueDue(claims, NOW + SESSION_REISSUE_AFTER_SECONDS)).toBe(true);
    const later = NOW + 29 * 24 * 3600;
    const renewed = reissueToken(keys, claims, later).claims;
    expect(renewed.authTime).toBe(NOW);
    expect(renewed.expiresAt).toBe(NOW + SESSION_ABSOLUTE_SECONDS);
    // Within the last day nothing is left to gain: no reissue.
    expect(isReissueDue(renewed, later + SESSION_REISSUE_AFTER_SECONDS)).toBe(false);
    expect(
      verifyToken(keys, reissueToken(keys, claims, later).token, NOW + SESSION_ABSOLUTE_SECONDS),
    ).toEqual({
      problem: 'Expired',
    });
  });

  it('refuse a forged signature, a tampered payload, another key, and a malformed token', () => {
    const { token } = issueToken(keys, USER, NOW);
    const [, payload, signature] = token.split('.') as [string, string, string];
    const other = randomSessionKeys();
    expect(verifyToken(other, token, NOW)).toEqual({ problem: 'BadSignature' });
    for (const at of ['first', 'last'] as const) {
      expect(verifyToken(keys, `v1.${payload}.${forgedSignature(signature, at)}`, NOW)).toEqual({
        problem: 'BadSignature',
      });
    }
    const tampered = Buffer.from(
      JSON.stringify({ u: USER.userId, v: 9, a: NOW, i: NOW, e: NOW + 10 }),
    ).toString('base64url');
    expect(verifyToken(keys, `v1.${tampered}.${signature}`, NOW)).toEqual({
      problem: 'BadSignature',
    });
    expect(verifyToken(keys, 'nonsense', NOW)).toEqual({ problem: 'Malformed' });
    expect(verifyToken(keys, 'v2.a.b', NOW)).toEqual({ problem: 'Malformed' });
    expect(verifyToken(keys, 'v1.a!b.c', NOW)).toEqual({ problem: 'Malformed' });
  });

  it('refuse a forged signature also when the real one ends in `AA` (#416)', () => {
    // A fixed key and a login time at which the real signature ends in `AA`: replacing its last
    // two characters by `AA`, as this test once forged, gave the real token back.
    const key = Buffer.alloc(32, 7);
    const fixed = { current: key, accepted: [key] };
    const at = 1_800_001_294;
    const { token, claims } = issueToken(fixed, USER, at);
    const [, payload, signature] = token.split('.') as [string, string, string];
    expect(signature).toMatch(/AA$/);
    expect(`${signature.slice(0, -2)}AA`).toBe(signature);
    expect(verifyToken(fixed, token, at)).toEqual({ claims });
    for (const end of ['first', 'last'] as const) {
      const forged = forgedSignature(signature, end);
      expect(Buffer.from(forged, 'base64url').equals(Buffer.from(signature, 'base64url'))).toBe(
        false,
      );
      expect(verifyToken(fixed, `v1.${payload}.${forged}`, at)).toEqual({
        problem: 'BadSignature',
      });
    }
  });

  it('accept a token signed with the previous key during a rotation', () => {
    const old = randomSessionKeys();
    const rotated = { current: randomBytes(32), accepted: [randomBytes(32), old.current] };
    const { token } = issueToken(old, USER, NOW);
    expect(verifyToken(rotated, token, NOW + 1)).toMatchObject({ claims: { userId: USER.userId } });
    expect(
      verifyToken({ current: rotated.current, accepted: [rotated.current] }, token, NOW + 1),
    ).toEqual({
      problem: 'BadSignature',
    });
  });
});

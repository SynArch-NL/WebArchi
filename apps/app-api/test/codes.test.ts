// The one-time codes (ADR-0017): six digits, ten minutes, one use, five tries, the latest
// replacing the earlier; and the limits on code requests per address and per client.

import { randomBytes } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { CODE_TRIES, CODE_TTL_SECONDS, codeMail, createCodeStore } from '../src/access/codes.ts';
import { createRequestLimiter } from '../src/access/rate-limit.ts';

const NOW = 1_800_000_000;
const other = (code: string) => String((Number(code) + 1) % 1_000_000).padStart(6, '0');

describe('the one-time codes', () => {
  it('are six digits, accepted once, and only for their user', () => {
    const codes = createCodeStore({ key: randomBytes(32) });
    const code = codes.issue('jip', NOW);
    expect(code).toMatch(/^\d{6}$/);
    expect(codes.check('noor', code, NOW)).toBe('none');
    expect(codes.check('jip', ` ${code} `, NOW + 1)).toBe('accepted');
    expect(codes.check('jip', code, NOW + 2)).toBe('none');
  });

  it('expire after ten minutes', () => {
    const codes = createCodeStore({ key: randomBytes(32) });
    const code = codes.issue('jip', NOW);
    expect(codes.check('jip', code, NOW + CODE_TTL_SECONDS)).toBe('none');
  });

  it('are void after five wrong entries, and replaced by a new one', () => {
    const codes = createCodeStore({ key: randomBytes(32) });
    const code = codes.issue('jip', NOW);
    for (let attempt = 0; attempt < CODE_TRIES; attempt++) {
      expect(codes.check('jip', other(code), NOW)).toBe('wrong');
    }
    expect(codes.check('jip', code, NOW)).toBe('none');
    const first = codes.issue('jip', NOW);
    let second = codes.issue('jip', NOW);
    while (second === first) {
      second = codes.issue('jip', NOW);
    }
    expect(codes.check('jip', first, NOW)).toBe('wrong');
    expect(codes.check('jip', second, NOW)).toBe('accepted');
  });

  it('are mailed with their validity and the web, and no link that signs in', () => {
    const mail = codeMail('012345', new URL('https://webarchi.example:5273'));
    expect(mail.subject).toBe('Your WebArchi sign-in code');
    expect(mail.text).toContain('012345');
    expect(mail.text).toContain('valid for 10 minutes and for one sign-in');
    expect(mail.text).toContain('https://webarchi.example:5273/');
    expect(mail.text).not.toContain('012345/');
    expect(codeMail('012345', undefined).text).not.toContain('Sign in at');
  });
});

describe('the limits on code requests', () => {
  it('let a number of requests through per key in the window, then tell the wait', () => {
    const limiter = createRequestLimiter(3, 900);
    for (let request = 0; request < 3; request++) {
      expect(limiter.take('jip@example.org', NOW + request)).toBe(0);
    }
    expect(limiter.take('jip@example.org', NOW + 10)).toBe(890);
    expect(limiter.take('noor@example.org', NOW + 10)).toBe(0);
    expect(limiter.take('jip@example.org', NOW + 900)).toBe(0);
  });
});

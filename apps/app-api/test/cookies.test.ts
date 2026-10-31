import { describe, expect, it } from 'vitest';

import {
  clearedSessionCookie,
  readCookie,
  sessionCookie,
  sessionCookieName,
} from '../src/access/cookies.ts';

describe('the session cookie', () => {
  it('is read from a Cookie header among others', () => {
    expect(readCookie('a=1; webarchi_session_smoke=v1.x.y;b=2', 'webarchi_session_smoke')).toBe(
      'v1.x.y',
    );
    expect(readCookie('webarchi_session_smoke=v1.x.y', 'webarchi_session_preview')).toBeUndefined();
    expect(readCookie(undefined, 'webarchi_session_smoke')).toBeUndefined();
    expect(readCookie('junk; =x', 'webarchi_session_smoke')).toBeUndefined();
  });

  it('is written HttpOnly, SameSite=Strict, on /api, Secure unless asked otherwise', () => {
    const settings = { name: sessionCookieName('smoke'), secure: true };
    expect(sessionCookie(settings, 'v1.x.y', 600)).toBe(
      'webarchi_session_smoke=v1.x.y; Path=/api; HttpOnly; SameSite=Strict; Max-Age=600; Secure',
    );
    expect(sessionCookie({ ...settings, secure: false }, 'v1.x.y', 600)).not.toContain('Secure');
    expect(clearedSessionCookie(settings)).toBe(
      'webarchi_session_smoke=; Path=/api; HttpOnly; SameSite=Strict; Max-Age=0; Secure',
    );
  });

  it('carries the stack in its name', () => {
    expect(sessionCookieName('preview')).toBe('webarchi_session_preview');
    expect(sessionCookieName('My Dev')).toBe('webarchi_session_my_dev');
  });
});

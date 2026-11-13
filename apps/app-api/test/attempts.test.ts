// The sign-ins by identities that no user holds (iteration 20b): kept for an hour, at most a
// hundred, the latest first, replaced by a new try of the same identity, and taken away once
// linked.

import { describe, expect, it } from 'vitest';

import { ATTEMPTS_KEPT, ATTEMPT_TTL_SECONDS, createAttemptStore } from '../src/access/attempts.ts';

const attempt = (subject: string) => ({ issuer: 'https://issuer.example', subject });

describe('peeking at an attempt', () => {
  it('answers the attempt kept without taking it, and none once its time has passed', () => {
    const store = createAttemptStore({ ttlSeconds: 10 });
    store.record({ issuer: 'https://p.example', subject: 'sub-1', email: 'a@example.org' }, 1000);
    expect(store.peek('https://p.example', 'sub-1', 1005)).toMatchObject({
      email: 'a@example.org',
    });
    expect(store.peek('https://p.example', 'sub-1', 1005)).toBeDefined();
    expect(store.peek('https://p.example', 'sub-2', 1005)).toBeUndefined();
    expect(store.take('https://p.example', 'sub-1')).toBeDefined();
    expect(store.peek('https://p.example', 'sub-1', 1005)).toBeUndefined();
    // Expired: a screen kept open past the hour vouches for nothing.
    store.record({ issuer: 'https://p.example', subject: 'sub-3', emailVerified: true }, 1000);
    expect(store.peek('https://p.example', 'sub-3', 1010)).toBeUndefined();
  });
});

describe('the attempts of unknown identities', () => {
  it('keeps the latest first, replaces a repeated one, and takes one away', () => {
    const store = createAttemptStore();
    store.record({ ...attempt('a'), email: 'a@example.org', name: 'A' }, 100);
    store.record(attempt('b'), 200);
    store.record({ ...attempt('a'), emailVerified: true }, 300);
    expect(store.list(300).map((each) => [each.subject, each.at])).toEqual([
      ['a', 300],
      ['b', 200],
    ]);
    expect(store.list(300)[0]).toEqual({ ...attempt('a'), emailVerified: true, at: 300 });
    expect(store.take('https://issuer.example', 'b')?.subject).toBe('b');
    expect(store.take('https://issuer.example', 'b')).toBeUndefined();
    expect(store.list(300).map((each) => each.subject)).toEqual(['a']);
  });

  it('forgets what is older than an hour, and keeps a hundred at most', () => {
    const store = createAttemptStore();
    store.record(attempt('old'), 0);
    expect(store.list(ATTEMPT_TTL_SECONDS - 1)).toHaveLength(1);
    expect(store.list(ATTEMPT_TTL_SECONDS)).toHaveLength(0);
    for (let index = 0; index < ATTEMPTS_KEPT + 5; index += 1) {
      store.record(attempt(`s${String(index)}`), 1000 + index);
    }
    const kept = store.list(2000);
    expect(kept).toHaveLength(ATTEMPTS_KEPT);
    expect(kept.some((each) => each.subject === 's0')).toBe(false);
    expect(kept[0]?.subject).toBe(`s${String(ATTEMPTS_KEPT + 4)}`);
  });
});

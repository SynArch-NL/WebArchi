import { describe, expect, it } from 'vitest';

import {
  LOGIN_FAILURES_PER_ADDRESS,
  LOGIN_FAILURES_PER_EMAIL,
  LOGIN_IN_FLIGHT_RETRY_SECONDS,
  LOGIN_RETRY_AFTER_SECONDS,
  LOGIN_WINDOW_SECONDS,
  createFailureCount,
  createLoginLimiter,
} from '../src/access/rate-limit.ts';

const NOW = 1_800_000_000;

describe('the login limiter', () => {
  it('refuses an address for a minute after five failures in fifteen minutes, and forgets older ones', () => {
    const limiter = createLoginLimiter();
    for (let attempt = 0; attempt < LOGIN_FAILURES_PER_EMAIL - 1; attempt++) {
      limiter.failed('Kim', '192.0.2.1', NOW + attempt);
    }
    expect(limiter.retryAfter('kim', '192.0.2.1', NOW + 10)).toBe(0);
    limiter.failed('KIM', '192.0.2.1', NOW + 10);
    expect(limiter.retryAfter('kim', '192.0.2.2', NOW + 10)).toBe(LOGIN_RETRY_AFTER_SECONDS);
    expect(limiter.retryAfter('kim', '192.0.2.2', NOW + 10 + LOGIN_RETRY_AFTER_SECONDS)).toBe(0);
    // Four failures spread beyond the window never add up to five.
    const slow = createLoginLimiter();
    for (let attempt = 0; attempt < LOGIN_FAILURES_PER_EMAIL + 2; attempt++) {
      slow.failed('ann', '192.0.2.1', NOW + attempt * (LOGIN_WINDOW_SECONDS / 2));
    }
    expect(slow.retryAfter('ann', '192.0.2.1', NOW + 10 * LOGIN_WINDOW_SECONDS)).toBe(0);
  });

  it('counts unknown addresses too, and a success clears the address but not the client address', () => {
    const limiter = createLoginLimiter();
    for (let attempt = 0; attempt < LOGIN_FAILURES_PER_EMAIL; attempt++) {
      limiter.failed('nobody', '192.0.2.1', NOW);
    }
    expect(limiter.retryAfter('nobody', '192.0.2.9', NOW)).toBe(LOGIN_RETRY_AFTER_SECONDS);
    limiter.succeeded('nobody', '192.0.2.1');
    expect(limiter.retryAfter('nobody', '192.0.2.9', NOW)).toBe(0);
    expect(limiter.retryAfter('other', '192.0.2.1', NOW)).toBe(0);
  });

  it('refuses an address only after fifty failures, so typos of one colleague lock nobody else out', () => {
    const limiter = createLoginLimiter();
    for (let attempt = 0; attempt < LOGIN_FAILURES_PER_ADDRESS - 1; attempt++) {
      limiter.failed(`user${String(attempt)}`, '192.0.2.1', NOW);
    }
    expect(limiter.retryAfter('fresh', '192.0.2.1', NOW)).toBe(0);
    limiter.failed('last', '192.0.2.1', NOW);
    expect(limiter.retryAfter('fresh', '192.0.2.1', NOW)).toBe(LOGIN_RETRY_AFTER_SECONDS);
    expect(limiter.retryAfter('fresh', '192.0.2.2', NOW)).toBe(0);
  });
});

describe('the attempts under way (the review of pull request B)', () => {
  it('count towards the limit until they end, so that parallel attempts never exceed it', () => {
    const limiter = createLoginLimiter();
    for (let attempt = 0; attempt < LOGIN_FAILURES_PER_EMAIL; attempt++) {
      expect(limiter.begin('kim', '192.0.2.1', NOW)).toBe(0);
    }
    // The sixth waits for one of the five to end; another address is not held up.
    expect(limiter.begin('kim', '192.0.2.1', NOW)).toBe(LOGIN_IN_FLIGHT_RETRY_SECONDS);
    expect(limiter.begin('ann', '192.0.2.1', NOW)).toBe(0);
    limiter.release('kim', '192.0.2.1');
    expect(limiter.begin('kim', '192.0.2.1', NOW)).toBe(0);
    // Four fail and one succeeds: the failures count, the success clears the address.
    for (let attempt = 0; attempt < 4; attempt++) {
      limiter.failed('kim', '192.0.2.1', NOW + 1);
    }
    expect(limiter.begin('kim', '192.0.2.1', NOW + 1)).toBe(LOGIN_IN_FLIGHT_RETRY_SECONDS);
    limiter.succeeded('kim', '192.0.2.1');
    expect(limiter.begin('kim', '192.0.2.1', NOW + 1)).toBe(0);
    // The address counts every attempt under way too.
    const address = createLoginLimiter();
    for (let attempt = 0; attempt < LOGIN_FAILURES_PER_ADDRESS; attempt++) {
      expect(address.begin(`user${String(attempt)}`, '192.0.2.9', NOW)).toBe(0);
    }
    expect(address.begin('one-more', '192.0.2.9', NOW)).toBe(LOGIN_IN_FLIGHT_RETRY_SECONDS);
    expect(address.begin('one-more', '192.0.2.10', NOW)).toBe(0);
  });
});

describe('a count of failures (#297)', () => {
  it('tells when a key reaches the limit in the window, while the failures are in it unless a success forgets them, and forgets older ones', () => {
    const count = createFailureCount(3, LOGIN_WINDOW_SECONDS);
    expect(count.failed('user-1', NOW)).toBe(false);
    expect(count.failed('user-1', NOW + 1)).toBe(false);
    expect(count.failed('user-2', NOW + 1)).toBe(false);
    expect(count.failed('user-1', NOW + 2)).toBe(true);
    // Still at the limit while the failures are in the window, so that a step that failed is
    // taken again at the next failure.
    expect(count.failed('user-1', NOW + 3)).toBe(true);
    count.succeeded('user-1');
    expect(count.failed('user-1', NOW + 4)).toBe(false);
    // Failures beyond the window no longer count.
    expect(count.failed('user-2', NOW + 1 + LOGIN_WINDOW_SECONDS)).toBe(false);
    expect(count.failed('user-2', NOW + 2 + LOGIN_WINDOW_SECONDS)).toBe(false);
    expect(count.failed('user-2', NOW + 3 + LOGIN_WINDOW_SECONDS)).toBe(true);
  });

  it('no longer counts a failure exactly the window old (the review of pull request #341)', () => {
    const count = createFailureCount(3, LOGIN_WINDOW_SECONDS);
    expect(count.failed('edge', NOW)).toBe(false);
    expect(count.failed('edge', NOW + 1)).toBe(false);
    expect(count.failed('edge', NOW + LOGIN_WINDOW_SECONDS)).toBe(false);
    expect(count.failed('edge', NOW + LOGIN_WINDOW_SECONDS)).toBe(true);
  });

  it('counts the attempts under way until they end, and refuses beyond the limit (the review of pull request #341)', () => {
    const count = createFailureCount(3, LOGIN_WINDOW_SECONDS);
    expect(count.failed('user', NOW)).toBe(false);
    expect(count.begin('user', NOW + 1)).toBe(0);
    expect(count.begin('user', NOW + 1)).toBe(0);
    // One failure and two attempts under way fill the limit of three.
    expect(count.begin('user', NOW + 1)).toBe(LOGIN_IN_FLIGHT_RETRY_SECONDS);
    expect(count.begin('other', NOW + 1)).toBe(0);
    count.release('user');
    expect(count.begin('user', NOW + 2)).toBe(0);
    expect(count.failed('user', NOW + 3)).toBe(false);
    expect(count.begin('user', NOW + 3)).toBe(LOGIN_IN_FLIGHT_RETRY_SECONDS);
    expect(count.failed('user', NOW + 4)).toBe(true);
    // The failures alone at the limit: refused until the oldest leaves the window.
    expect(count.begin('user', NOW + 5)).toBe(LOGIN_WINDOW_SECONDS - 5);
    expect(count.begin('user', NOW + LOGIN_WINDOW_SECONDS)).toBe(0);
    // A success ends its attempt and forgets the failures.
    count.succeeded('user');
    for (let attempt = 0; attempt < 3; attempt++) {
      expect(count.begin('user', NOW + LOGIN_WINDOW_SECONDS)).toBe(0);
    }
    expect(count.begin('user', NOW + LOGIN_WINDOW_SECONDS)).toBe(LOGIN_IN_FLIGHT_RETRY_SECONDS);
  });
});

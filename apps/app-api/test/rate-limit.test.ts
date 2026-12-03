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
      limiter.failed('Jip', '10.0.0.1', NOW + attempt);
    }
    expect(limiter.retryAfter('jip', '10.0.0.1', NOW + 10)).toBe(0);
    limiter.failed('JIP', '10.0.0.1', NOW + 10);
    expect(limiter.retryAfter('jip', '10.0.0.2', NOW + 10)).toBe(LOGIN_RETRY_AFTER_SECONDS);
    expect(limiter.retryAfter('jip', '10.0.0.2', NOW + 10 + LOGIN_RETRY_AFTER_SECONDS)).toBe(0);
    // Four failures spread beyond the window never add up to five.
    const slow = createLoginLimiter();
    for (let attempt = 0; attempt < LOGIN_FAILURES_PER_EMAIL + 2; attempt++) {
      slow.failed('ann', '10.0.0.1', NOW + attempt * (LOGIN_WINDOW_SECONDS / 2));
    }
    expect(slow.retryAfter('ann', '10.0.0.1', NOW + 10 * LOGIN_WINDOW_SECONDS)).toBe(0);
  });

  it('counts unknown addresses too, and a success clears the address but not the client address', () => {
    const limiter = createLoginLimiter();
    for (let attempt = 0; attempt < LOGIN_FAILURES_PER_EMAIL; attempt++) {
      limiter.failed('nobody', '10.0.0.1', NOW);
    }
    expect(limiter.retryAfter('nobody', '10.0.0.9', NOW)).toBe(LOGIN_RETRY_AFTER_SECONDS);
    limiter.succeeded('nobody', '10.0.0.1');
    expect(limiter.retryAfter('nobody', '10.0.0.9', NOW)).toBe(0);
    expect(limiter.retryAfter('other', '10.0.0.1', NOW)).toBe(0);
  });

  it('refuses an address only after fifty failures, so typos of one colleague lock nobody else out', () => {
    const limiter = createLoginLimiter();
    for (let attempt = 0; attempt < LOGIN_FAILURES_PER_ADDRESS - 1; attempt++) {
      limiter.failed(`user${String(attempt)}`, '10.0.0.1', NOW);
    }
    expect(limiter.retryAfter('fresh', '10.0.0.1', NOW)).toBe(0);
    limiter.failed('last', '10.0.0.1', NOW);
    expect(limiter.retryAfter('fresh', '10.0.0.1', NOW)).toBe(LOGIN_RETRY_AFTER_SECONDS);
    expect(limiter.retryAfter('fresh', '10.0.0.2', NOW)).toBe(0);
  });
});

describe('the attempts under way (the review of pull request B)', () => {
  it('count towards the limit until they end, so that parallel attempts never exceed it', () => {
    const limiter = createLoginLimiter();
    for (let attempt = 0; attempt < LOGIN_FAILURES_PER_EMAIL; attempt++) {
      expect(limiter.begin('jip', '10.0.0.1', NOW)).toBe(0);
    }
    // The sixth waits for one of the five to end; another address is not held up.
    expect(limiter.begin('jip', '10.0.0.1', NOW)).toBe(LOGIN_IN_FLIGHT_RETRY_SECONDS);
    expect(limiter.begin('ann', '10.0.0.1', NOW)).toBe(0);
    limiter.release('jip', '10.0.0.1');
    expect(limiter.begin('jip', '10.0.0.1', NOW)).toBe(0);
    // Four fail and one succeeds: the failures count, the success clears the address.
    for (let attempt = 0; attempt < 4; attempt++) {
      limiter.failed('jip', '10.0.0.1', NOW + 1);
    }
    expect(limiter.begin('jip', '10.0.0.1', NOW + 1)).toBe(LOGIN_IN_FLIGHT_RETRY_SECONDS);
    limiter.succeeded('jip', '10.0.0.1');
    expect(limiter.begin('jip', '10.0.0.1', NOW + 1)).toBe(0);
    // The address counts every attempt under way too.
    const address = createLoginLimiter();
    for (let attempt = 0; attempt < LOGIN_FAILURES_PER_ADDRESS; attempt++) {
      expect(address.begin(`user${String(attempt)}`, '10.0.0.9', NOW)).toBe(0);
    }
    expect(address.begin('one-more', '10.0.0.9', NOW)).toBe(LOGIN_IN_FLIGHT_RETRY_SECONDS);
    expect(address.begin('one-more', '10.0.0.10', NOW)).toBe(0);
  });
});

describe('a count of failures (#297)', () => {
  it('tells when a key reaches the limit in the window, until it is cleared, and forgets older ones', () => {
    const count = createFailureCount(3, LOGIN_WINDOW_SECONDS);
    expect(count.failed('user-1', NOW)).toBe(false);
    expect(count.failed('user-1', NOW + 1)).toBe(false);
    expect(count.failed('user-2', NOW + 1)).toBe(false);
    expect(count.failed('user-1', NOW + 2)).toBe(true);
    // Still at the limit until it is cleared, so that a step that failed is taken again.
    expect(count.failed('user-1', NOW + 3)).toBe(true);
    count.clear('user-1');
    expect(count.failed('user-1', NOW + 4)).toBe(false);
    // Failures beyond the window no longer count.
    expect(count.failed('user-2', NOW + 1 + LOGIN_WINDOW_SECONDS)).toBe(false);
    expect(count.failed('user-2', NOW + 2 + LOGIN_WINDOW_SECONDS)).toBe(false);
    expect(count.failed('user-2', NOW + 3 + LOGIN_WINDOW_SECONDS)).toBe(true);
  });
});

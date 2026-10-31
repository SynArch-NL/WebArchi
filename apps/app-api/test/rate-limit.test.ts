import { describe, expect, it } from 'vitest';

import {
  LOGIN_FAILURES_PER_ADDRESS,
  LOGIN_FAILURES_PER_USERNAME,
  LOGIN_IN_FLIGHT_RETRY_SECONDS,
  LOGIN_RETRY_AFTER_SECONDS,
  LOGIN_WINDOW_SECONDS,
  createLoginLimiter,
} from '../src/access/rate-limit.ts';

const NOW = 1_800_000_000;

describe('the login limiter', () => {
  it('refuses a username for a minute after five failures in fifteen minutes, and forgets older ones', () => {
    const limiter = createLoginLimiter();
    for (let attempt = 0; attempt < LOGIN_FAILURES_PER_USERNAME - 1; attempt++) {
      limiter.failed('Jip', '10.0.0.1', NOW + attempt);
    }
    expect(limiter.retryAfter('jip', '10.0.0.1', NOW + 10)).toBe(0);
    limiter.failed('JIP', '10.0.0.1', NOW + 10);
    expect(limiter.retryAfter('jip', '10.0.0.2', NOW + 10)).toBe(LOGIN_RETRY_AFTER_SECONDS);
    expect(limiter.retryAfter('jip', '10.0.0.2', NOW + 10 + LOGIN_RETRY_AFTER_SECONDS)).toBe(0);
    // Four failures spread beyond the window never add up to five.
    const slow = createLoginLimiter();
    for (let attempt = 0; attempt < LOGIN_FAILURES_PER_USERNAME + 2; attempt++) {
      slow.failed('ann', '10.0.0.1', NOW + attempt * (LOGIN_WINDOW_SECONDS / 2));
    }
    expect(slow.retryAfter('ann', '10.0.0.1', NOW + 10 * LOGIN_WINDOW_SECONDS)).toBe(0);
  });

  it('counts unknown usernames too, and a success clears the username but not the address', () => {
    const limiter = createLoginLimiter();
    for (let attempt = 0; attempt < LOGIN_FAILURES_PER_USERNAME; attempt++) {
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
    for (let attempt = 0; attempt < LOGIN_FAILURES_PER_USERNAME; attempt++) {
      expect(limiter.begin('jip', '10.0.0.1', NOW)).toBe(0);
    }
    // The sixth waits for one of the five to end; another username is not held up.
    expect(limiter.begin('jip', '10.0.0.1', NOW)).toBe(LOGIN_IN_FLIGHT_RETRY_SECONDS);
    expect(limiter.begin('ann', '10.0.0.1', NOW)).toBe(0);
    limiter.release('jip', '10.0.0.1');
    expect(limiter.begin('jip', '10.0.0.1', NOW)).toBe(0);
    // Four fail and one succeeds: the failures count, the success clears the username.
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

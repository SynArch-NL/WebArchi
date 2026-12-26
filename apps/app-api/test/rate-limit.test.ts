// The limits on signing in (ADR-0017; #296): the count that all of them are, the failed attempts
// per pair of address and client under a ceiling per client and per address, the wrong codes of a
// client per day, and the count of the wrong current passwords of a user (#297). The limits on
// code requests are in codes.test.ts.

import { describe, expect, it, vi } from 'vitest';

import { CODE_TRIES, CODE_TRIES_PER_CLIENT } from '../src/access/codes.ts';
import {
  ADDRESS_PLACES,
  CODE_REQUEST_LIMITS,
  FAILURE_LIMITS,
  KEYS_KEPT,
  SESSIONS_END_LIMIT,
  UNDER_WAY_RETRY_SECONDS,
  VERIFICATION_MAIL_LIMITS,
  addressPlace,
  createFailureCount,
  createSignInLimiter,
  createWindowCount,
  duringAttempt,
  limitText,
  type SignInAttempt,
  type SignInLimiter,
} from '../src/access/rate-limit.ts';

const NOW = 1_800_000_000;
const MINUTE = 60;
const QUARTER = 15 * MINUTE;
const DAY = 24 * 60 * MINUTE;

const signIn = (address: string, client: string): SignInAttempt => ({
  address,
  client,
  by: 'password',
});
const code = (address: string, client: string): SignInAttempt => ({ address, client, by: 'code' });

/** An attempt that fails when the limits let it through; whether they did. */
function fails(limiter: SignInLimiter, attempt: SignInAttempt, at: number): boolean {
  if (limiter.begin(attempt, at) > 0) {
    return false;
  }
  limiter.failed(attempt, at);
  return true;
}

/** The seconds that an attempt would wait, without making it. */
function waitOf(limiter: SignInLimiter, attempt: SignInAttempt, at: number): number {
  const wait = limiter.begin(attempt, at);
  if (wait === 0) {
    limiter.release(attempt);
  }
  return wait;
}

describe('a count in a window', () => {
  it('waits at the limit until the oldest leaves the window, and then fits one more', () => {
    const count = createWindowCount({ times: 3, seconds: 60 });
    expect(count.add('a', NOW)).toBe(false);
    expect(count.add('a', NOW + 10)).toBe(false);
    expect(count.wait('a', NOW + 10)).toBe(0);
    expect(count.add('a', NOW + 20)).toBe(true);
    expect(count.wait('a', NOW + 20)).toBe(40);
    expect(count.wait('b', NOW + 20)).toBe(0);
    expect(count.wait('a', NOW + 59)).toBe(1);
    expect(count.wait('a', NOW + 60)).toBe(0);
    // The two others are still counted: one more, and the next waits for the second of them.
    count.add('a', NOW + 60);
    expect(count.wait('a', NOW + 60)).toBe(10);
  });

  it('keeps no key without a count or an attempt under way', () => {
    const count = createWindowCount({ times: 3, seconds: 60 });
    count.begin('released', NOW);
    count.end('released');
    count.begin('forgiven', NOW);
    count.add('forgiven', NOW);
    count.end('forgiven');
    count.forget('forgiven');
    expect(count.size).toBe(0);
    // One whose window has passed goes when another key is counted.
    count.add('old', NOW);
    count.add('older-than-a-window', NOW + 1);
    count.add('new', NOW + 61);
    expect(count.size).toBe(1);
  });

  it('keeps a limited number of keys, however many are counted, and forgets the one counted longest ago', () => {
    const count = createWindowCount({ times: 2, seconds: DAY }, 3);
    count.add('first', NOW);
    count.add('second', NOW);
    count.begin('under way', NOW);
    // Counted again, the first key is no longer the oldest.
    count.add('first', NOW + 1);
    count.add('fourth', NOW + 2);
    expect(count.size).toBe(3);
    expect(count.wait('first', NOW + 2)).toBeGreaterThan(0);
    // The attempt under way is older now, and stays: it is ended by its own request.
    count.add('fifth', NOW + 3);
    count.add('sixth', NOW + 3);
    expect(count.size).toBe(3);
    expect(count.wait('first', NOW + 3)).toBe(0);
    count.add('under way', NOW + 3);
    expect(count.wait('under way', NOW + 3)).toBe(UNDER_WAY_RETRY_SECONDS);
  });

  it('keeps ten thousand keys by default', () => {
    const count = createWindowCount({ times: 1, seconds: DAY });
    for (let key = 0; key < KEYS_KEPT + 500; key++) {
      count.add(`pair ${String(key)}`, NOW);
    }
    expect(KEYS_KEPT).toBe(10_000);
    expect(count.size).toBe(KEYS_KEPT);
  });

  it('is told in words by its limit', () => {
    expect(limitText({ times: 5, seconds: MINUTE })).toBe('5 in a minute');
    expect(limitText({ times: 20, seconds: QUARTER })).toBe('20 in 15 minutes');
    expect(limitText({ times: 10, seconds: DAY })).toBe('10 in a day');
  });
});

describe('the place of an address in the counts over every client (#296)', () => {
  it('is one of 65,536, the same for the address in any case, and another for nearly every other one', () => {
    expect(ADDRESS_PLACES).toBe(65_536);
    expect(addressPlace(' Kim@Example.org ')).toBe(addressPlace('kim@example.org'));
    const places = new Set<number>();
    for (let address = 0; address < 20_000; address++) {
      places.add(Number(addressPlace(`user-${String(address)}@example.org`)));
    }
    expect(Math.min(...places)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...places)).toBeLessThan(ADDRESS_PLACES);
    // Spread evenly, 20,000 addresses take 17,235 places, give or take some 40.
    expect(places.size).toBeGreaterThan(16_900);
  });

  it('is chosen by a key of the process, so that nobody outside can work out which addresses share one', async () => {
    const addresses = Array.from({ length: 8 }, (_, number) => `user-${String(number)}`);
    vi.resetModules();
    const another = await import('../src/access/rate-limit.ts');
    expect(addresses.map(another.addressPlace)).not.toEqual(addresses.map(addressPlace));
  });
});

describe('the limits on failed attempts (#296)', () => {
  it('have the numbers of ADR-0017, as those on the requests and the mails have', () => {
    expect(FAILURE_LIMITS).toEqual({
      pairPerMinute: { times: 5, seconds: MINUTE },
      pair: { times: 20, seconds: QUARTER },
      client: { times: 50, seconds: QUARTER },
      address: { times: 100, seconds: QUARTER },
      clientCodesPerDay: { times: 100, seconds: DAY },
    });
    expect(CODE_REQUEST_LIMITS).toEqual({
      client: { times: 20, seconds: QUARTER },
      pair: { times: 3, seconds: QUARTER },
      pairPerDay: { times: 10, seconds: DAY },
      addressPerDay: { times: 50, seconds: DAY },
    });
    expect(VERIFICATION_MAIL_LIMITS).toEqual({
      address: { times: 3, seconds: QUARTER },
      addressPerDay: { times: 10, seconds: DAY },
    });
    expect(SESSIONS_END_LIMIT).toEqual({ times: 5, seconds: QUARTER });
  });

  it('refuse a pair for the rest of the minute after five failures in it, in any case of the address', () => {
    const limiter = createSignInLimiter();
    for (let attempt = 0; attempt < 5; attempt++) {
      expect(fails(limiter, signIn('Kim@Example.org', '192.0.2.1'), NOW + attempt)).toBe(true);
    }
    expect(waitOf(limiter, signIn('kim@example.org', '192.0.2.1'), NOW + 10)).toBe(50);
    // Neither another client at the address nor another address of the client waits.
    expect(waitOf(limiter, signIn('kim@example.org', '192.0.2.2'), NOW + 10)).toBe(0);
    expect(waitOf(limiter, signIn('ann@example.org', '192.0.2.1'), NOW + 10)).toBe(0);
    expect(waitOf(limiter, signIn('kim@example.org', '192.0.2.1'), NOW + 60)).toBe(0);
  });

  it('let a pair fail twenty times in fifteen minutes, however it spreads them', () => {
    const limiter = createSignInLimiter();
    const attempt = signIn('kim@example.org', '192.0.2.1');
    let failed = 0;
    for (let at = NOW; at < NOW + QUARTER; at++) {
      failed += fails(limiter, attempt, at) ? 1 : 0;
    }
    expect(failed).toBe(FAILURE_LIMITS.pair.times);
    // Until the first of them leaves the window.
    expect(waitOf(limiter, attempt, NOW + QUARTER - 1)).toBe(1);
    expect(waitOf(limiter, attempt, NOW + QUARTER)).toBe(0);
  });

  it('never let one client make an address refuse another, whatever it does for a day', () => {
    const limiter = createSignInLimiter();
    const stranger = signIn('kim@example.org', '198.51.100.1');
    const user = signIn('kim@example.org', '192.0.2.1');
    let failed = 0;
    for (let at = NOW; at < NOW + DAY; at++) {
      failed += fails(limiter, stranger, at) ? 1 : 0;
      if (waitOf(limiter, user, at) > 0) {
        throw new Error(`the user waits after ${String(at - NOW)} s`);
      }
    }
    // Twenty in each of the ninety-six quarters of an hour.
    expect(failed).toBe(96 * FAILURE_LIMITS.pair.times);
  });

  it('refuse an address to everyone at a hundred failures in fifteen minutes, which takes five clients', () => {
    const limiter = createSignInLimiter();
    const attack = (clients: number, from: number) => {
      for (let at = from; at < from + 5 * MINUTE; at++) {
        for (let client = 0; client < clients; client++) {
          fails(limiter, signIn('kim@example.org', `198.51.100.${String(client)}`), at);
        }
      }
      return from + 5 * MINUTE;
    };
    const after = attack(4, NOW);
    expect(waitOf(limiter, signIn('kim@example.org', '192.0.2.1'), after)).toBe(0);
    const later = after + QUARTER;
    const end = attack(5, later);
    expect(waitOf(limiter, signIn('kim@example.org', '192.0.2.1'), end)).toBe(
      later + QUARTER - end,
    );
    expect(waitOf(limiter, signIn('ann@example.org', '192.0.2.1'), end)).toBe(0);
  });

  it('keep the hundred of an address counted, however many other addresses fail after them', () => {
    const limiter = createSignInLimiter();
    for (let failure = 0; failure < FAILURE_LIMITS.address.times; failure++) {
      const client = `198.51.100.${String(Math.floor(failure / 5))}`;
      expect(fails(limiter, signIn('kim@example.org', client), NOW)).toBe(true);
    }
    let others = 0;
    for (let client = 0; client < 400; client++) {
      for (let attempt = 0; attempt < FAILURE_LIMITS.client.times; attempt++) {
        const address = `nobody-${String(client)}-${String(attempt)}@example.org`;
        const by = signIn(address, `2001:db8:${client.toString(16)}::/48`);
        others += fails(limiter, by, NOW + 1) ? 1 : 0;
      }
    }
    // Twenty thousand, but for the few that share the place of the full one.
    expect(others).toBeGreaterThan(19_900);
    expect(waitOf(limiter, signIn('kim@example.org', '192.0.2.1'), NOW + 1)).toBe(QUARTER - 1);
  });

  it('tell the longest wait of the limits that refuse, so that the attempt after it is let through', () => {
    const limiter = createSignInLimiter();
    const client = '198.51.100.1';
    // A hundred wrong codes in the day, the last five of them at one address within the minute.
    for (const [quarter, codes] of [50, 45, 5].entries()) {
      for (let entry = 0; entry < codes; entry++) {
        const address = `user${String(quarter)}-${String(Math.floor(entry / 5))}`;
        expect(fails(limiter, code(address, client), NOW + quarter * QUARTER)).toBe(true);
      }
    }
    const at = NOW + 2 * QUARTER;
    expect(waitOf(limiter, signIn('user2-0', client), at)).toBe(MINUTE);
    expect(waitOf(limiter, code('user2-0', client), at)).toBe(DAY - 2 * QUARTER);
    expect(waitOf(limiter, code('user2-0', client), NOW + DAY)).toBe(0);
  });

  it('refuse a client at every address after fifty failures in fifteen minutes', () => {
    const limiter = createSignInLimiter();
    for (let attempt = 0; attempt < 50; attempt++) {
      expect(fails(limiter, signIn(`user${String(attempt)}`, '192.0.2.1'), NOW)).toBe(true);
    }
    expect(waitOf(limiter, signIn('fresh', '192.0.2.1'), NOW + MINUTE)).toBe(QUARTER - MINUTE);
    expect(waitOf(limiter, signIn('fresh', '192.0.2.2'), NOW + MINUTE)).toBe(0);
  });

  it("refuse a client's codes after a hundred wrong ones in a day, which no pause and no sign-in forgets", () => {
    const limiter = createSignInLimiter();
    const client = '198.51.100.1';
    let failed = 0;
    // Five at an address, two addresses in fifteen minutes: within every other limit.
    for (let at = NOW; at < NOW + DAY - 1; at += QUARTER) {
      for (let entry = 0; entry < 10; entry++) {
        const attempt = code(`user${String((at - NOW) / QUARTER)}-${String(entry % 2)}`, client);
        failed += fails(limiter, attempt, at) ? 1 : 0;
      }
      // An account of the client's own takes its password, and its code while codes are taken.
      const own = [signIn('own@example.org', client)];
      if (failed < FAILURE_LIMITS.clientCodesPerDay.times) {
        own.push(code('own@example.org', client));
      }
      for (const attempt of own) {
        expect(limiter.begin(attempt, at)).toBe(0);
        limiter.succeeded(attempt);
      }
    }
    expect(failed).toBe(FAILURE_LIMITS.clientCodesPerDay.times);
    expect(waitOf(limiter, code('fresh', client), NOW + DAY - 1)).toBe(1);
    // Its passwords and the codes of another client go on.
    expect(waitOf(limiter, signIn('fresh', client), NOW + DAY - 1)).toBe(0);
    expect(waitOf(limiter, code('fresh', '192.0.2.1'), NOW + DAY - 1)).toBe(0);
    expect(waitOf(limiter, code('fresh', client), NOW + DAY)).toBe(0);
  });

  it('do not count wrong passwords as wrong codes', () => {
    const limiter = createSignInLimiter();
    let failed = 0;
    for (let at = NOW; failed < FAILURE_LIMITS.clientCodesPerDay.times; at += QUARTER) {
      for (let attempt = 0; attempt < 50; attempt++) {
        failed += fails(limiter, signIn(`user${String(attempt)}`, '192.0.2.1'), at) ? 1 : 0;
      }
    }
    expect(waitOf(limiter, code('kim', '192.0.2.1'), NOW + 2 * QUARTER)).toBe(0);
  });

  it("forget the pair's failures at a success, and not the client's or the address's", () => {
    const limiter = createSignInLimiter();
    const user = signIn('kim', '192.0.2.1');
    // Five clients bring the address to ninety-five failures, and the user's typos to ninety-nine.
    for (let client = 0; client < 5; client++) {
      const failures = client < 4 ? 20 : 15;
      for (let attempt = 0; attempt < failures; attempt++) {
        const at = NOW + Math.floor(attempt / 5) * MINUTE;
        expect(fails(limiter, signIn('kim', `198.51.100.${String(client)}`), at)).toBe(true);
      }
    }
    const at = NOW + 4 * MINUTE;
    for (let attempt = 0; attempt < 4; attempt++) {
      expect(fails(limiter, user, at)).toBe(true);
    }
    expect(limiter.begin(user, at)).toBe(0);
    limiter.succeeded(user);
    // The pair begins anew, and the hundredth failure of the address refuses it all the same.
    expect(fails(limiter, user, at)).toBe(true);
    expect(waitOf(limiter, user, at)).toBeGreaterThan(MINUTE);
  });

  it("forget the pair's failures of the fifteen minutes too, so that typos before every success never refuse", () => {
    const limiter = createSignInLimiter();
    const user = signIn('kim', '192.0.2.1');
    // Three typos and a success in every minute: thirty failures of the pair within its longer
    // window, of which it may have twenty.
    for (let round = 0; round < 10; round++) {
      const at = NOW + round * MINUTE;
      for (let attempt = 0; attempt < 3; attempt++) {
        expect(fails(limiter, user, at)).toBe(true);
      }
      expect(limiter.begin(user, at)).toBe(0);
      limiter.succeeded(user);
    }
  });

  it("forget none of the client's failures at a success, so that the fiftieth refuses it at every address", () => {
    const limiter = createSignInLimiter();
    const client = '198.51.100.1';
    for (let failure = 0; failure < FAILURE_LIMITS.client.times - 1; failure++) {
      const attempt = signIn(`user${String(Math.floor(failure / 5))}`, client);
      expect(fails(limiter, attempt, NOW)).toBe(true);
    }
    for (const own of [signIn('own@example.org', client), code('own@example.org', client)]) {
      expect(limiter.begin(own, NOW)).toBe(0);
      limiter.succeeded(own);
    }
    expect(fails(limiter, signIn('fresh', client), NOW)).toBe(true);
    expect(waitOf(limiter, signIn('own@example.org', client), NOW)).toBe(QUARTER);
    expect(waitOf(limiter, code('fresher', client), NOW)).toBe(QUARTER);
  });

  it('keep every ceiling over all clients at five times what one client may spend', () => {
    expect(FAILURE_LIMITS.address).toEqual({ times: 5 * FAILURE_LIMITS.pair.times, seconds: 900 });
    expect(CODE_REQUEST_LIMITS.addressPerDay).toEqual({
      times: 5 * CODE_REQUEST_LIMITS.pairPerDay.times,
      seconds: DAY,
    });
    expect(CODE_TRIES).toBe(5 * CODE_TRIES_PER_CLIENT);
  });
});

describe('the attempts under way (the review of pull request B)', () => {
  it('count towards the limits until they end, so that parallel attempts never exceed one', () => {
    const limiter = createSignInLimiter();
    const kim = signIn('kim', '192.0.2.1');
    for (let attempt = 0; attempt < 5; attempt++) {
      expect(limiter.begin(kim, NOW)).toBe(0);
    }
    // The sixth waits for one of the five to end; another address or client is not held up.
    expect(limiter.begin(kim, NOW)).toBe(UNDER_WAY_RETRY_SECONDS);
    expect(limiter.begin(signIn('ann', '192.0.2.1'), NOW)).toBe(0);
    expect(limiter.begin(signIn('kim', '192.0.2.2'), NOW)).toBe(0);
    limiter.release(kim);
    expect(limiter.begin(kim, NOW)).toBe(0);
    // Four fail, and the fifth is still under way: the pair is full until it ends.
    for (let attempt = 0; attempt < 4; attempt++) {
      limiter.failed(kim, NOW + 1);
    }
    expect(limiter.begin(kim, NOW + 1)).toBe(UNDER_WAY_RETRY_SECONDS);
    limiter.succeeded(kim);
    expect(limiter.begin(kim, NOW + 1)).toBe(0);
  });

  it('stay counted when another attempt of the pair succeeds', () => {
    const limiter = createSignInLimiter();
    const kim = signIn('kim', '192.0.2.1');
    for (let attempt = 0; attempt < 5; attempt++) {
      expect(limiter.begin(kim, NOW)).toBe(0);
    }
    limiter.succeeded(kim);
    expect(limiter.begin(kim, NOW)).toBe(0);
    expect(limiter.begin(kim, NOW)).toBe(UNDER_WAY_RETRY_SECONDS);
  });

  it('count for the client over every address, and for its codes of the day', () => {
    const limiter = createSignInLimiter();
    for (let attempt = 0; attempt < FAILURE_LIMITS.client.times; attempt++) {
      expect(limiter.begin(code(`user${String(attempt)}`, '192.0.2.9'), NOW)).toBe(0);
    }
    expect(limiter.begin(code('one-more', '192.0.2.9'), NOW)).toBe(UNDER_WAY_RETRY_SECONDS);
    expect(limiter.begin(code('one-more', '192.0.2.10'), NOW)).toBe(0);
    // Ninety-nine wrong codes of the day leave room for one under way.
    const daily = createSignInLimiter();
    for (let entry = 0; entry < 99; entry++) {
      const at = NOW + Math.floor(entry / 50) * QUARTER;
      expect(fails(daily, code(`user${String(entry)}`, '192.0.2.9'), at)).toBe(true);
    }
    const at = NOW + 2 * QUARTER;
    expect(daily.begin(code('kim', '192.0.2.9'), at)).toBe(0);
    expect(daily.begin(code('ann', '192.0.2.9'), at)).toBe(UNDER_WAY_RETRY_SECONDS);
    expect(daily.begin(signIn('ann', '192.0.2.9'), at)).toBe(0);
  });
});

describe('the work of an attempt (#296)', () => {
  const kim = signIn('kim', '192.0.2.1');
  /** Makes an attempt whose work is the one given, or throws what the limits or the work throw. */
  const make = (limiter: SignInLimiter, work: Parameters<typeof duringAttempt<string>>[3]) => {
    expect(limiter.begin(kim, NOW)).toBe(0);
    return duringAttempt(limiter, kim, NOW, work);
  };
  /** How many more attempts of the pair fit at once: five without a failure or one under way. */
  const fit = (limiter: SignInLimiter) => {
    let begun = 0;
    while (limiter.begin(kim, NOW) === 0) {
      begun += 1;
    }
    for (let attempt = 0; attempt < begun; attempt++) {
      limiter.release(kim);
    }
    return begun;
  };

  it('answers with it, and ends the attempt as it says', async () => {
    const limiter = createSignInLimiter();
    const failing = make(limiter, (end) => {
      end.failed();
      return Promise.resolve('wrong');
    });
    await expect(failing).resolves.toBe('wrong');
    expect(fit(limiter)).toBe(4);
    await make(limiter, (end) => {
      end.succeeded();
      return Promise.resolve('right');
    });
    expect(fit(limiter)).toBe(5);
  });

  it('counts the attempt as under way until it ends, and as nothing once it ended without a word', async () => {
    const limiter = createSignInLimiter();
    let during = -1;
    await make(limiter, () => {
      during = fit(limiter);
      return Promise.resolve('neither');
    });
    expect(during).toBe(4);
    expect(fit(limiter)).toBe(5);
    const broken = make(limiter, () => Promise.reject(new Error('no answer')));
    await expect(broken).rejects.toThrow('no answer');
    expect(fit(limiter)).toBe(5);
  });
});

describe('a count of failures (#297)', () => {
  const LIMIT = { times: 3, seconds: QUARTER };

  it('tells when a key reaches the limit in the window, while the failures are in it unless a success forgets them, and forgets older ones', () => {
    const count = createFailureCount(LIMIT);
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
    expect(count.failed('user-2', NOW + 1 + QUARTER)).toBe(false);
    expect(count.failed('user-2', NOW + 2 + QUARTER)).toBe(false);
    expect(count.failed('user-2', NOW + 3 + QUARTER)).toBe(true);
  });

  it('no longer counts a failure exactly the window old (the review of pull request #341)', () => {
    const count = createFailureCount(LIMIT);
    expect(count.failed('edge', NOW)).toBe(false);
    expect(count.failed('edge', NOW + 1)).toBe(false);
    expect(count.failed('edge', NOW + QUARTER)).toBe(false);
    expect(count.failed('edge', NOW + QUARTER)).toBe(true);
  });

  it('counts the attempts under way until they end, and refuses beyond the limit (the review of pull request #341)', () => {
    const count = createFailureCount(LIMIT);
    expect(count.failed('user', NOW)).toBe(false);
    expect(count.begin('user', NOW + 1)).toBe(0);
    expect(count.begin('user', NOW + 1)).toBe(0);
    // One failure and two attempts under way fill the limit of three.
    expect(count.begin('user', NOW + 1)).toBe(UNDER_WAY_RETRY_SECONDS);
    expect(count.begin('other', NOW + 1)).toBe(0);
    count.release('user');
    expect(count.begin('user', NOW + 2)).toBe(0);
    expect(count.failed('user', NOW + 3)).toBe(false);
    expect(count.begin('user', NOW + 3)).toBe(UNDER_WAY_RETRY_SECONDS);
    expect(count.failed('user', NOW + 4)).toBe(true);
    // The failures alone at the limit: refused until the oldest leaves the window.
    expect(count.begin('user', NOW + 5)).toBe(QUARTER - 5);
    expect(count.begin('user', NOW + QUARTER)).toBe(0);
    // A success ends its attempt and forgets the failures.
    count.succeeded('user');
    for (let attempt = 0; attempt < 3; attempt++) {
      expect(count.begin('user', NOW + QUARTER)).toBe(0);
    }
    expect(count.begin('user', NOW + QUARTER)).toBe(UNDER_WAY_RETRY_SECONDS);
  });
});

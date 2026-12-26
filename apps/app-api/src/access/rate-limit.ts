// The limits on signing in (ADR-0016, ADR-0017; the numbers and who they count since #296). All of
// them are one thing: a number of times per key in a window that slides, at which the next one
// waits until the oldest leaves the window. What they count:
//
// - Failed attempts: a wrong password at the sign-in or at the password change (#297), a wrong
//   one-time code, and either at an address that no user has. They count per pair of e-mail address
//   and client, so that what a stranger tries at an address refuses the stranger and not the user;
//   per client over every address, a ceiling on spraying; and per address over every client, a
//   ceiling far above what one client may spend there. Wrong codes count per client and day too,
//   which bounds the guesses of one client at every address together.
// - Requests for a one-time code, in the same three ways.
// - The codes that a password sign-in mails to verify an address, per address, in counts of their
//   own (#297).
//
// A ceiling per address is five times what one client may spend at the address in the same window,
// so that no fewer than five clients together make it refuse the user. Counted in memory, per
// instance: a restart of the app-api clears them, which `pnpm stack:<stack>:clear-limits` does
// (scripts/stack.mjs). Every count keeps a limited number of keys, however many a stranger makes:
// the counts of every client at one address have a fixed number of places, so that nothing counted
// is forgotten before its window has passed (`addressPlace`); the others forget the key counted
// longest ago (`KEYS_KEPT`).

import { createHmac, randomBytes } from 'node:crypto';

const MINUTE = 60;
const QUARTER = 15 * MINUTE;
const DAY = 24 * 60 * MINUTE;

/** A number of times in a window of seconds. */
export interface Limit {
  readonly times: number;
  readonly seconds: number;
}

/** A limit in words, for the contract's descriptions: `20 in 15 minutes`. */
export function limitText({ times, seconds }: Limit): string {
  const window =
    seconds === DAY
      ? 'a day'
      : seconds === MINUTE
        ? 'a minute'
        : `${String(seconds / MINUTE)} minutes`;
  return `${String(times)} in ${window}`;
}

/** The limits on failed attempts. */
export const FAILURE_LIMITS = {
  /** Of one client at one address: a few typos, then a pause of at most a minute. */
  pairPerMinute: { times: 5, seconds: MINUTE },
  pair: { times: 20, seconds: QUARTER },
  /** Of one client at every address: an office behind one address stays far below it. */
  client: { times: 50, seconds: QUARTER },
  /** Of every client at one address. */
  address: { times: 100, seconds: QUARTER },
  /** Wrong codes of one client at every address; no sign-in and no pause forgets them. */
  clientCodesPerDay: { times: 100, seconds: DAY },
} as const satisfies Record<string, Limit>;

/** The limits on the requests for a one-time code. */
export const CODE_REQUEST_LIMITS = {
  /** Of one client for every address: the addresses that it may have mailed. */
  client: { times: 20, seconds: QUARTER },
  /** Of one client for one address. */
  pair: { times: 3, seconds: QUARTER },
  pairPerDay: { times: 10, seconds: DAY },
  /** Of every client for one address: the mails that an address gets, and the codes to guess at. */
  addressPerDay: { times: 50, seconds: DAY },
} as const satisfies Record<string, Limit>;

/** The limits on the codes that a password sign-in mails to verify an address (#297). */
export const VERIFICATION_MAIL_LIMITS = {
  address: { times: 3, seconds: QUARTER },
  addressPerDay: { times: 10, seconds: DAY },
} as const satisfies Record<string, Limit>;

/**
 * The wrong current passwords of a user that end the user's sessions (#297), whatever clients they
 * come from: a count apart from the ones above.
 */
export const CURRENT_PASSWORD_LIMIT = { times: 5, seconds: QUARTER } as const satisfies Limit;

/**
 * How many keys a count keeps, the last counted ones: beyond it the key that was counted longest
 * ago is forgotten. That gives a stranger little where a key stands for a client, alone or with an
 * address: to have a client's key forgotten takes as many other clients, each with an allowance of
 * its own, and what a pair's gives back is within the ceilings of its client and of its address.
 * Nor where it stands for a stored user, as in the counts of the verification mails, by the user's
 * address, and of the password changes, by the user: nobody makes such a key up. An address costs
 * nothing to make up, so the counts of every client at one address have places instead.
 */
export const KEYS_KEPT = 10_000;

/** The address as it is counted: in lower case, as it is stored and compared. */
const addressKey = (address: string) => address.trim().toLowerCase();

/** The places of a count over every client at one address: 16 bits of the address's HMAC. */
export const ADDRESS_PLACES = 2 ** 16;

/** Of this process alone: nobody outside can work out which addresses share a place. */
const PLACE_KEY = randomBytes(32);

/**
 * The place that stands for an address where every client counts together. The places are as many as
 * the count keeps keys, so that requests for however many other addresses have none forgotten, and
 * the ceiling of an address holds. Two addresses share a place by chance, 1 in 65,536, and then a
 * count, which refuses too soon and never too late. With the key unknown, an address that shares a
 * user's place is found by trying alone, some 65,000 tries for each one, and only while the user's
 * address is at its ceiling, which takes five clients (ADR-0017, "Memory").
 */
export const addressPlace = (address: string): string =>
  String(createHmac('sha256', PLACE_KEY).update(addressKey(address)).digest().readUInt16BE(0));

/** The wait told to an attempt that only the attempts under way keep from beginning. */
export const UNDER_WAY_RETRY_SECONDS = 1;

/** A count per key in a sliding window, with the attempts under way beside it. */
export interface WindowCount {
  /**
   * The seconds until one more fits, 0 when it does now: until the oldest leaves the window when
   * the key is at its limit, and a moment when only the attempts under way fill it up.
   */
  wait(key: string, nowSeconds: number): number;
  /** Counts one; whether the key is at its limit now. */
  add(key: string, nowSeconds: number): boolean;
  /** Counts an attempt as under way until `end`, so that parallel ones stay within the limit. */
  begin(key: string, nowSeconds: number): void;
  /** Ends an attempt under way. */
  end(key: string): void;
  /** Forgets what is counted for the key; its attempts under way stay. */
  forget(key: string): void;
  /** The number of keys it holds. */
  readonly size: number;
}

export function createWindowCount(limit: Limit, keysKept = KEYS_KEPT): WindowCount {
  /** In the order in which the keys were last counted or begun, the one longest ago first. */
  const counts = new Map<string, { times: number[]; underWay: number; last: number }>();

  /** The key's entry, now the last of the map; the ones before it that no longer count go. */
  function touch(key: string, nowSeconds: number) {
    const entry = counts.get(key) ?? { times: [], underWay: 0, last: nowSeconds };
    entry.last = Math.max(entry.last, nowSeconds);
    counts.delete(key);
    counts.set(key, entry);
    for (const [other, { underWay, last }] of counts) {
      if (last > nowSeconds - limit.seconds && counts.size <= keysKept) {
        break;
      }
      // An attempt under way keeps its key: there are no more of them than requests being answered.
      if (underWay === 0 && other !== key) {
        counts.delete(other);
      }
    }
    return entry;
  }

  /** Drops the key once nothing is counted for it. */
  function dropEmpty(key: string): void {
    const entry = counts.get(key);
    if (entry?.times.length === 0 && entry.underWay === 0) {
      counts.delete(key);
    }
  }

  return {
    wait(key, nowSeconds) {
      const entry = counts.get(key);
      if (entry === undefined) {
        return 0;
      }
      // The copy has no spare room, which the result of a filter keeps.
      entry.times = entry.times.filter((at) => at > nowSeconds - limit.seconds).slice();
      if (entry.times.length >= limit.times) {
        return Math.max(1, (entry.times[0] ?? nowSeconds) + limit.seconds - nowSeconds);
      }
      return entry.times.length + entry.underWay >= limit.times ? UNDER_WAY_RETRY_SECONDS : 0;
    },
    add(key, nowSeconds) {
      const entry = touch(key, nowSeconds);
      // No more than the limit is kept: the last ones tell when the key fits again.
      entry.times = [
        ...entry.times.filter((at) => at > nowSeconds - limit.seconds),
        nowSeconds,
      ].slice(-limit.times);
      return entry.times.length >= limit.times;
    },
    begin(key, nowSeconds) {
      touch(key, nowSeconds).underWay += 1;
    },
    end(key) {
      const entry = counts.get(key);
      if (entry !== undefined && entry.underWay > 0) {
        entry.underWay -= 1;
        dropEmpty(key);
      }
    },
    forget(key) {
      const entry = counts.get(key);
      if (entry !== undefined) {
        entry.times = [];
        dropEmpty(key);
      }
    },
    get size() {
      return counts.size;
    },
  };
}

/** A count with the key that an attempt or a request has in it. */
type Counted = readonly [count: WindowCount, key: string];

/** The longest wait among the counts: one that refuses refuses the attempt. */
const longestWait = (counted: readonly Counted[], nowSeconds: number) =>
  Math.max(0, ...counted.map(([count, key]) => count.wait(key, nowSeconds)));

/** An attempt to sign in, or to change the password with the current one. */
export interface SignInAttempt {
  /** The e-mail address, in any case; the IRI of a user without one at the password change. */
  readonly address: string;
  /** The client, as `clientOf` counts it. */
  readonly client: string;
  /** With a one-time code, whose failure counts per client and day too, or with a password. */
  readonly by: 'password' | 'code';
}

/** The limits on failed attempts, over the pairs, the clients, and the addresses. */
export interface SignInLimiter {
  /**
   * Begins an attempt: 0 when it may go ahead, counted as under way everywhere until `failed`,
   * `succeeded`, or `release` ends it; else the seconds to wait, and nothing is counted.
   */
  begin(attempt: SignInAttempt, nowSeconds: number): number;
  /** Counts a failed attempt, which ends it. */
  failed(attempt: SignInAttempt, nowSeconds: number): void;
  /**
   * Ends a successful attempt and forgets the failures of its pair: the user's own typos. The
   * client's and the address's stay, which others made as well.
   */
  succeeded(attempt: SignInAttempt): void;
  /** Ends an attempt that was neither a failure nor a success (the store was unavailable). */
  release(attempt: SignInAttempt): void;
}

/** What the work of an attempt says of it, once: that it failed, or that it succeeded. */
export interface AttemptEnd {
  failed(): void;
  succeeded(): void;
}

/**
 * Does the work of an attempt that `begin` let through. The attempt ends with the work, however
 * that ends: as what the work says of it, or released when the work said nothing, as when it was
 * refused for another reason or an error ended it.
 */
export async function duringAttempt<T>(
  limiter: SignInLimiter,
  attempt: SignInAttempt,
  nowSeconds: number,
  work: (end: AttemptEnd) => Promise<T>,
): Promise<T> {
  let end = () => {
    limiter.release(attempt);
  };
  try {
    return await work({
      failed: () => {
        end = () => {
          limiter.failed(attempt, nowSeconds);
        };
      },
      succeeded: () => {
        end = () => {
          limiter.succeeded(attempt);
        };
      },
    });
  } finally {
    end();
  }
}

export function createSignInLimiter(): SignInLimiter {
  const pairsPerMinute = createWindowCount(FAILURE_LIMITS.pairPerMinute);
  const pairs = createWindowCount(FAILURE_LIMITS.pair);
  const clients = createWindowCount(FAILURE_LIMITS.client);
  const addresses = createWindowCount(FAILURE_LIMITS.address, ADDRESS_PLACES);
  const clientCodes = createWindowCount(FAILURE_LIMITS.clientCodesPerDay);

  const pairOf = ({ address, client }: SignInAttempt) => pairKey(address, client);
  const countedOf = (attempt: SignInAttempt): readonly Counted[] => [
    [pairsPerMinute, pairOf(attempt)],
    [pairs, pairOf(attempt)],
    [clients, attempt.client],
    [addresses, addressPlace(attempt.address)],
    ...(attempt.by === 'code' ? [[clientCodes, attempt.client] as const] : []),
  ];
  const release = (attempt: SignInAttempt) => {
    for (const [count, key] of countedOf(attempt)) {
      count.end(key);
    }
  };

  return {
    release,
    begin(attempt, nowSeconds) {
      const counted = countedOf(attempt);
      const wait = longestWait(counted, nowSeconds);
      if (wait === 0) {
        for (const [count, key] of counted) {
          count.begin(key, nowSeconds);
        }
      }
      return wait;
    },
    failed(attempt, nowSeconds) {
      release(attempt);
      for (const [count, key] of countedOf(attempt)) {
        count.add(key, nowSeconds);
      }
    },
    succeeded(attempt) {
      release(attempt);
      for (const count of [pairsPerMinute, pairs]) {
        count.forget(pairOf(attempt));
      }
    },
  };
}

/** The pair as it is counted: a client holds no space, so no two pairs share a key. */
const pairKey = (address: string, client: string) => `${client} ${addressKey(address)}`;

/**
 * A count of failures per key in a window, apart from the sign-in's (#297): the wrong current
 * passwords of a user's credential version at the password change, the one that reaches the limit
 * ending every session of the user. A key at its limit stays there while its failures are in the
 * window, unless a success forgets them. The attempts under way count towards the limit until they
 * end, so that parallel attempts never take a key beyond it, from however many clients they come.
 */
export interface FailureCount {
  /**
   * Begins an attempt: 0 when it may go ahead, counted as under way until `failed`, `succeeded`,
   * or `release` ends it; else the seconds to wait, while the key's failures in the window and its
   * attempts under way reach the limit (until the oldest failure leaves the window, when the
   * failures alone reach it).
   */
  begin(key: string, nowSeconds: number): number;
  /** Records a failed attempt, which ends it: whether the key's failures in the window have reached the limit. */
  failed(key: string, nowSeconds: number): boolean;
  /** Ends a successful attempt and forgets the key's failures. */
  succeeded(key: string): void;
  /** Ends an attempt that was neither a failure nor a success (the check could not be made). */
  release(key: string): void;
}

export function createFailureCount(limit: Limit): FailureCount {
  const count = createWindowCount(limit);
  return {
    begin(key, nowSeconds) {
      const wait = count.wait(key, nowSeconds);
      if (wait === 0) {
        count.begin(key, nowSeconds);
      }
      return wait;
    },
    failed(key, nowSeconds) {
      count.end(key);
      return count.add(key, nowSeconds);
    },
    succeeded(key) {
      count.end(key);
      count.forget(key);
    },
    release: (key) => {
      count.end(key);
    },
  };
}

/** A limit on requests by a key alone, such as the starts of single sign-on per client. */
export interface RequestLimiter {
  /** Takes a request: 0 when it may go ahead (and it is counted), else the seconds to wait. */
  take(key: string, nowSeconds: number): number;
}

/** Takes a request of every count: 0 when all let it through, else the wait, and none counts it. */
function takeAll(counted: readonly Counted[], nowSeconds: number): number {
  const wait = longestWait(counted, nowSeconds);
  if (wait === 0) {
    for (const [count, key] of counted) {
      count.add(key, nowSeconds);
    }
  }
  return wait;
}

export function createRequestLimiter(times: number, windowSeconds: number): RequestLimiter {
  const count = createWindowCount({ times, seconds: windowSeconds });
  return { take: (key, nowSeconds) => takeAll([[count, key]], nowSeconds) };
}

/** The limits on the requests for a one-time code (ADR-0017). */
export interface CodeRequestLimiter {
  /**
   * Takes a request: 0 when it may go ahead, else the seconds to wait. A refused request is counted
   * nowhere, so that a client beyond its own limits spends nothing of an address's.
   */
  take(address: string, client: string, nowSeconds: number): number;
}

export function createCodeRequestLimiter(): CodeRequestLimiter {
  const clients = createWindowCount(CODE_REQUEST_LIMITS.client);
  const pairs = createWindowCount(CODE_REQUEST_LIMITS.pair);
  const pairsPerDay = createWindowCount(CODE_REQUEST_LIMITS.pairPerDay);
  const addressesPerDay = createWindowCount(CODE_REQUEST_LIMITS.addressPerDay, ADDRESS_PLACES);
  return {
    take: (address, client, nowSeconds) =>
      takeAll(
        [
          [clients, client],
          [pairs, pairKey(address, client)],
          [pairsPerDay, pairKey(address, client)],
          [addressesPerDay, addressPlace(address)],
        ],
        nowSeconds,
      ),
  };
}

/**
 * The limits on the codes that a password sign-in mails to verify an address (#297): per address
 * alone, in counts of their own, so that requests for a code, which anyone may make, do not refuse
 * the sign-in of whoever has the password. Its client is not counted: it has proven the address's
 * password within the limits on failed attempts, and only who has that password spends these.
 */
export function createVerificationMailLimiter(): RequestLimiter {
  const addresses = createWindowCount(VERIFICATION_MAIL_LIMITS.address);
  const addressesPerDay = createWindowCount(VERIFICATION_MAIL_LIMITS.addressPerDay);
  return {
    take: (address, nowSeconds) =>
      takeAll(
        [
          [addresses, addressKey(address)],
          [addressesPerDay, addressKey(address)],
        ],
        nowSeconds,
      ),
  };
}

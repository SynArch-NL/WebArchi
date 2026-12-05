// The limits on failed logins (ADR-0016; by e-mail address since ADR-0017): per address, unknown
// addresses included, five failures in fifteen minutes refuse the address for a minute, a wrong
// one-time code and a wrong current password at the password change counted as a failure (#297);
// per client address, fifty failures in fifteen minutes are a ceiling against spraying, so that
// one colleague's typos never lock an office or the smoke runner out. Counted in memory, per
// instance, and reset by a restart, which scrypt's cost per attempt makes acceptable.

export const LOGIN_WINDOW_SECONDS = 15 * 60;
export const LOGIN_FAILURES_PER_EMAIL = 5;
export const LOGIN_FAILURES_PER_ADDRESS = 50;
export const LOGIN_RETRY_AFTER_SECONDS = 60;

interface Counter {
  /** The seconds of the failures in the window, oldest first. */
  failures: number[];
  /** Until when the subject is refused, in seconds since the epoch. */
  refusedUntil: number;
  /** The attempts under way; they count as failures until they end, so parallel ones stay within the limit. */
  inFlight: number;
}

/** The wait told to an attempt that the attempts under way already fill up to the limit. */
export const LOGIN_IN_FLIGHT_RETRY_SECONDS = 1;

export interface LoginLimiter {
  /** The seconds to wait before another attempt, or 0 when an attempt may be made now. */
  retryAfter(email: string, address: string, nowSeconds: number): number;
  /**
   * Begins an attempt: the wait when the subject is refused or the attempts under way fill the
   * limit, else 0 with the attempt counted until `failed`, `succeeded`, or `release` ends it.
   */
  begin(email: string, address: string, nowSeconds: number): number;
  /** Records a failed attempt, which ends it. */
  failed(email: string, address: string, nowSeconds: number): void;
  /** Records a successful login, which ends it and clears the address's count. */
  succeeded(email: string, address: string): void;
  /** Ends an attempt that was neither a failure nor a success (the store was unavailable). */
  release(email: string, address: string): void;
}

export function createLoginLimiter(): LoginLimiter {
  const byEmail = new Map<string, Counter>();
  const byAddress = new Map<string, Counter>();

  function counter(map: Map<string, Counter>, key: string): Counter {
    let entry = map.get(key);
    if (entry === undefined) {
      entry = { failures: [], refusedUntil: 0, inFlight: 0 };
      map.set(key, entry);
    }
    return entry;
  }

  function prune(entry: Counter, nowSeconds: number): void {
    entry.failures = entry.failures.filter((at) => at > nowSeconds - LOGIN_WINDOW_SECONDS);
  }

  function record(map: Map<string, Counter>, key: string, limit: number, nowSeconds: number) {
    const entry = counter(map, key);
    prune(entry, nowSeconds);
    entry.failures.push(nowSeconds);
    if (entry.failures.length >= limit) {
      entry.refusedUntil = nowSeconds + LOGIN_RETRY_AFTER_SECONDS;
      entry.failures = [];
    }
    // Forget what no longer counts, so that the maps do not grow with every name ever tried.
    for (const [other, state] of map) {
      prune(state, nowSeconds);
      if (state.failures.length === 0 && state.refusedUntil <= nowSeconds && state.inFlight === 0) {
        map.delete(other);
      }
    }
  }

  /** Whether the failures in the window and the attempts under way already reach the limit. */
  function full(map: Map<string, Counter>, key: string, limit: number, nowSeconds: number) {
    const entry = map.get(key);
    if (entry === undefined) {
      return false;
    }
    prune(entry, nowSeconds);
    return entry.failures.length + entry.inFlight >= limit;
  }

  function end(map: Map<string, Counter>, key: string): void {
    const entry = map.get(key);
    if (entry !== undefined && entry.inFlight > 0) {
      entry.inFlight -= 1;
    }
  }

  function retryAfter(email: string, address: string, nowSeconds: number): number {
    const until = Math.max(
      byEmail.get(email.toLowerCase())?.refusedUntil ?? 0,
      byAddress.get(address)?.refusedUntil ?? 0,
    );
    return until > nowSeconds ? until - nowSeconds : 0;
  }

  function release(email: string, address: string): void {
    end(byEmail, email.toLowerCase());
    end(byAddress, address);
  }

  return {
    retryAfter,
    release,
    begin(email, address, nowSeconds) {
      const wait = retryAfter(email, address, nowSeconds);
      if (wait > 0) {
        return wait;
      }
      const name = email.toLowerCase();
      if (
        full(byEmail, name, LOGIN_FAILURES_PER_EMAIL, nowSeconds) ||
        full(byAddress, address, LOGIN_FAILURES_PER_ADDRESS, nowSeconds)
      ) {
        return LOGIN_IN_FLIGHT_RETRY_SECONDS;
      }
      counter(byEmail, name).inFlight += 1;
      counter(byAddress, address).inFlight += 1;
      return 0;
    },
    failed(email, address, nowSeconds) {
      release(email, address);
      record(byEmail, email.toLowerCase(), LOGIN_FAILURES_PER_EMAIL, nowSeconds);
      record(byAddress, address, LOGIN_FAILURES_PER_ADDRESS, nowSeconds);
    },
    succeeded(email, address) {
      end(byAddress, address);
      byEmail.delete(email.toLowerCase());
    },
  };
}

/**
 * A count of failures per key in a window, apart from the login limiter (#297): the wrong current
 * passwords of a user's credential version at the password change, the one that reaches the limit
 * ending every session of the user. A key at its limit stays there while its failures are in the
 * window, unless a success forgets them. The attempts under way count towards the limit until they
 * end, as the login limiter's do, so that parallel attempts never take a key beyond it, whatever
 * the login limiter allows after its own count was emptied. Counted in memory, per instance, as
 * the limits above.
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

export function createFailureCount(limit: number, windowSeconds: number): FailureCount {
  const counts = new Map<string, { times: number[]; inFlight: number }>();

  /** Forgets what no longer counts, so that the map does not grow with every key ever counted. */
  function prune(nowSeconds: number): void {
    for (const [key, count] of counts) {
      count.times = count.times.filter((at) => at > nowSeconds - windowSeconds);
      if (count.times.length === 0 && count.inFlight === 0) {
        counts.delete(key);
      }
    }
  }

  function end(key: string): void {
    const count = counts.get(key);
    if (count !== undefined && count.inFlight > 0) {
      count.inFlight -= 1;
    }
  }

  return {
    begin(key, nowSeconds) {
      prune(nowSeconds);
      const count = counts.get(key) ?? { times: [], inFlight: 0 };
      if (count.times.length >= limit) {
        return Math.max(1, (count.times[0] ?? nowSeconds) + windowSeconds - nowSeconds);
      }
      if (count.times.length + count.inFlight >= limit) {
        return LOGIN_IN_FLIGHT_RETRY_SECONDS;
      }
      count.inFlight += 1;
      counts.set(key, count);
      return 0;
    },
    failed(key, nowSeconds) {
      end(key);
      prune(nowSeconds);
      const count = counts.get(key) ?? { times: [], inFlight: 0 };
      count.times.push(nowSeconds);
      counts.set(key, count);
      return count.times.length >= limit;
    },
    succeeded(key) {
      end(key);
      const count = counts.get(key);
      if (count !== undefined) {
        count.times = [];
      }
    },
    release: end,
  };
}

/**
 * The limits on code requests (ADR-0017): per client address and per address, a number of
 * requests in a window; a request beyond it waits until the oldest one leaves the window. The
 * day's limit per address bounds the guesses at the codes that requests mail to an address, five
 * per code, to fifty a day. The codes that password sign-ins mail to verify an address take the
 * same numbers in a count of their own (`createAddressCodeLimits`, #297): for an address not
 * verified yet, whoever also has its password gets ten more codes a day, a hundred guesses in all.
 */
export const CODE_REQUESTS_PER_ADDRESS = 3;
export const CODE_REQUESTS_PER_CLIENT = 20;
export const CODE_REQUEST_WINDOW_SECONDS = 15 * 60;
export const CODE_REQUESTS_PER_ADDRESS_PER_DAY = 10;
export const CODE_REQUEST_DAY_SECONDS = 24 * 60 * 60;

export interface RequestLimiter {
  /** Takes a request: 0 when it may go ahead (and it is counted), else the seconds to wait. */
  take(key: string, nowSeconds: number): number;
}

export function createRequestLimiter(limit: number, windowSeconds: number): RequestLimiter {
  const requests = new Map<string, number[]>();
  return {
    take(key, nowSeconds) {
      for (const [other, times] of requests) {
        const kept = times.filter((at) => at > nowSeconds - windowSeconds);
        if (kept.length === 0) {
          requests.delete(other);
        } else {
          requests.set(other, kept);
        }
      }
      const times = requests.get(key) ?? [];
      if (times.length >= limit) {
        const oldest = times[0] ?? nowSeconds;
        return Math.max(1, oldest + windowSeconds - nowSeconds);
      }
      requests.set(key, [...times, nowSeconds]);
      return 0;
    },
  };
}

/** The limiters of the codes mailed to an address: per address, and per address and day. */
export interface AddressCodeLimits {
  readonly perAddress: RequestLimiter;
  readonly perAddressPerDay: RequestLimiter;
}

/** The limiters of the code requests, per client, per address, and per address and day. */
export interface CodeRequestLimits extends AddressCodeLimits {
  readonly perClient: RequestLimiter;
}

/**
 * The per-address limits of a code request in a count of their own: for the code that a password
 * sign-in mails to verify an address (#297), so that a stranger's code requests, which spend the
 * code requests' count, do not refuse the sign-in of whoever has the password.
 */
export function createAddressCodeLimits(): AddressCodeLimits {
  return {
    perAddress: createRequestLimiter(CODE_REQUESTS_PER_ADDRESS, CODE_REQUEST_WINDOW_SECONDS),
    perAddressPerDay: createRequestLimiter(
      CODE_REQUESTS_PER_ADDRESS_PER_DAY,
      CODE_REQUEST_DAY_SECONDS,
    ),
  };
}

export function createCodeRequestLimits(): CodeRequestLimits {
  return {
    perClient: createRequestLimiter(CODE_REQUESTS_PER_CLIENT, CODE_REQUEST_WINDOW_SECONDS),
    ...createAddressCodeLimits(),
  };
}

/**
 * Takes a code request: 0 when it may go ahead, else the seconds to wait. The client's limit comes
 * first and refuses before an address is counted, so that a client beyond its limit does not
 * spend an address's requests; the day's limit is counted only for a request within the window's.
 */
export function takeCodeRequest(
  limits: CodeRequestLimits,
  email: string,
  client: string,
  nowSeconds: number,
): number {
  return limits.perClient.take(client, nowSeconds) || takeAddressCode(limits, email, nowSeconds);
}

/**
 * Takes the limits per address alone: 0 when the code may go ahead, else the seconds to wait. For
 * the code that a password sign-in mails to verify the address (#297), in the count of
 * `createAddressCodeLimits`: its client has proven the address's password, within the limits of
 * failed sign-ins, so the client's limit, which bounds the addresses that one client may have
 * mailed, is not taken.
 */
export function takeAddressCode(
  limits: AddressCodeLimits,
  email: string,
  nowSeconds: number,
): number {
  const address = email.trim().toLowerCase();
  return (
    limits.perAddress.take(address, nowSeconds) || limits.perAddressPerDay.take(address, nowSeconds)
  );
}

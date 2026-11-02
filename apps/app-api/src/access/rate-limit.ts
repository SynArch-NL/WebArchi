// The limits on failed logins (ADR-0016): per username, unknown usernames included, five failures
// in fifteen minutes refuse the username for a minute; per client address, fifty failures in
// fifteen minutes are a ceiling against spraying, so that one colleague's typos never lock an
// office or the smoke runner out. Counted in memory, per instance, and reset by a restart, which
// scrypt's cost per attempt makes acceptable.

export const LOGIN_WINDOW_SECONDS = 15 * 60;
export const LOGIN_FAILURES_PER_USERNAME = 5;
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
  retryAfter(username: string, address: string, nowSeconds: number): number;
  /**
   * Begins an attempt: the wait when the subject is refused or the attempts under way fill the
   * limit, else 0 with the attempt counted until `failed`, `succeeded`, or `release` ends it.
   */
  begin(username: string, address: string, nowSeconds: number): number;
  /** Records a failed attempt, which ends it. */
  failed(username: string, address: string, nowSeconds: number): void;
  /** Records a successful login, which ends it and clears the username's count. */
  succeeded(username: string, address: string): void;
  /** Ends an attempt that was neither a failure nor a success (the store was unavailable). */
  release(username: string, address: string): void;
}

export function createLoginLimiter(): LoginLimiter {
  const byUsername = new Map<string, Counter>();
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

  function retryAfter(username: string, address: string, nowSeconds: number): number {
    const until = Math.max(
      byUsername.get(username.toLowerCase())?.refusedUntil ?? 0,
      byAddress.get(address)?.refusedUntil ?? 0,
    );
    return until > nowSeconds ? until - nowSeconds : 0;
  }

  function release(username: string, address: string): void {
    end(byUsername, username.toLowerCase());
    end(byAddress, address);
  }

  return {
    retryAfter,
    release,
    begin(username, address, nowSeconds) {
      const wait = retryAfter(username, address, nowSeconds);
      if (wait > 0) {
        return wait;
      }
      const name = username.toLowerCase();
      if (
        full(byUsername, name, LOGIN_FAILURES_PER_USERNAME, nowSeconds) ||
        full(byAddress, address, LOGIN_FAILURES_PER_ADDRESS, nowSeconds)
      ) {
        return LOGIN_IN_FLIGHT_RETRY_SECONDS;
      }
      counter(byUsername, name).inFlight += 1;
      counter(byAddress, address).inFlight += 1;
      return 0;
    },
    failed(username, address, nowSeconds) {
      release(username, address);
      record(byUsername, username.toLowerCase(), LOGIN_FAILURES_PER_USERNAME, nowSeconds);
      record(byAddress, address, LOGIN_FAILURES_PER_ADDRESS, nowSeconds);
    },
    succeeded(username, address) {
      end(byAddress, address);
      byUsername.delete(username.toLowerCase());
    },
  };
}

/**
 * The limits on code requests (ADR-0017): per address and per client address, a number of requests
 * in a window; a request beyond it waits until the oldest one leaves the window.
 */
export const CODE_REQUESTS_PER_ADDRESS = 3;
export const CODE_REQUESTS_PER_CLIENT = 20;
export const CODE_REQUEST_WINDOW_SECONDS = 15 * 60;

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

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
}

export interface LoginLimiter {
  /** The seconds to wait before another attempt, or 0 when an attempt may be made now. */
  retryAfter(username: string, address: string, nowSeconds: number): number;
  /** Records a failed attempt. */
  failed(username: string, address: string, nowSeconds: number): void;
  /** Records a successful login, which clears the username's count. */
  succeeded(username: string): void;
}

export function createLoginLimiter(): LoginLimiter {
  const byUsername = new Map<string, Counter>();
  const byAddress = new Map<string, Counter>();

  function counter(map: Map<string, Counter>, key: string): Counter {
    let entry = map.get(key);
    if (entry === undefined) {
      entry = { failures: [], refusedUntil: 0 };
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
      if (state.failures.length === 0 && state.refusedUntil <= nowSeconds) {
        map.delete(other);
      }
    }
  }

  return {
    retryAfter(username, address, nowSeconds) {
      const until = Math.max(
        byUsername.get(username.toLowerCase())?.refusedUntil ?? 0,
        byAddress.get(address)?.refusedUntil ?? 0,
      );
      return until > nowSeconds ? until - nowSeconds : 0;
    },
    failed(username, address, nowSeconds) {
      record(byUsername, username.toLowerCase(), LOGIN_FAILURES_PER_USERNAME, nowSeconds);
      record(byAddress, address, LOGIN_FAILURES_PER_ADDRESS, nowSeconds);
    },
    succeeded(username) {
      byUsername.delete(username.toLowerCase());
    },
  };
}

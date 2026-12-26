// The one cache of what the app-api looks up of its users, per instance. Two parts of it make one:
// the authentication for the signed-in users, whom it keeps for 30 s (`USER_CACHE_SECONDS`,
// authentication.ts; performance plan F2, #246), and the access data for their roles on models,
// which it keeps for 5 s (`ROLE_KEPT_MS`, access-data.ts; F1, #245; decision 4). Requests that
// arrive together, such as a write and the reads after it, share one lookup in HealthyData, and the
// answer is kept for its time from when it was asked. The instance's own writes of users and grants
// forget what they may have changed, and a lookup under way at that moment is set aside: its answer
// is not kept, and a request after it asks again, so a withdrawn grant or an ended session never
// comes back. A write whose outcome is not known may still be committed later: for a while after it
// nothing is kept (`hold`; #245, #256). While a write outside the queue of writes is under way, such
// as a model's deletion with its grants, nothing is kept either, nor after it fails (`holdWhile`).
// What another instance of the app-api changes is seen after at most the kept time: up to 30 s for
// a disabled user, 5 s for a withdrawn grant (ADR-0016); one instance runs.

/** How many answers are kept before the oldest go. */
export const LOOKUPS_KEPT = 10_000;

/** An answer, with when it was asked for and until when it serves, on the cache's clock. */
export interface KeptLookup<T> {
  readonly value: T;
  readonly asked: number;
  readonly until: number;
}

/** The lookups by their key: one text, such as a user's ID, or several, such as a user and a model. */
export interface LookupCache<Key extends readonly string[], T> {
  /** The answer, kept or shared with the lookup under way. */
  get(...key: Key): Promise<KeptLookup<T>>;
  /** Forgets the answer of one key and sets its lookup under way aside. */
  forget(...key: Key): void;
  /** Forgets every answer and sets the lookups under way aside. */
  forgetAll(): void;
  /**
   * Forgets as `forgetAll` does, and keeps nothing that was asked for within `ms` from now: a write
   * whose outcome is not known may be committed until then.
   */
  hold(ms: number): void;
  /**
   * Runs `work`, a write outside the queue of writes, such as a model's deletion: nothing is kept
   * while it runs, nothing asked for before it ended, and after it failed nothing for `failedMs`.
   */
  holdWhile<R>(work: () => Promise<R>, failedMs: number): Promise<R>;
  /** The moment before which what is asked for keeps nothing (`hold`), on the cache's clock. */
  heldUntil(): number;
}

export function createLookupCache<Key extends readonly string[], T>(options: {
  readonly lookup: (...key: Key) => Promise<T>;
  readonly keptMs: number;
  /** Milliseconds; the clock of the kept time, the process's monotonic one by default. */
  readonly now?: () => number;
}): LookupCache<Key, T> {
  const now = options.now ?? (() => performance.now());
  const kept = new Map<string, KeptLookup<T>>();
  /** Only the lookup that is still here when it answers is kept: forgetting takes it out. */
  const underWay = new Map<string, Promise<KeptLookup<T>>>();
  let heldUntil = Number.NEGATIVE_INFINITY;
  /** The writes under way that `holdWhile` runs: while there is one, nothing is kept. */
  let holding = 0;
  const textOf = (key: Key) => JSON.stringify(key);

  function keep(text: string, entry: KeptLookup<T>): void {
    // The oldest go first: a Map keeps the order in which its keys came.
    while (kept.size >= LOOKUPS_KEPT) {
      const oldest = kept.keys().next();
      if (oldest.done === true) {
        break;
      }
      kept.delete(oldest.value);
    }
    kept.set(text, entry);
  }

  function forgetAll(): void {
    kept.clear();
    underWay.clear();
  }

  return {
    get(...key) {
      const text = textOf(key);
      const asked = now();
      const found = kept.get(text);
      if (found !== undefined) {
        if (found.until > asked) {
          return Promise.resolve(found);
        }
        kept.delete(text);
      }
      const pending = underWay.get(text);
      if (pending !== undefined) {
        return pending;
      }
      const lookup: Promise<KeptLookup<T>> = options.lookup(...key).then((value) => {
        // From when it was asked: the answer may have been read before it arrived.
        const entry = { value, asked, until: asked + options.keptMs };
        if (underWay.get(text) === lookup && holding === 0 && asked >= heldUntil) {
          keep(text, entry);
        }
        return entry;
      });
      underWay.set(text, lookup);
      const settled = () => {
        if (underWay.get(text) === lookup) {
          underWay.delete(text);
        }
      };
      lookup.then(settled, settled);
      return lookup;
    },
    forget(...key) {
      const text = textOf(key);
      kept.delete(text);
      underWay.delete(text);
    },
    forgetAll,
    hold(ms) {
      forgetAll();
      heldUntil = Math.max(heldUntil, now() + ms);
    },
    async holdWhile(work, failedMs) {
      forgetAll();
      holding += 1;
      let failed = true;
      try {
        const value = await work();
        failed = false;
        return value;
      } finally {
        holding -= 1;
        heldUntil = Math.max(heldUntil, now() + (failed ? failedMs : 0));
        forgetAll();
      }
    },
    heldUntil: () => heldUntil,
  };
}

// How many HealthyData calls one request has open at the same time (development agreements §2,
// ADR-0011): a read, an edit, and the image of a view each share one set of permits among all
// their calls, so that a request over many objects asks HealthyData for them a few at a time
// instead of all at once.

/** At most this many HealthyData calls of one read or one edit run at the same time. */
export const CALLS_AT_ONCE = 12;

/** Permits for the calls of one request: a call waits while all are taken. */
export class Permits {
  #free: number;
  /**
   * The calls that wait, in the order they came, from `#next` on: a request may make a hundred
   * thousand calls wait at once, and taking each from the front of an array of that length would
   * cost time with the square of their number.
   */
  #waiting: (() => void)[] = [];
  #next = 0;

  constructor(count: number = CALLS_AT_ONCE) {
    this.#free = count;
  }

  async run<T>(task: () => Promise<T>): Promise<T> {
    if (this.#free > 0) {
      this.#free--;
    } else {
      await new Promise<void>((resolve) => {
        this.#waiting.push(resolve);
      });
    }
    try {
      return await task();
    } finally {
      const next = this.#waiting[this.#next];
      if (next === undefined) {
        this.#free++;
        this.#waiting = [];
        this.#next = 0;
      } else {
        this.#next++;
        next();
      }
    }
  }
}

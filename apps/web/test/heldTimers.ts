// The timers of one length, which end when a test says so, as the waits of a sign-out (#580, #612); every
// other timer runs as ever.

import { act } from '@testing-library/react';
import { beforeEach, vi } from 'vitest';

/** Holds the timers of `length` milliseconds in the tests of the calling file. */
export function useHeldTimers(length: number): {
  /** Those that run now. */
  readonly timers: ReadonlyMap<unknown, () => void>;
  /** Ends those that run now. */
  readonly pass: () => void;
} {
  const timers = new Map<unknown, () => void>();
  beforeEach(() => {
    timers.clear();
    const start = globalThis.setTimeout;
    const stop = globalThis.clearTimeout;
    const starts = vi.spyOn(globalThis, 'setTimeout').mockImplementation(((
      run: () => void,
      ms?: number,
      ...rest: unknown[]
    ) => {
      if (ms !== length) {
        return start(run, ms, ...rest);
      }
      const timer = {};
      timers.set(timer, run);
      return timer;
    }) as typeof setTimeout);
    const stops = vi.spyOn(globalThis, 'clearTimeout').mockImplementation(((timer: never) => {
      if (!timers.delete(timer)) {
        stop(timer);
      }
    }) as typeof clearTimeout);
    return () => {
      starts.mockRestore();
      stops.mockRestore();
    };
  });
  return {
    timers,
    pass: () => {
      const over = [...timers.values()];
      timers.clear();
      act(() => {
        for (const run of over) {
          run();
        }
      });
    },
  };
}

// The time limit of a read that an edit in a view's order waits for (`inTime` of `api/queries.ts`, #574),
// which passes when a test says so instead of after its seconds.

import { waitFor } from '@testing-library/react';
import { expect, onTestFinished, vi } from 'vitest';

export interface ReadLimits {
  /** The limits that were set, in milliseconds: one for each read that has begun with one. */
  readonly set: readonly number[];
  /**
   * Lets the limits set so far pass once there are so many. What was answered by then is not touched, so
   * the reads that a gesture makes one after the other name the one that hangs by their number.
   */
  readonly pass: (count: number) => Promise<void>;
}

/** Holds the limits of the reads that begin from now on, until the end of the test. */
export function holdReadLimits(): ReadLimits {
  const set: number[] = [];
  const passes: (() => void)[] = [];
  const timeout = vi.spyOn(AbortSignal, 'timeout').mockImplementation((limit) => {
    const passed = new AbortController();
    set.push(limit);
    passes.push(() => {
      passed.abort(new DOMException('The read took too long', 'TimeoutError'));
    });
    return passed.signal;
  });
  onTestFinished(() => {
    timeout.mockRestore();
  });
  return {
    set,
    pass: async (count) => {
      await waitFor(() => {
        expect(set).toHaveLength(count);
      });
      for (const pass of passes) {
        pass();
      }
    },
  };
}

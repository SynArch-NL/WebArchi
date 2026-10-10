// The HealthyData calls of one request, for `Server-Timing` (development agreements §2, ADR-0011).
// The client records every call into the log of the request it runs for, if any; the app keeps a
// log per request through AsyncLocalStorage, so the read models need not pass one along.

import { AsyncLocalStorage } from 'node:async_hooks';

export interface HealthyDataCallLog {
  /** The number of HTTP calls to HealthyData. */
  count: number;
  /**
   * The time in which at least one call was open, until HealthyData answered, in milliseconds.
   * Calls run in parallel, so this is the union of their intervals, not their sum.
   */
  busyMs: number;
  /** The calls that are open now. */
  open: number;
  /** When the open calls started to be open. */
  openSince: number;
}

const storage = new AsyncLocalStorage<HealthyDataCallLog>();

/** Runs `run` with a new, empty call log, which {@link currentCallLog} returns within it. */
export function withCallLog<T>(run: () => T): T {
  return storage.run({ count: 0, busyMs: 0, open: 0, openSince: 0 }, run);
}

/** The call log of the request that is running, if any. */
export function currentCallLog(): HealthyDataCallLog | undefined {
  return storage.getStore();
}

/**
 * Records the start of one call into the log of the running request, and returns what records
 * its end. Outside a request it records nothing.
 */
export function startCall(now: () => number): () => void {
  const log = storage.getStore();
  if (log === undefined) {
    return () => undefined;
  }
  log.count += 1;
  if (log.open === 0) {
    log.openSince = now();
  }
  log.open += 1;
  return () => {
    log.open -= 1;
    if (log.open === 0) {
      log.busyMs += now() - log.openSince;
    }
  };
}

/** The `Server-Timing` value of a call log and the total duration of a request. */
export function serverTiming(log: HealthyDataCallLog, totalMs: number): string {
  const round = (value: number) => Math.round(value * 10) / 10;
  return (
    `healthydata;dur=${String(round(log.busyMs))};desc="${String(log.count)} calls", ` +
    `total;dur=${String(round(totalMs))}`
  );
}

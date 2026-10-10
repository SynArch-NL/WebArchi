// The HealthyData calls of one request, for `Server-Timing` (development agreements §2, ADR-0011).
// The client records every call into the log of the request it runs for, if any; the app keeps a
// log per request through AsyncLocalStorage, so the read models need not pass one along.

import { AsyncLocalStorage } from 'node:async_hooks';

export interface HealthyDataCallLog {
  /** The number of HTTP calls to HealthyData. */
  count: number;
  /** The summed duration of those calls, until HealthyData answered, in milliseconds. */
  durationMs: number;
}

const storage = new AsyncLocalStorage<HealthyDataCallLog>();

/** Runs `run` with a new, empty call log, which {@link currentCallLog} returns within it. */
export function withCallLog<T>(run: () => T): T {
  return storage.run({ count: 0, durationMs: 0 }, run);
}

/** The call log of the request that is running, if any. */
export function currentCallLog(): HealthyDataCallLog | undefined {
  return storage.getStore();
}

/** Records one call into the log of the running request; outside a request it does nothing. */
export function recordCall(durationMs: number): void {
  const log = storage.getStore();
  if (log !== undefined) {
    log.count += 1;
    log.durationMs += durationMs;
  }
}

/** The `Server-Timing` value of a call log and the total duration of a request. */
export function serverTiming(log: HealthyDataCallLog, totalMs: number): string {
  const round = (value: number) => Math.round(value * 10) / 10;
  return (
    `healthydata;dur=${String(round(log.durationMs))};desc="${String(log.count)} calls", ` +
    `total;dur=${String(round(totalMs))}`
  );
}

import { describe, expect, it } from 'vitest';

import {
  currentCallLog,
  serverTiming,
  startCall,
  withCallLog,
} from '../src/healthydata/call-log.ts';

describe('the HealthyData call log of a request', () => {
  it('counts the calls and the time in which any was open, not the sum of parallel calls', () => {
    let clock = 0;
    const now = () => clock;
    const log = withCallLog(() => {
      // Two calls that overlap from 10 to 30 and 20 to 50, then one alone from 60 to 70.
      clock = 10;
      const first = startCall(now);
      clock = 20;
      const second = startCall(now);
      clock = 30;
      first();
      clock = 50;
      second();
      clock = 60;
      const third = startCall(now);
      clock = 70;
      third();
      return currentCallLog();
    });
    expect(log).toMatchObject({ count: 3, busyMs: 50, open: 0 });
    expect(serverTiming(log ?? { count: 0, busyMs: 0, open: 0, openSince: 0 }, 75.04)).toBe(
      'healthydata;dur=50;desc="3 calls", total;dur=75',
    );
  });

  it('records nothing outside a request', () => {
    const end = startCall(() => 0);
    end();
    expect(currentCallLog()).toBeUndefined();
  });
});

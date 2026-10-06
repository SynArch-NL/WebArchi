import { describe, expect, it, vi } from 'vitest';

import { createHealthyDataClient } from '../src/healthydata/client.ts';

function fakeClock(...timestamps: number[]): () => number {
  let index = 0;
  return () => timestamps[Math.min(index++, timestamps.length - 1)] ?? 0;
}

describe('createHealthyDataClient', () => {
  it('reports up and probes /health on the configured base URL', async () => {
    const fetchStub = vi.fn<typeof fetch>(() =>
      Promise.resolve(new Response('{}', { status: 200 })),
    );
    const client = createHealthyDataClient({
      baseUrl: new URL('http://healthydata.test:3000/onedb'),
      timeoutMs: 1000,
      fetch: fetchStub,
      now: fakeClock(10, 22.46),
    });

    await expect(client.probeHealth()).resolves.toEqual({ status: 'up', durationMs: 12.5 });
    expect(fetchStub).toHaveBeenCalledOnce();
    expect(fetchStub.mock.calls[0]?.[0]).toEqual(
      new URL('http://healthydata.test:3000/onedb/health'),
    );
  });

  it('reports down with the HTTP status when HealthyData answers with an error', async () => {
    const client = createHealthyDataClient({
      baseUrl: new URL('http://healthydata.test:3000'),
      timeoutMs: 1000,
      fetch: () => Promise.resolve(new Response('unavailable', { status: 503 })),
      now: fakeClock(0, 5),
    });

    await expect(client.probeHealth()).resolves.toEqual({
      status: 'down',
      durationMs: 5,
      detail: 'HTTP 503',
    });
  });

  it('reports down with the network cause when HealthyData is unreachable', async () => {
    const client = createHealthyDataClient({
      baseUrl: new URL('http://healthydata.test:3000'),
      timeoutMs: 1000,
      fetch: () =>
        Promise.reject(new TypeError('fetch failed', { cause: new Error('connect ECONNREFUSED') })),
      now: fakeClock(0, 1),
    });

    await expect(client.probeHealth()).resolves.toMatchObject({
      status: 'down',
      detail: 'fetch failed: connect ECONNREFUSED',
    });
  });

  it('reports a timeout distinctly', async () => {
    const client = createHealthyDataClient({
      baseUrl: new URL('http://healthydata.test:3000'),
      timeoutMs: 1000,
      fetch: () => Promise.reject(new DOMException('The operation timed out.', 'TimeoutError')),
      now: fakeClock(0, 1000),
    });

    await expect(client.probeHealth()).resolves.toEqual({
      status: 'down',
      durationMs: 1000,
      detail: 'timeout',
    });
  });
});

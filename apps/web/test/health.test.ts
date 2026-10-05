import { describe, expect, it, vi } from 'vitest';

import { fetchHealth, toStatusItems, type HealthResponse } from '../src/health.ts';

const healthyResponse: HealthResponse = {
  status: 'ok',
  service: 'webarchi-app-api',
  revision: 'abc1234',
  dependencies: { healthyData: { status: 'up', durationMs: 4.2 } },
};

describe('fetchHealth', () => {
  it('returns the parsed health response', async () => {
    const fetchStub = vi.fn<typeof fetch>(() =>
      Promise.resolve(Response.json(healthyResponse, { status: 200 })),
    );

    await expect(fetchHealth(undefined, fetchStub)).resolves.toEqual({
      kind: 'loaded',
      health: healthyResponse,
    });
    expect(fetchStub.mock.calls[0]?.[0]).toBe('/api/health');
  });

  it('reports HTTP errors from the app-api', async () => {
    const result = await fetchHealth(undefined, () =>
      Promise.resolve(new Response('bad gateway', { status: 502 })),
    );

    expect(result).toEqual({ kind: 'error', message: 'App API answered HTTP 502' });
  });

  it('rejects responses that do not match the contract', async () => {
    const result = await fetchHealth(undefined, () =>
      Promise.resolve(Response.json({ status: 'fine' })),
    );

    expect(result).toEqual({
      kind: 'error',
      message: 'App API returned an unexpected health response',
    });
  });

  it('reports network failures', async () => {
    const result = await fetchHealth(undefined, () =>
      Promise.reject(new TypeError('Failed to fetch')),
    );

    expect(result).toEqual({ kind: 'error', message: 'Failed to fetch' });
  });
});

describe('toStatusItems', () => {
  it('shows both services as pending while loading', () => {
    expect(toStatusItems({ kind: 'loading' }).map((item) => item.state)).toEqual([
      'pending',
      'pending',
    ]);
  });

  it('shows a healthy system', () => {
    const items = toStatusItems({ kind: 'loaded', health: healthyResponse });

    expect(items).toEqual([
      expect.objectContaining({ id: 'app-api', state: 'ok', detail: 'Revision abc1234' }),
      expect.objectContaining({ id: 'healthydata', state: 'ok', summary: 'Reachable in 4.2 ms' }),
    ]);
  });

  it('shows HealthyData as the cause of a degraded app-api', () => {
    const items = toStatusItems({
      kind: 'loaded',
      health: {
        ...healthyResponse,
        status: 'degraded',
        dependencies: { healthyData: { status: 'down', durationMs: 5, detail: 'timeout' } },
      },
    });

    expect(items).toEqual([
      expect.objectContaining({ id: 'app-api', state: 'warning' }),
      expect.objectContaining({ id: 'healthydata', state: 'error', detail: 'timeout' }),
    ]);
  });

  it('marks HealthyData unknown when the app-api is unreachable', () => {
    const items = toStatusItems({ kind: 'error', message: 'Failed to fetch' });

    expect(items).toEqual([
      expect.objectContaining({ id: 'app-api', state: 'error', detail: 'Failed to fetch' }),
      expect.objectContaining({ id: 'healthydata', state: 'pending' }),
    ]);
  });
});

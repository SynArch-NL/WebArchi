import { afterEach, describe, expect, it, vi } from 'vitest';

import type { InstalledMetamodel } from '../src/metamodel/installed-metamodel.ts';
import { createMetamodelService } from '../src/metamodel/service.ts';

const INSTALLED = { contract: {}, matrix: {}, viewpoints: [] } as unknown as InstalledMetamodel;

afterEach(() => {
  vi.useRealTimers();
});

describe('createMetamodelService', () => {
  it('loads once and shares the result', async () => {
    const load = vi.fn(() => Promise.resolve(INSTALLED));
    const service = createMetamodelService(load);

    expect(service.status()).toEqual({ status: 'idle' });
    await expect(Promise.all([service.get(), service.get()])).resolves.toEqual([
      INSTALLED,
      INSTALLED,
    ]);
    await service.get();
    expect(load).toHaveBeenCalledOnce();
    expect(service.status().status).toBe('loaded');
  });

  it('does not cache a failure', async () => {
    const load = vi
      .fn<() => Promise<InstalledMetamodel>>()
      .mockRejectedValueOnce(new Error('HealthyData answered HTTP 500'))
      .mockResolvedValueOnce(INSTALLED);
    const service = createMetamodelService(load);

    await expect(service.get()).rejects.toThrow('HTTP 500');
    expect(service.status()).toMatchObject({
      status: 'failed',
      detail: 'HealthyData answered HTTP 500',
    });
    await expect(service.get()).resolves.toBe(INSTALLED);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('retries in the background until the metamodel is loaded', async () => {
    vi.useFakeTimers();
    const load = vi
      .fn<() => Promise<InstalledMetamodel>>()
      .mockRejectedValueOnce(new Error('not installed yet'))
      .mockRejectedValueOnce(new Error('not installed yet'))
      .mockResolvedValue(INSTALLED);
    const onLoaded = vi.fn();
    const onFailed = vi.fn();
    const service = createMetamodelService(load, { retryDelayMs: 1000, onLoaded, onFailed });

    service.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(service.status().status).toBe('failed');
    await vi.advanceTimersByTimeAsync(1000);
    await vi.advanceTimersByTimeAsync(1000);

    expect(load).toHaveBeenCalledTimes(3);
    expect(onFailed).toHaveBeenCalledTimes(2);
    expect(onLoaded).toHaveBeenCalledOnce();
    expect(service.status().status).toBe('loaded');
    await vi.advanceTimersByTimeAsync(10_000);
    expect(load).toHaveBeenCalledTimes(3);
  });

  it('stops retrying when stopped', async () => {
    vi.useFakeTimers();
    const load = vi.fn(() => Promise.reject(new Error('down')));
    const service = createMetamodelService(load, { retryDelayMs: 1000 });

    service.start();
    await vi.advanceTimersByTimeAsync(0);
    service.stop();
    await vi.advanceTimersByTimeAsync(5000);
    expect(load).toHaveBeenCalledOnce();
  });
});

// @vitest-environment happy-dom

// The event stream of an open model as the web follows it (ADR-0019): the messages handed to their
// handlers, the stream's ID on the tab's writes to the model and on nothing else, a lost connection
// that the browser restores, a refusal that reads the model again and tries later with a growing
// wait, the end of a deleted model's stream, and the comparison of last changes. What each answer to a
// read of the model says that it holds goes to the same handlers (#656).

import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import {
  FIRST_RETRY_MS,
  MAX_RETRY_MS,
  followModel,
  sameChange,
  streamOf,
  type ModelEventHandlers,
} from '../src/api/modelEvents.ts';
import { getApiModelsByModelId, postApiModelsByModelIdOperations } from '@webarchi/app-api-client';

import { api, nextEventSequence } from '../src/api/queries.ts';
import { FakeEventSource } from './fakeEventSource.ts';

const CHANGE = {
  by: 'https://synarch.nl/id/user/u1',
  at: '2026-11-17T10:00:00.000Z',
  operation: 'rename',
};

function recorder() {
  const calls: string[] = [];
  const handlers: ModelEventHandlers = {
    hello: (data, again) => calls.push(`hello ${data.stream} ${String(again)}`),
    change: (data) => calls.push(`change ${data.operations.join(',')}`),
    access: () => calls.push('access'),
    deleted: () => calls.push('deleted'),
    refused: () => calls.push('refused'),
    read: (last) => calls.push(`read ${last?.operation ?? 'null'}`),
  };
  return { calls, handlers };
}

function follow(modelId = 'm1', retryMs?: number) {
  const sources: FakeEventSource[] = [];
  const { calls, handlers } = recorder();
  const stop = followModel(modelId, handlers, {
    connect: (url) => {
      const source = new FakeEventSource(url);
      sources.push(source);
      return source;
    },
    ...(retryMs === undefined ? {} : { retryMs }),
  });
  const last = () => {
    const source = sources.at(-1);
    if (source === undefined) {
      throw new Error('no stream');
    }
    return source;
  };
  return { sources, calls, stop, last };
}

const server = setupServer();
beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
});
afterEach(() => {
  server.resetHandlers();
  server.events.removeAllListeners();
  vi.useRealTimers();
});
afterAll(() => {
  server.close();
});

describe('following a model', () => {
  it('opens the stream of the model and hands every message to its handler', () => {
    const { sources, calls, stop, last } = follow('a model');
    expect(sources.map((source) => source.url)).toEqual(['/api/models/a%20model/events']);
    last().emit('hello', { stream: 'S1', lastChange: null });
    last().emit('change', { lastChange: CHANGE, operations: ['setBounds', 'rename'] });
    last().emit('access', {});
    expect(calls).toEqual(['hello S1 false', 'change setBounds,rename', 'access']);
    expect(streamOf('a model')).toBe('S1');
    stop();
    expect(last().closed).toBe(true);
    expect(streamOf('a model')).toBeUndefined();
    last().emit('change', { lastChange: CHANGE, operations: ['rename'] });
    expect(calls).toHaveLength(3);
  });

  it('names its stream on every write of the tab to the model, and on nothing else', async () => {
    const { stop, last } = follow('m1');
    last().emit('hello', { stream: 'S2', lastChange: null });
    const seen: (string | null)[] = [];
    server.use(
      http.post('*/api/models/:modelId/operations', ({ request }) => {
        seen.push(request.headers.get('x-webarchi-stream'));
        return HttpResponse.json({});
      }),
      http.get('*/api/models/:modelId', ({ request }) => {
        seen.push(request.headers.get('x-webarchi-stream'));
        return HttpResponse.json({});
      }),
    );
    const operation = { type: 'setPurpose' as const, purpose: '', expected: 'v' };
    await postApiModelsByModelIdOperations({
      client: api,
      path: { modelId: 'm1' },
      body: { operation },
    });
    await postApiModelsByModelIdOperations({
      client: api,
      path: { modelId: 'm2' },
      body: { operation },
    });
    await getApiModelsByModelId({ client: api, path: { modelId: 'm1' } });
    stop();
    await postApiModelsByModelIdOperations({
      client: api,
      path: { modelId: 'm1' },
      body: { operation },
    });
    expect(seen).toEqual(['S2', null, null, null]);
  });

  it('tells what each answer to a read of the model holds, and when the read began', async () => {
    const holds = new Map([
      ['m1', JSON.stringify(CHANGE)],
      ['m2', JSON.stringify(CHANGE)],
    ]);
    server.use(
      http.get('*/api/models/:modelId', ({ params }) => {
        const held = holds.get(String(params.modelId));
        return HttpResponse.json(
          {},
          held === undefined ? {} : { headers: { 'x-webarchi-last-change': held } },
        );
      }),
    );
    const told: [last: unknown, before: boolean, after: boolean][] = [];
    const { handlers } = recorder();
    let [before, after] = [0, 0];
    const stop = followModel(
      'm1',
      { ...handlers, read: (last, began) => told.push([last, began > before, began < after]) },
      { connect: (url) => new FakeEventSource(url) },
    );
    const read = async (modelId: string) => {
      before = nextEventSequence();
      const call = getApiModelsByModelId({ client: api, path: { modelId } });
      // The request has begun once its interceptors ran, before any answer.
      await new Promise<void>((resolve) => {
        server.events.on('request:start', () => {
          after = nextEventSequence();
          resolve();
        });
      });
      expect((await call).data).toEqual({});
    };
    await read('m1');
    holds.set('m1', 'null');
    await read('m1');
    expect(told).toEqual([
      [CHANGE, true, true],
      [null, true, true],
    ]);
    // Not of another model, nor without the header or with one that is no JSON, nor after the end.
    await read('m2');
    holds.delete('m1');
    await read('m1');
    holds.set('m1', 'not JSON');
    await read('m1');
    stop();
    holds.set('m1', 'null');
    await read('m1');
    expect(told).toHaveLength(2);
  });

  it('waits for the browser after a lost connection, and says again on the next hello', () => {
    const { sources, calls, stop, last } = follow();
    last().emit('hello', { stream: 'S3', lastChange: CHANGE });
    last().fail(0);
    // The stream's ID names no stream until the next hello.
    expect(streamOf('m1')).toBeUndefined();
    last().emit('hello', { stream: 'S4', lastChange: CHANGE });
    expect(sources).toHaveLength(1);
    expect(calls).toEqual(['hello S3 false', 'hello S4 true']);
    expect(streamOf('m1')).toBe('S4');
    stop();
  });

  it('after a refusal reads the model again and tries later, with a wait that grows to a limit', () => {
    vi.useFakeTimers();
    const { sources, calls, stop, last } = follow('m1', 1000);
    last().fail(2);
    expect(calls).toEqual(['refused']);
    expect(last().closed).toBe(true);
    vi.advanceTimersByTime(999);
    expect(sources).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(sources).toHaveLength(2);
    last().fail(2);
    vi.advanceTimersByTime(1999);
    expect(sources).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(sources).toHaveLength(3);
    // A hello resets the wait.
    last().emit('hello', { stream: 'S5', lastChange: null });
    expect(calls.at(-1)).toBe('hello S5 true');
    last().fail(2);
    vi.advanceTimersByTime(1000);
    expect(sources).toHaveLength(4);
    stop();
    last().fail(2);
    vi.advanceTimersByTime(MAX_RETRY_MS);
    expect(sources).toHaveLength(4);
    expect(FIRST_RETRY_MS).toBeLessThanOrEqual(MAX_RETRY_MS);
  });

  it('stops at a deleted model and tries no more', () => {
    vi.useFakeTimers();
    const { sources, calls, last } = follow();
    last().emit('hello', { stream: 'S6', lastChange: null });
    last().emit('deleted', {});
    expect(calls).toEqual(['hello S6 false', 'deleted']);
    expect(last().closed).toBe(true);
    expect(streamOf('m1')).toBeUndefined();
    last().fail(2);
    vi.advanceTimersByTime(MAX_RETRY_MS);
    expect(sources).toHaveLength(1);
  });

  it('ignores a message whose data is not JSON', () => {
    const { calls, stop, last } = follow();
    last().send('hello', 'not JSON');
    last().send('change', 'not JSON');
    expect(calls).toEqual([]);
    stop();
  });
});

describe('the same change', () => {
  it('is the same actor, time, and operation; none is none', () => {
    expect(sameChange(CHANGE, { ...CHANGE })).toBe(true);
    expect(sameChange(CHANGE, { ...CHANGE, at: '2026-11-17T10:00:00.001Z' })).toBe(false);
    expect(sameChange(CHANGE, { ...CHANGE, by: 'someone else' })).toBe(false);
    expect(sameChange(CHANGE, { ...CHANGE, operation: 'move' })).toBe(false);
    expect(sameChange(undefined, null)).toBe(true);
    expect(sameChange(CHANGE, null)).toBe(false);
    expect(sameChange(undefined, CHANGE)).toBe(false);
  });
});

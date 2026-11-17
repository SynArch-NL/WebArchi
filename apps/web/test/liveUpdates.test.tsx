// @vitest-environment happy-dom

// Another tab's change in the open workbench (ADR-0019): the model's event stream opens with the
// workbench, a change is read again by what its operations can have changed (a rename the tree and
// the model, a move the views alone, with its last change in the model's details without a read),
// a hello with another last change reads everything, also when it comes before the first read, a
// changed grant the model with its access, a refused stream the model and a later try, and a
// deleted model sends the user back to the library saying it was deleted. The stream is a fake
// EventSource; the reads are the fixtures' (mocks/handlers.ts).

import { cleanup, fireEvent, waitFor } from '@testing-library/react';
import type { ModelDetails } from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { FIRST_RETRY_MS } from '../src/api/modelEvents.ts';
import { queryKeys } from '../src/api/queries.ts';
import { takeLostAccess } from '../src/library/lostAccess.ts';
import { Workbench } from '../src/workbench/Workbench.tsx';
import * as fixtures from './fixtures/archisurance.ts';
import { FakeEventSource } from './fakeEventSource.ts';
import { refused } from './mocks/handlers.ts';
import { renderWithProviders, server, useFixtureServer } from './render.tsx';

const offsetHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight');
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
    configurable: true,
    get: () => 4000,
  });
});
afterAll(() => {
  if (offsetHeight !== undefined) {
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', offsetHeight);
  }
});
useFixtureServer();

/** The paths of the reads since the last `forget`. */
let reads: string[] = [];
const onRequest = ({ request }: { request: Request }) => {
  if (request.method === 'GET') {
    reads.push(new URL(request.url).pathname);
  }
};
beforeEach(() => {
  window.localStorage.clear();
  FakeEventSource.opened.length = 0;
  vi.stubGlobal('EventSource', FakeEventSource);
  reads = [];
  server.events.on('request:start', onRequest);
});
afterEach(() => {
  server.events.removeListener('request:start', onRequest);
  cleanup();
  vi.unstubAllGlobals();
  window.location.hash = '';
  takeLostAccess();
});

const MODEL = `/api/models/${fixtures.MODEL_ID}`;
const CHANGE = {
  by: 'https://synarch.nl/id/user/someone-else',
  at: '2026-11-17T10:00:00.000Z',
  operation: 'rename',
};

const row = (title: string) => {
  const found = [...document.querySelectorAll<HTMLElement>('[role="treeitem"]')].find(
    (each) => each.title === title,
  );
  if (found === undefined) {
    throw new Error(`No tree row ${title}`);
  }
  return found;
};

/** The stream of the workbench, once it opened. */
function stream(): FakeEventSource {
  const source = FakeEventSource.opened.at(-1);
  if (source === undefined) {
    throw new Error('the workbench opened no stream');
  }
  return source;
}

/** The workbench with the Layered View open, its stream said hello, and the reads forgotten. */
async function openWorkbench() {
  const rendered = renderWithProviders(<Workbench modelId={fixtures.MODEL_ID} />);
  await waitFor(() => {
    expect(row('Layered View')).toBeTruthy();
  });
  fireEvent.click(row('Layered View'));
  fireEvent.doubleClick(row('Layered View'));
  await waitFor(() => {
    expect(reads.some((path) => path.startsWith(`${MODEL}/views/`))).toBe(true);
  });
  expect(stream().url).toBe(`${MODEL}/events`);
  stream().emit('hello', { stream: 'S1', lastChange: null });
  // Let the reads of the opening settle before counting.
  await new Promise((resolve) => setTimeout(resolve, 300));
  reads = [];
  return rendered;
}

const settled = () => new Promise((resolve) => setTimeout(resolve, 400));

describe("another tab's change in the open workbench", () => {
  it('a hello with the last change read reads nothing', async () => {
    await openWorkbench();
    await settled();
    expect(reads).toEqual([]);
  }, 30_000);

  it('a hello before the first read of the model compares when that read arrives', async () => {
    let answer: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      answer = resolve;
    });
    server.use(
      http.get('*/api/models/:modelId', async () => {
        await held;
        return HttpResponse.json(fixtures.model);
      }),
    );
    renderWithProviders(<Workbench modelId={fixtures.MODEL_ID} />);
    await waitFor(() => {
      expect(FakeEventSource.opened).toHaveLength(1);
    });
    // The stream tells a last change that the read under way began before.
    stream().emit('hello', { stream: 'S1', lastChange: CHANGE });
    answer();
    await waitFor(() => {
      expect(reads.filter((path) => path === MODEL).length).toBeGreaterThanOrEqual(2);
    });
  }, 30_000);

  it('a rename reads the tree, the model, and the open view again', async () => {
    await openWorkbench();
    stream().emit('change', { lastChange: CHANGE, operations: ['rename'] });
    await waitFor(() => {
      expect(reads).toContain(MODEL);
      expect(reads).toContain(`${MODEL}/tree`);
      expect(reads.some((path) => path.startsWith(`${MODEL}/views/`))).toBe(true);
    });
  }, 30_000);

  it('a move reads the views alone, and its last change goes into the model without a read', async () => {
    const { client } = await openWorkbench();
    const moved = { ...CHANGE, operation: 'setBounds' };
    stream().emit('change', { lastChange: moved, operations: ['setBounds'] });
    expect(
      client.getQueryData<ModelDetails>(queryKeys.model(fixtures.MODEL_ID))?.lastChange,
    ).toEqual(moved);
    await waitFor(() => {
      expect(reads.some((path) => path.startsWith(`${MODEL}/views/`))).toBe(true);
    });
    await settled();
    expect(reads.filter((path) => !path.startsWith(`${MODEL}/views/`))).toEqual([]);
  }, 30_000);

  it('a hello with another last change reads everything again', async () => {
    await openWorkbench();
    stream().emit('hello', { stream: 'S2', lastChange: CHANGE });
    await waitFor(() => {
      expect(reads).toContain(MODEL);
      expect(reads).toContain(`${MODEL}/tree`);
    });
  }, 30_000);

  it('a changed grant reads the model with its access, not the tree', async () => {
    await openWorkbench();
    stream().emit('access', {});
    await waitFor(() => {
      expect(reads).toContain(MODEL);
    });
    await settled();
    expect(reads).not.toContain(`${MODEL}/tree`);
  }, 30_000);

  it('a deleted model sends the user back to the library, saying it was deleted', async () => {
    await openWorkbench();
    server.use(
      http.get('*/api/models/:modelId', () =>
        refused(403, 'Forbidden', 'You have no access to this model'),
      ),
    );
    stream().emit('deleted', {});
    expect(stream().closed).toBe(true);
    await waitFor(() => {
      expect(window.location.hash).toBe('#/');
    });
    expect(takeLostAccess()).toEqual({ name: 'Archisurance', deleted: true });
  }, 30_000);

  it('a refused stream reads the model again, and tries again later until the workbench closes', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const { unmount } = await openWorkbench();
      const first = stream();
      first.fail(2);
      expect(first.closed).toBe(true);
      await waitFor(() => {
        expect(reads).toContain(MODEL);
      });
      expect(reads).not.toContain(`${MODEL}/tree`);
      // The next try comes after FIRST_RETRY_MS, as a new stream that opens with hello.
      await vi.advanceTimersByTimeAsync(FIRST_RETRY_MS);
      expect(FakeEventSource.opened.at(-1)).not.toBe(first);
      const second = stream();
      second.fail(2);
      unmount();
      await vi.advanceTimersByTimeAsync(FIRST_RETRY_MS * 4);
      expect(stream()).toBe(second);
    } finally {
      vi.useRealTimers();
    }
  }, 30_000);

  it('closes the stream when the workbench closes', async () => {
    const { unmount } = await openWorkbench();
    unmount();
    expect(stream().closed).toBe(true);
  }, 30_000);
});

// @vitest-environment happy-dom

// The system status below the model library (#328): read through the generated client, shown in
// the catalogue's texts, with a row for the app-api and one for HealthyData behind it. The
// `detail` of a dependency is not read; a read that fails and an answer that is no health answer
// say "Unavailable", whatever was read before.

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import type { HealthResponse } from '@webarchi/app-api-client';
import { http, HttpResponse, type JsonBodyType } from 'msw';
import { afterEach, describe, expect, it } from 'vitest';

import { healthOf, healthQuery, rowsOf } from '../src/health.ts';
import { StatusPanel } from '../src/StatusPanel.tsx';
import { refused } from './mocks/handlers.ts';
import { renderWithProviders, server, useFixtureServer } from './render.tsx';

useFixtureServer();
afterEach(cleanup);

const healthy: HealthResponse = {
  status: 'ok',
  service: 'webarchi-app-api',
  revision: 'abc1234',
  dependencies: {
    healthyData: { status: 'up', durationMs: 4.2 },
    metamodel: { status: 'loaded' },
  },
};

const answer = (body: JsonBodyType) => {
  server.use(http.get('*/api/health', () => HttpResponse.json(body)));
};

/** The rows of the panel: of each its mark and its texts. */
const rows = () => {
  const panel = screen.getByRole('region', { name: 'System status' });
  return within(panel)
    .getAllByRole('listitem')
    .map((row) => ({
      state: row.className,
      text: [...row.children].map((each) => each.textContent),
    }));
};

/** The rows once the app-api's row shows this summary. */
const rowsWith = async (summary: string) => {
  await waitFor(() => {
    expect(rows()[0]?.text[2]).toBe(summary);
  });
  return rows();
};

const UNAVAILABLE = (reason: string) => [
  { state: 'status status--error', text: ['', 'App API', 'Unavailable', reason] },
  {
    state: 'status status--pending',
    text: ['', 'HealthyData', 'Unknown while the App API is unavailable'],
  },
];

describe('the system status', () => {
  it('says that the app-api and HealthyData run, with the revision and the duration', async () => {
    answer(healthy);
    renderWithProviders(<StatusPanel />);
    // Until the answer is there.
    expect(rows()).toEqual([
      { state: 'status status--pending', text: ['', 'App API', 'Checking…'] },
      { state: 'status status--pending', text: ['', 'HealthyData', 'Checking…'] },
    ]);
    expect(await rowsWith('Running')).toEqual([
      {
        state: 'status status--ok',
        text: ['', 'App API', 'Running', 'webarchi-app-api, revision abc1234'],
      },
      { state: 'status status--ok', text: ['', 'HealthyData', 'Reachable in 4.2 ms'] },
    ]);
  });

  it('says that HealthyData is unreachable, and not why', async () => {
    answer({
      ...healthy,
      status: 'degraded',
      dependencies: {
        ...healthy.dependencies,
        healthyData: { status: 'down', durationMs: 5, detail: 'connect ECONNREFUSED 192.0.2.5' },
      },
    });
    renderWithProviders(<StatusPanel />);
    expect(await rowsWith('Running with degraded dependencies')).toEqual([
      {
        state: 'status status--warning',
        text: [
          '',
          'App API',
          'Running with degraded dependencies',
          'webarchi-app-api, revision abc1234',
        ],
      },
      { state: 'status status--error', text: ['', 'HealthyData', 'Unreachable from the App API'] },
    ]);
    expect(document.body.textContent).not.toContain('ECONNREFUSED');
  });

  it('leaves HealthyData unknown when the answer does not name it', async () => {
    for (const dependencies of [
      undefined,
      {},
      { healthyData: null },
      { healthyData: { status: 'fine', durationMs: 1 } },
      { healthyData: { status: 'up' } },
    ]) {
      answer({ status: 'ok', service: 'webarchi-app-api', revision: 'abc1234', dependencies });
      renderWithProviders(<StatusPanel />);
      expect(await rowsWith('Running'), JSON.stringify(dependencies)).toEqual([
        {
          state: 'status status--ok',
          text: ['', 'App API', 'Running', 'webarchi-app-api, revision abc1234'],
        },
        { state: 'status status--pending', text: ['', 'HealthyData', 'Unknown'] },
      ]);
      cleanup();
    }
  });

  it("says that the app-api is unavailable, with the refusal's reason", async () => {
    server.use(
      http.get('*/api/health', () => refused(503, 'Unavailable', 'The app-api is starting')),
    );
    renderWithProviders(<StatusPanel />);
    expect(await rowsWith('Unavailable')).toEqual(UNAVAILABLE('The app-api is starting'));
  });

  it('asks once: a read that fails is not read again before the panel says so', async () => {
    expect(healthQuery().retry).toBe(false);
    // With a client that reads a failed query again, as the page's does (main.tsx): the test's
    // own client reads none again, which would hide the query's own choice.
    let asked = 0;
    server.use(
      http.get('*/api/health', () => {
        asked += 1;
        return refused(503, 'Unavailable', 'The app-api is starting');
      }),
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: 1, retryDelay: 1 } } });
    try {
      render(
        <QueryClientProvider client={client}>
          <StatusPanel />
        </QueryClientProvider>,
      );
      expect(await rowsWith('Unavailable')).toEqual(UNAVAILABLE('The app-api is starting'));
      expect(asked).toBe(1);
    } finally {
      await client.cancelQueries();
      client.clear();
    }
  });

  it('says so when a later read fails, and shows nothing of the answer before it', async () => {
    answer(healthy);
    const { client } = renderWithProviders(<StatusPanel />);
    await rowsWith('Running');
    // What stands in front of the app-api answers for it.
    server.use(http.get('*/api/health', () => new HttpResponse('Bad gateway', { status: 502 })));
    await client.refetchQueries(healthQuery());
    const failed = await rowsWith('Unavailable');
    expect(failed.map((row) => row.state)).toEqual(UNAVAILABLE('').map((row) => row.state));
    expect(failed[1]).toEqual(UNAVAILABLE('')[1]);
    expect(failed[0]?.text).toHaveLength(4);
    expect(document.body.textContent).not.toContain('abc1234');
    expect(document.body.textContent).not.toContain('Reachable');
    // No connection at all.
    server.use(http.get('*/api/health', () => HttpResponse.error()));
    await client.refetchQueries(healthQuery());
    expect((await rowsWith('Unavailable'))[0]?.state).toBe('status status--error');
    expect(document.body.textContent).not.toContain('abc1234');
    // And it runs again.
    answer(healthy);
    await client.refetchQueries(healthQuery());
    expect((await rowsWith('Running'))[1]?.text[2]).toBe('Reachable in 4.2 ms');
  });

  it('takes an answer that is no health answer as no answer of the app-api', async () => {
    for (const body of [
      {},
      { status: 'fine', service: 's', revision: 'r' },
      { status: 'ok', service: 's' },
      { status: 'ok', revision: 'r' },
      [],
      'x',
      null,
      7,
    ]) {
      answer(body);
      renderWithProviders(<StatusPanel />);
      expect(await rowsWith('Unavailable'), JSON.stringify(body)).toEqual(
        UNAVAILABLE('The answer is not a health answer of the App API'),
      );
      cleanup();
    }
  });

  it('reads of an answer what the panel shows, and no detail', () => {
    expect(
      healthOf({
        ...healthy,
        dependencies: {
          ...healthy.dependencies,
          healthyData: { status: 'down', durationMs: 5, detail: 'why' },
        },
      }),
    ).toEqual({
      status: 'ok',
      service: 'webarchi-app-api',
      revision: 'abc1234',
      healthyData: { status: 'down', durationMs: 5 },
    });
  });

  it('marks the rows by the last read', () => {
    const read = healthOf(healthy);
    expect(rowsOf(undefined, false).appApi.state).toBe('pending');
    expect(rowsOf(undefined, true).appApi.state).toBe('error');
    expect(rowsOf(read, false).appApi.state).toBe('ok');
    expect(rowsOf('unexpected', false).appApi.state).toBe('error');
    // A read that failed counts, whatever the read before it answered.
    expect(rowsOf(read, true)).toEqual(rowsOf(undefined, true));
  });
});

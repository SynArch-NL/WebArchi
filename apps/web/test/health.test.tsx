// @vitest-environment happy-dom

// The system status below the model library (#328): read through the generated client, shown in
// the catalogue's texts, and from the three fields that say what answers and how it is. What the
// answer says of the app-api's dependencies is not shown.

import { cleanup, screen, within } from '@testing-library/react';
import type { HealthResponse } from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it } from 'vitest';

import { stateOf } from '../src/health.ts';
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

const answer = (body: Partial<HealthResponse>) => {
  server.use(http.get('*/api/health', () => HttpResponse.json(body)));
};

/** The row of the panel once it shows this summary: its mark, its texts. */
const rowWith = async (summary: string) => {
  const panel = screen.getByRole('region', { name: 'System status' });
  const row = (await within(panel).findByText(summary)).closest('li');
  if (row === null) {
    throw new Error('No row of the status');
  }
  return { state: row.className, text: [...row.children].map((each) => each.textContent) };
};

describe('the system status', () => {
  it('says that the app-api runs, with its service and revision', async () => {
    answer(healthy);
    renderWithProviders(<StatusPanel />);
    // Until the answer is there.
    expect(screen.getByText('Checking…')).toBeTruthy();
    expect(await rowWith('Running')).toEqual({
      state: 'status status--ok',
      text: ['', 'App API', 'Running', 'webarchi-app-api, revision abc1234'],
    });
  });

  it('says that the app-api runs degraded, and nothing of the dependency that fails', async () => {
    answer({
      ...healthy,
      status: 'degraded',
      dependencies: {
        ...healthy.dependencies,
        healthyData: { status: 'down', durationMs: 5, detail: 'connect ECONNREFUSED 10.0.0.5' },
      },
    });
    renderWithProviders(<StatusPanel />);
    expect(await rowWith('Running with degraded dependencies')).toEqual({
      state: 'status status--warning',
      text: [
        '',
        'App API',
        'Running with degraded dependencies',
        'webarchi-app-api, revision abc1234',
      ],
    });
    expect(document.body.textContent).not.toContain('ECONNREFUSED');
  });

  it('shows an answer that names no dependencies just the same', async () => {
    answer({ status: 'ok', service: 'webarchi-app-api', revision: 'abc1234' });
    renderWithProviders(<StatusPanel />);
    expect((await rowWith('Running')).text[3]).toBe('webarchi-app-api, revision abc1234');
  });

  it("says that the app-api is unavailable, with the refusal's reason", async () => {
    server.use(
      http.get('*/api/health', () => refused(503, 'Unavailable', 'The app-api is starting')),
    );
    renderWithProviders(<StatusPanel />);
    expect(await rowWith('Unavailable')).toEqual({
      state: 'status status--error',
      text: ['', 'App API', 'Unavailable', 'The app-api is starting'],
    });
  });

  it('marks the service by what is read of it', () => {
    expect(stateOf(undefined, false)).toBe('pending');
    expect(stateOf(undefined, true)).toBe('error');
    expect(stateOf(healthy, false)).toBe('ok');
    expect(stateOf({ ...healthy, status: 'degraded' }, false)).toBe('warning');
    // The last answer stays while a later read fails.
    expect(stateOf(healthy, true)).toBe('ok');
  });
});

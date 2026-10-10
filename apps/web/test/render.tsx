// Rendering a component of the web app in a test: with i18n, a fresh query client, and the MSW
// server of the recorded fixtures.

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { setupServer } from 'msw/node';
import type { ReactElement } from 'react';
import { afterAll, afterEach, beforeAll } from 'vitest';

import { startI18n } from '../src/i18n/index.ts';
import { handlers } from './mocks/handlers.ts';

startI18n();

export const server = setupServer(...handlers);

/** The query clients of the test that runs, whose reads end with it. */
const clients = new Set<QueryClient>();

/** Starts the fixture server for the tests of a file. */
export function useFixtureServer(): void {
  beforeAll(() => {
    server.listen({ onUnhandledFrame: 'error' });
  });
  afterEach(async () => {
    // A read still under way would otherwise reach the network once the server has closed.
    await Promise.all([...clients].map((client) => client.cancelQueries()));
    clients.forEach((client) => {
      client.clear();
    });
    clients.clear();
    server.resetHandlers();
  });
  afterAll(() => {
    server.close();
  });
}

export function renderWithProviders(element: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.add(client);
  return render(<QueryClientProvider client={client}>{element}</QueryClientProvider>);
}

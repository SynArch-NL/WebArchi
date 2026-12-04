// Rendering a component of the web app in a test: with i18n, a fresh query client, and the MSW
// server of the recorded fixtures.

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { configure, render } from '@testing-library/react';
import { setupServer } from 'msw/node';
import type { ReactElement } from 'react';
import { afterAll, afterEach, beforeAll, beforeEach } from 'vitest';

import { startI18n } from '../src/i18n/index.ts';
import type { ModelAccess } from '../src/workbench/WorkbenchContext.tsx';
import { resetShell } from '../src/shells/shell.ts';
import { handlers } from './mocks/handlers.ts';

startI18n();

// Under the load of the full check, which runs the tests of every package in parallel, the first
// render of the workbench took longer than Testing Library's default second of `waitFor` and
// `findBy`, and tests failed now and then, each in another place. A wait that succeeds ends as
// soon as it does, so only a failing wait takes longer.
configure({ asyncUtilTimeout: 5000 });

export const server = setupServer(...handlers);

/**
 * The standing of an owner of the model, who may do everything on it: what a test of a panel
 * gives the workbench or the editing that it renders by itself. The components take none by
 * default, and allow nothing without one (#328).
 */
export const OWNER: ModelAccess = { role: 'owner', manage: true };

/** The query clients of the test that runs, whose reads end with it. */
const clients = new Set<QueryClient>();

/** Starts the fixture server for the tests of a file. */
/**
 * The classic shell's screens: the browser remembers the classic shell, as a browser that
 * remembers none starts in Modern UI, the touch shell (touch-shell-plan §2.8).
 */
export function useClassicShell(): void {
  beforeEach(() => {
    window.localStorage.setItem('webarchi.shell', 'classic');
    resetShell();
  });
}

export function useFixtureServer(): void {
  beforeAll(() => {
    server.listen({ onUnhandledFrame: 'error' });
  });
  afterEach(async () => {
    // The next test starts with the history's state of a new page, before this test's screen goes:
    // the test DOM keeps a state across changes of the hash, which a browser does not, and an entry
    // of a layer of back (#220) would otherwise move the next test's page back.
    window.history.replaceState(null, '');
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
  // The client is handed back, for a test that reads the model again as an edit does.
  return Object.assign(
    render(<QueryClientProvider client={client}>{element}</QueryClientProvider>),
    { client },
  );
}

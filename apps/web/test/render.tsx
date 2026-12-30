// Rendering a component of the web app in a test: with i18n, a fresh query client, and the MSW
// server of the recorded fixtures.

import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { act, render } from '@testing-library/react';
import { setupServer } from 'msw/node';
import type { ReactElement } from 'react';
import { afterAll, afterEach, beforeAll, beforeEach } from 'vitest';

import { createQueryClient } from '../src/api/queryClient.ts';
import { takeDropped } from '../src/editing/droppedTyping.ts';
import { startI18n } from '../src/i18n/index.ts';
import type { ModelAccess } from '../src/workbench/WorkbenchContext.tsx';
import { resetShell } from '../src/shells/shell.ts';
import { handlers } from './mocks/handlers.ts';

startI18n();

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
  // What a field still held as the test before took its screens away is not for this one's to tell.
  beforeEach(() => {
    takeDropped();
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

/** Renders with a query client of its own, or with one that an earlier render of the test read with. */
export function renderWithProviders(
  element: ReactElement,
  client = createQueryClient({ retry: false }),
) {
  clients.add(client);
  // The client is handed back, for a test that reads the model again as an edit does.
  return Object.assign(
    render(<QueryClientProvider client={client}>{element}</QueryClientProvider>),
    { client },
  );
}

/** How many reads the query clients of the test that runs have under way. */
const fetching = () => [...clients].reduce((sum, client) => sum + client.isFetching(), 0);

const nextTask = () =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });

/**
 * Waits until the query clients of the test read nothing, and the screen drew what the last reads
 * answered: a wait for a state rather than a pause on the clock, which a busy machine can outlast
 * (#462). It waits inside `act`, so that what the answers draw is drawn before it ends, also when
 * React renders it in several tasks; the cache tells its observers on the next task after a read.
 * A read that what they draw starts is waited for too.
 */
export async function readsSettled(): Promise<void> {
  do {
    await act(async () => {
      while (fetching() > 0) {
        await nextTask();
      }
      await nextTask();
    });
  } while (fetching() > 0);
}

// @vitest-environment happy-dom

// A screen that fails while it is drawn (#328): the boundary shows what happened in its place, in
// the catalogue's texts, with the ways on; the failed screen is its user's and goes with the
// session's end and with a change of user; and a link with a broken escape fails nothing.

import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { lazy, Suspense, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../src/App.tsx';
import { ErrorBoundary, LoadError, loaded } from '../src/ErrorBoundary.tsx';
import { SessionGate, useSessionUser } from '../src/session/SessionGate.tsx';
import { SESSION_KEY } from '../src/session/session.ts';
import { session } from './fixtures/session.ts';
import { refused } from './mocks/handlers.ts';
import { renderWithProviders, server, useFixtureServer } from './render.tsx';

useFixtureServer();
/** Whether the screen below fails when it is drawn. */
let broken = false;
beforeEach(() => {
  broken = true;
  // React and the boundary report the error; the test keeps the output clean.
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.location.hash = '';
});

function Screen() {
  const user = useSessionUser();
  if (broken) {
    throw new Error('The screen broke');
  }
  return <p>{`The screen of ${user?.displayName ?? 'nobody'}`}</p>;
}

const TEXT =
  'WebArchi could not show this screen. The changes that you made were sent as you made them; one that was still being sent may not be stored. A text that you were still typing is lost, and so are the steps of Undo.';

describe('a screen that fails while it is drawn', () => {
  it('shows what happened in its place, and draws the screen anew on request', () => {
    renderWithProviders(
      <ErrorBoundary>
        <Screen />
      </ErrorBoundary>,
    );
    const alert = screen.getByRole('alert');
    expect([...alert.children].map((each) => each.textContent)).toEqual([
      'Something went wrong',
      TEXT,
      'The error: The screen broke',
      'Try againAll models',
    ]);
    // Still broken: the screen fails again, and the boundary holds again.
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(screen.getByRole('alert')).toBeTruthy();
    broken = false;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText('The screen of nobody')).toBeTruthy();
  });

  it('draws anew when the route changes, and goes to the library on request', async () => {
    window.location.hash = '#/models/m';
    renderWithProviders(
      <ErrorBoundary>
        <Screen />
      </ErrorBoundary>,
    );
    broken = false;
    fireEvent.click(screen.getByRole('button', { name: 'All models' }));
    expect(window.location.hash).toBe('#/');
    await waitFor(() => {
      expect(screen.queryByRole('alert')).toBeNull();
    });
    cleanup();

    // On the library's own route there is no change of route to wait for.
    broken = true;
    renderWithProviders(
      <ErrorBoundary>
        <Screen />
      </ErrorBoundary>,
    );
    broken = false;
    fireEvent.click(screen.getByRole('button', { name: 'All models' }));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('offers to load the page again for code that could not be loaded', async () => {
    // The import is refused once and would be answered from then on: React keeps the refusal,
    // so drawing anew asks the network no more and only the page loaded again can help.
    const importing = vi
      .fn<() => Promise<{ default: () => ReactNode }>>()
      .mockRejectedValueOnce(new TypeError('Failed to fetch dynamically imported module'))
      .mockResolvedValue({ default: () => <p>The loaded screen</p> });
    const Lazy = lazy(() => loaded(importing()));
    const reload = vi.fn();
    vi.stubGlobal('location', { hash: '', reload });
    renderWithProviders(
      <ErrorBoundary>
        <Suspense fallback={null}>
          <Lazy />
        </Suspense>
      </ErrorBoundary>,
    );
    const alert = await screen.findByRole('alert');
    expect([...alert.children].map((each) => each.textContent)).toEqual([
      'Something went wrong',
      'WebArchi could not load a part of itself, as happens after an update of WebArchi or without a connection. Reload the page to go on. The changes that you made were sent as you made them; one that was still being sent may not be stored.',
      'The error: Failed to fetch dynamically imported module',
      'Reload the page',
    ]);
    // The two ways on that cannot help are not offered.
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'All models' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Reload the page' }));
    expect(reload).toHaveBeenCalledTimes(1);
    expect(importing).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });

  it('takes an error of loaded code as any other, with its ways on', () => {
    expect(new LoadError(new Error('refused')).message).toBe('refused');
    expect(new LoadError('refused').cause).toBe('refused');
    // An error that is no failed import keeps "Try again" and has no reload.
    renderWithProviders(
      <ErrorBoundary>
        <Screen />
      </ErrorBoundary>,
    );
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Reload the page' })).toBeNull();
  });

  it("is its user's: it goes with a change of user, and with the session's end", async () => {
    const other = {
      ...session,
      user: { ...session.user, id: '5b1d7c1e-0000-4000-8000-000000000002', displayName: 'Another' },
    };
    const { client } = renderWithProviders(
      <SessionGate>
        <Screen />
      </SessionGate>,
    );
    expect((await screen.findByRole('alert')).textContent).toContain('The screen broke');
    // The session turns out to be another user's: that user's screens are drawn anew, and the
    // error of the user before is not theirs.
    broken = false;
    client.setQueryData(SESSION_KEY, { kind: 'signedIn', user: other.user });
    expect(await screen.findByText('The screen of Another')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();

    // A failed screen is replaced by the login when the session ends.
    broken = true;
    client.setQueryData(SESSION_KEY, { kind: 'signedIn', user: session.user });
    expect(await screen.findByRole('alert')).toBeTruthy();
    server.use(http.get('*/api/session', () => refused(401, 'Unauthenticated', 'Sign in first')));
    client.setQueryData(SESSION_KEY, { kind: 'anonymous', ended: true });
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeTruthy();
    expect(screen.queryByRole('alert', { name: 'Something went wrong' })).toBeNull();
    expect(screen.queryByText(/The screen broke/)).toBeNull();
  });
});

describe('a link with a broken escape', () => {
  it('shows the library in both shells, and fails nothing', async () => {
    server.use(http.get('*/api/session', () => HttpResponse.json(session)));
    for (const shell of ['classic', 'touch']) {
      window.localStorage.setItem('webarchi.shell', shell);
      const { resetShell } = await import('../src/shells/shell.ts');
      resetShell();
      window.location.hash = '#/models/%';
      broken = false;
      renderWithProviders(
        <ErrorBoundary>
          <App />
        </ErrorBoundary>,
      );
      expect(await screen.findByRole('heading', { name: 'Models' })).toBeTruthy();
      expect(screen.queryByRole('alert')).toBeNull();
      cleanup();
    }
    window.localStorage.clear();
  });
});

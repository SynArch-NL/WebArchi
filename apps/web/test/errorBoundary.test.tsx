// @vitest-environment happy-dom

// A screen that fails while it is drawn (#328): the boundary shows what happened in its place, in
// the catalogue's texts, with the ways on; the failed screen is its user's and goes with the
// session's end and with a change of user; and a link with a broken escape fails nothing.

import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../src/App.tsx';
import { ErrorBoundary } from '../src/ErrorBoundary.tsx';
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
  'WebArchi could not show this screen. The changes that you made are saved, as each one is when it is made. A text that you were still typing is lost, and so are the steps of Undo.';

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

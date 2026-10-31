// @vitest-environment happy-dom

// The session of the web app (ADR-0016, the slice `session`): the login in place of the screens
// without a session, with the hash route kept; the refusals of the login told apart; the forced
// change of the password; the user menu with signing out and out everywhere; and the return to the
// login when a later call answers 401.

import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it } from 'vitest';

import { App } from '../src/App.tsx';
import { SessionGate } from '../src/session/SessionGate.tsx';
import * as fixtures from './fixtures/archisurance.ts';
import { ADMIN_PASSWORD, session } from './fixtures/session.ts';
import { refused } from './mocks/handlers.ts';
import { renderWithProviders, server, useFixtureServer } from './render.tsx';

useFixtureServer();
afterEach(() => {
  cleanup();
  window.location.hash = '';
});

const withoutSession = () => {
  server.use(http.get('*/api/session', () => refused(401, 'Unauthenticated', 'Sign in first')));
};

const gate = () =>
  renderWithProviders(
    <SessionGate>
      <App />
    </SessionGate>,
  );

function signInAs(username: string, password: string) {
  fireEvent.change(screen.getByLabelText('Username'), { target: { value: username } });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: password } });
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
}

describe('the session', () => {
  it('shows the login in place of the library without a session, and the library with the user after it', async () => {
    withoutSession();
    gate();
    await screen.findByRole('heading', { name: 'Sign in' });
    expect(screen.queryByRole('heading', { name: 'Models' })).toBeNull();
    expect(screen.queryByText('Your session has ended. Sign in again to continue.')).toBeNull();
    signInAs('admin', ADMIN_PASSWORD);
    await screen.findByRole('heading', { name: 'Models' });
    expect(
      screen.getByRole('button', { name: 'Signed in as Administrator' }).textContent,
    ).toContain('Administrator');
  });

  it('keeps the route of a link to a model while the login shows, and opens it after', async () => {
    window.location.hash = `#/models/${fixtures.MODEL_ID}`;
    withoutSession();
    gate();
    await screen.findByRole('heading', { name: 'Sign in' });
    expect(window.location.hash).toBe(`#/models/${fixtures.MODEL_ID}`);
    signInAs('admin', ADMIN_PASSWORD);
    await screen.findByRole('heading', { level: 1, name: 'Archisurance' }, { timeout: 15_000 });
  }, 30_000);

  it('tells a wrong password, too many attempts, and an installation without users apart', async () => {
    withoutSession();
    gate();
    await screen.findByRole('heading', { name: 'Sign in' });
    signInAs('admin', 'not the password');
    expect((await screen.findByRole('alert')).textContent).toContain(
      'The username or the password is wrong.',
    );
    server.use(
      http.post('*/api/session', () => refused(429, 'TooManyAttempts', 'Try again later')),
    );
    signInAs('admin', ADMIN_PASSWORD);
    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain(
        'Too many attempts. Wait a minute, then try again.',
      );
    });
    server.use(http.post('*/api/session', () => refused(503, 'NoUsers', 'No user is stored')));
    signInAs('admin', ADMIN_PASSWORD);
    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toMatch(/This installation has no users yet/);
    });
    expect(screen.queryByRole('heading', { name: 'Models' })).toBeNull();
  });

  it('makes a user change the password first, and shows the library once it is changed', async () => {
    server.use(
      http.get('*/api/session', () =>
        HttpResponse.json({ ...session, user: { ...session.user, mustChangePassword: true } }),
      ),
    );
    gate();
    await screen.findByRole('heading', { name: 'Change Password' });
    expect(screen.getByRole('status').textContent).toContain(
      'Your password must be changed before you continue.',
    );
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Models' })).toBeNull();
    fireEvent.change(screen.getByLabelText('Current password'), {
      target: { value: ADMIN_PASSWORD },
    });
    fireEvent.change(screen.getByLabelText('New password'), {
      target: { value: 'a brand new password 1' },
    });
    fireEvent.change(screen.getByLabelText('Repeat the new password'), {
      target: { value: 'another one entirely' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Change' }));
    expect((await screen.findByRole('alert')).textContent).toContain(
      'The repeated password differs from the new one.',
    );
    fireEvent.change(screen.getByLabelText('Current password'), {
      target: { value: 'not the current one' },
    });
    fireEvent.change(screen.getByLabelText('Repeat the new password'), {
      target: { value: 'a brand new password 1' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Change' }));
    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('The current password is wrong.');
    });
    fireEvent.change(screen.getByLabelText('Current password'), {
      target: { value: ADMIN_PASSWORD },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Change' }));
    await screen.findByRole('heading', { name: 'Models' });
    expect(screen.queryByRole('heading', { name: 'Change Password' })).toBeNull();
  });

  it('signs out from the user menu, and out everywhere, back to the login', async () => {
    let endedEverywhere = 0;
    server.use(
      http.post('*/api/session/end-all', () => {
        endedEverywhere += 1;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const first = gate();
    fireEvent.click(await screen.findByRole('button', { name: 'Signed in as Administrator' }));
    const menu = screen.getByRole('menu', { name: 'Signed in as Administrator' });
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((item) => item.textContent),
      // The admin's menu starts with the administration (the slice `admin-users`).
    ).toEqual(['Users...', 'Change Password...', 'Sign Out Everywhere', 'Sign Out']);
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Sign Out' }));
    await screen.findByRole('heading', { name: 'Sign in' });
    expect(screen.queryByText('Your session has ended. Sign in again to continue.')).toBeNull();
    first.unmount();

    gate();
    fireEvent.click(await screen.findByRole('button', { name: 'Signed in as Administrator' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Sign Out Everywhere' }));
    await screen.findByRole('heading', { name: 'Sign in' });
    expect(endedEverywhere).toBe(1);
  });

  it('returns to the login with the route kept when a later call answers 401, and says why', async () => {
    window.location.hash = `#/models/${fixtures.MODEL_ID}`;
    server.use(
      http.get('*/api/models/:modelId', () =>
        refused(401, 'Unauthenticated', 'The session has expired'),
      ),
    );
    gate();
    await screen.findByRole('heading', { name: 'Sign in' }, { timeout: 15_000 });
    expect(screen.getByRole('status').textContent).toContain(
      'Your session has ended. Sign in again to continue.',
    );
    expect(window.location.hash).toBe(`#/models/${fixtures.MODEL_ID}`);
  }, 30_000);

  it('changes the password from the menu, with a way out', async () => {
    gate();
    fireEvent.click(await screen.findByRole('button', { name: 'Signed in as Administrator' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Change Password...' }));
    await screen.findByRole('heading', { name: 'Change Password' });
    expect(screen.queryByText('Your password must be changed before you continue.')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => {
      expect(screen.queryByRole('heading', { name: 'Change Password' })).toBeNull();
    });
    expect(screen.getByRole('heading', { name: 'Models' })).toBeDefined();
  });
});

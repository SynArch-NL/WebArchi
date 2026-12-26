// @vitest-environment happy-dom

// The session of the web app (ADR-0016, the slice `session`): the login in place of the screens
// without a session, with the hash route kept; the refusals of the login told apart; the forced
// change of the password; the user menu with signing out and out everywhere; the return to the
// login when a later call answers 401; and what the browser keeps of a user's models, which goes
// with the user's session however it ends (#301).

import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it } from 'vitest';

import { App } from '../src/App.tsx';
import { keepContentOf } from '../src/browserStorage.ts';
import { closeExchangeDialog, openExchangeExport } from '../src/exchange/exchangeDialogs.ts';
import { SessionGate } from '../src/session/SessionGate.tsx';
import { recentViews, rememberView } from '../src/touch/recentViews.ts';
import { heldCopy, holdCopy } from '../src/views/clipboard.ts';
import * as fixtures from './fixtures/archisurance.ts';
import { ADMIN_CODE, ADMIN_PASSWORD, session } from './fixtures/session.ts';
import { providerMethods, providerOnlyMethods } from './fixtures/sso.ts';
import { refused } from './mocks/handlers.ts';
import { renderWithProviders, server, useClassicShell, useFixtureServer } from './render.tsx';

useFixtureServer();
useClassicShell();
afterEach(() => {
  cleanup();
  window.location.hash = '';
});

const withoutSession = () => {
  server.use(http.get('*/api/session', () => refused(401, 'Unauthenticated', 'Sign in first')));
};

/** The refusal of an attempt beyond a limit, with the seconds to wait. */
const tooMany = (seconds: number) =>
  HttpResponse.json(
    { statusCode: 429, message: 'Try again later', code: 'TooManyAttempts' },
    { status: 429, headers: { 'retry-after': String(seconds) } },
  );

const gate = () =>
  renderWithProviders(
    <SessionGate>
      <App />
    </SessionGate>,
  );

function signInAs(email: string, password: string) {
  fireEvent.change(screen.getByLabelText('E-mail address'), { target: { value: email } });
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
    signInAs('Admin@WebArchi-smoke.test', ADMIN_PASSWORD);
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
    signInAs('Admin@WebArchi-smoke.test', ADMIN_PASSWORD);
    await screen.findByRole('heading', { level: 1, name: 'Archisurance' });
  });

  it('tells a wrong password, too many attempts, and an installation without users apart', async () => {
    withoutSession();
    gate();
    await screen.findByRole('heading', { name: 'Sign in' });
    signInAs('Admin@WebArchi-smoke.test', 'not the password');
    expect((await screen.findByRole('alert')).textContent).toContain(
      'The e-mail address or the password is wrong.',
    );
    server.use(
      http.post('*/api/session', () => refused(429, 'TooManyAttempts', 'Try again later')),
    );
    signInAs('Admin@WebArchi-smoke.test', ADMIN_PASSWORD);
    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain(
        'Too many attempts. Wait a minute, then try again.',
      );
    });
    server.use(http.post('*/api/session', () => refused(503, 'NoUsers', 'No user is stored')));
    signInAs('Admin@WebArchi-smoke.test', ADMIN_PASSWORD);
    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toMatch(/This installation has no users yet/);
    });
    expect(screen.queryByRole('heading', { name: 'Models' })).toBeNull();
  });

  it('signs in with a code mailed to the address instead of the password (ADR-0017)', async () => {
    withoutSession();
    const asked: unknown[] = [];
    server.use(
      http.post('*/api/session/code', async ({ request }) => {
        asked.push(await request.json());
        return HttpResponse.json({ message: 'on its way' }, { status: 202 });
      }),
    );
    gate();
    await screen.findByRole('heading', { name: 'Sign in' });
    const instead = screen.getByRole<HTMLButtonElement>('button', {
      name: 'E-mail Me a Code Instead',
    });
    expect(instead.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('E-mail address'), {
      target: { value: ' admin@webarchi-smoke.test ' },
    });
    fireEvent.click(instead);
    await screen.findByRole('heading', { name: 'Enter your code' });
    expect(asked).toEqual([{ email: 'admin@webarchi-smoke.test' }]);
    expect(screen.getByRole('status').textContent).toBe(
      'We sent a code to admin@webarchi-smoke.test. It is valid for ten minutes.',
    );
    fireEvent.change(screen.getByLabelText('Code'), { target: { value: '00000000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'The code is wrong or no longer valid.',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Send Another Code' }));
    await screen.findByText('A new code is on its way; the one before no longer works.');
    expect(asked).toHaveLength(2);
    fireEvent.change(screen.getByLabelText('Code'), { target: { value: ADMIN_CODE } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await screen.findByRole('heading', { name: 'Models' });
  });

  it('takes a code of eight digits, grouped or not, and sends no other (#296)', async () => {
    withoutSession();
    const sent: unknown[] = [];
    server.use(
      http.post('*/api/session/code/verify', async ({ request }) => {
        sent.push(await request.json());
        return HttpResponse.json(session);
      }),
    );
    gate();
    await screen.findByRole('heading', { name: 'Sign in' });
    fireEvent.change(screen.getByLabelText('E-mail address'), {
      target: { value: 'admin@webarchi-smoke.test' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'E-mail Me a Code Instead' }));
    await screen.findByRole('heading', { name: 'Enter your code' });
    // Six digits, as the codes mailed before had: told apart from a wrong code, and not sent.
    fireEvent.change(screen.getByLabelText('Code'), { target: { value: '246810' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'A code has eight digits. Enter the one in the newest mail, or send another one.',
    );
    expect(sent).toEqual([]);
    fireEvent.change(screen.getByLabelText('Code'), { target: { value: ' 2468 1012 ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await screen.findByRole('heading', { name: 'Models' });
    expect(sent).toEqual([{ email: 'admin@webarchi-smoke.test', code: ADMIN_CODE }]);
  });

  it('tells the wait after too many attempts, as the app-api names it (#296)', async () => {
    withoutSession();
    gate();
    await screen.findByRole('heading', { name: 'Sign in' });
    fireEvent.change(screen.getByLabelText('E-mail address'), {
      target: { value: 'admin@webarchi-smoke.test' },
    });
    for (const [seconds, wait] of [
      [1, 'Wait a minute, then try again.'],
      [60, 'Wait a minute, then try again.'],
      [61, 'Try again in 2 minutes.'],
      [15 * 60, 'Try again in 15 minutes.'],
      [119 * 60, 'Try again in 119 minutes.'],
      [119 * 60 + 1, 'Try again in 2 hours.'],
      [23 * 60 * 60 + 1, 'Try again in 24 hours.'],
    ] as const) {
      server.use(http.post('*/api/session/code', () => tooMany(seconds)));
      fireEvent.click(screen.getByRole('button', { name: 'E-mail Me a Code Instead' }));
      await waitFor(() => {
        expect(screen.getByRole('alert').textContent).toBe(`Too many attempts. ${wait}`);
      });
    }
  });

  it.each([
    { entered: '246810', said: /^A code has eight digits\./ },
    { entered: '00000000', said: /^The code is wrong or no longer valid\.$/ },
  ])(
    'tells the wait of a refused Send Another Code, and nothing of the code $entered tried before it (#296)',
    async ({ entered, said }) => {
      withoutSession();
      gate();
      await screen.findByRole('heading', { name: 'Sign in' });
      fireEvent.change(screen.getByLabelText('E-mail address'), {
        target: { value: 'admin@webarchi-smoke.test' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'E-mail Me a Code Instead' }));
      await screen.findByRole('heading', { name: 'Enter your code' });
      const tryCode = async () => {
        fireEvent.change(screen.getByLabelText('Code'), { target: { value: entered } });
        fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
        await waitFor(() => {
          expect(screen.getByRole('alert').textContent).toMatch(said);
        });
      };
      await tryCode();
      server.use(http.post('*/api/session/code', () => tooMany(80_000)));
      fireEvent.click(screen.getByRole('button', { name: 'Send Another Code' }));
      await waitFor(() => {
        expect(screen.getByRole('alert').textContent).toBe(
          'Too many attempts. Try again in 23 hours.',
        );
      });
      expect(screen.queryByText(/A new code is on its way/)).toBeNull();
      // A request that is taken leaves no message about the code before it either.
      await tryCode();
      server.use(
        http.post('*/api/session/code', () =>
          HttpResponse.json({ message: 'on its way' }, { status: 202 }),
        ),
      );
      fireEvent.click(screen.getByRole('button', { name: 'Send Another Code' }));
      await screen.findByText('A new code is on its way; the one before no longer works.');
      expect(screen.queryByRole('alert')).toBeNull();
    },
  );

  it('asks a password sign-in with an unverified address for the mailed code, and says why', async () => {
    withoutSession();
    server.use(
      http.post('*/api/session', () =>
        refused(
          403,
          'EmailNotVerified',
          'The address is not verified yet; a code was mailed to it',
        ),
      ),
    );
    gate();
    await screen.findByRole('heading', { name: 'Sign in' });
    signInAs('admin@webarchi-smoke.test', ADMIN_PASSWORD);
    await screen.findByRole('heading', { name: 'Enter your code' });
    expect(screen.getByRole('status').textContent).toContain(
      'Your e-mail address is not verified yet. We sent a code to admin@webarchi-smoke.test',
    );
    fireEvent.change(screen.getByLabelText('Code'), { target: { value: ADMIN_CODE } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await screen.findByRole('heading', { name: 'Models' });
  });

  it('tells that an installation without mail cannot send a code', async () => {
    withoutSession();
    server.use(
      http.post('*/api/session/code', () =>
        refused(503, 'MailUnavailable', 'This installation sends no mail'),
      ),
    );
    gate();
    await screen.findByRole('heading', { name: 'Sign in' });
    fireEvent.change(screen.getByLabelText('E-mail address'), {
      target: { value: 'admin@webarchi-smoke.test' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'E-mail Me a Code Instead' }));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'This installation sends no mail, so signing in by code is not available.',
    );
    expect(screen.getByRole('heading', { name: 'Sign in' })).toBeDefined();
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

  it.each([
    { shown: 'required after the sign-in', mustChangePassword: true },
    { shown: 'opened from the menu', mustChangePassword: false },
  ])(
    'tells the wait after too many attempts in the dialog $shown, as the sign-in screen does (#296)',
    async ({ mustChangePassword }) => {
      server.use(
        http.get('*/api/session', () =>
          HttpResponse.json({ ...session, user: { ...session.user, mustChangePassword } }),
        ),
      );
      gate();
      if (!mustChangePassword) {
        fireEvent.click(await screen.findByRole('button', { name: 'Signed in as Administrator' }));
        fireEvent.click(screen.getByRole('menuitem', { name: 'Change Password...' }));
      }
      await screen.findByRole('heading', { name: 'Change Password' });
      fireEvent.change(screen.getByLabelText('Current password'), {
        target: { value: ADMIN_PASSWORD },
      });
      for (const field of ['New password', 'Repeat the new password']) {
        fireEvent.change(screen.getByLabelText(field), {
          target: { value: 'a brand new password 1' },
        });
      }
      for (const [seconds, wait] of [
        [840, 'Try again in 14 minutes.'],
        [1, 'Wait a minute, then try again.'],
      ] as const) {
        server.use(http.post('*/api/session/password', () => tooMany(seconds)));
        fireEvent.click(screen.getByRole('button', { name: 'Change' }));
        await waitFor(() => {
          expect(screen.getByRole('alert').textContent).toBe(`Too many attempts. ${wait}`);
        });
      }
    },
  );

  it('asks no current password after a sign-in by code, also for a required change (ADR-0017)', async () => {
    let sent: { currentPassword?: string; newPassword?: string } | undefined;
    server.use(
      http.get('*/api/session', () =>
        HttpResponse.json({
          ...session,
          user: { ...session.user, mustChangePassword: true, currentPasswordRequired: false },
        }),
      ),
      http.post('*/api/session/password', async ({ request }) => {
        sent = (await request.json()) as typeof sent;
        return HttpResponse.json(session);
      }),
    );
    gate();
    await screen.findByRole('heading', { name: 'Change Password' });
    expect(screen.queryByLabelText('Current password')).toBeNull();
    expect(
      screen.getByText(
        'You signed in with a code from your mail, so your current password is not needed.',
      ),
    ).toBeTruthy();
    fireEvent.change(screen.getByLabelText('New password'), {
      target: { value: 'a brand new password 1' },
    });
    fireEvent.change(screen.getByLabelText('Repeat the new password'), {
      target: { value: 'a brand new password 1' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Change' }));
    await screen.findByRole('heading', { name: 'Models' });
    expect(sent).toEqual({ newPassword: 'a brand new password 1' });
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
    ).toEqual(['Users...', 'Modern UI', 'Change Password...', 'Sign Out Everywhere', 'Sign Out']);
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
    await screen.findByRole('heading', { name: 'Sign in' });
    expect(screen.getByRole('status').textContent).toContain(
      'Your session has ended. Sign in again to continue.',
    );
    expect(window.location.hash).toBe(`#/models/${fixtures.MODEL_ID}`);
  });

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

describe('the sign-in through the provider (iteration 20b)', () => {
  const withProvider = (offered = providerMethods) => {
    server.use(http.get('*/api/session/methods', () => HttpResponse.json(offered)));
  };

  it('offers the provider beside the password and the code, with the route kept in its link', async () => {
    window.location.hash = `#/models/${fixtures.MODEL_ID}`;
    withoutSession();
    withProvider();
    gate();
    const link = await screen.findByRole('link', { name: 'Sign in with Mock provider' });
    expect(link.getAttribute('href')).toBe(
      `/api/session/oidc/start?return=${encodeURIComponent(`#/models/${fixtures.MODEL_ID}`)}`,
    );
    expect(screen.getByLabelText('Password')).toBeDefined();
    expect(screen.getByRole('button', { name: 'E-mail Me a Code Instead' })).toBeDefined();
  });

  it('says why a sign-in through the provider returned, once, and cleans the route', async () => {
    window.location.hash = '#/?sso=unlinked';
    withoutSession();
    withProvider();
    gate();
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Your Mock provider account is not linked to a user here yet. An administrator can link it: your attempt is in their list.',
    );
    await waitFor(() => {
      expect(window.location.hash).toBe('#/');
    });
    expect(
      screen.getByRole('link', { name: 'Sign in with Mock provider' }).getAttribute('href'),
    ).toBe('/api/session/oidc/start?return=%23%2F');
  });

  it('offers the provider alone when the local login is off, with the password behind the break-glass', async () => {
    withoutSession();
    withProvider(providerOnlyMethods);
    server.use(
      http.post('*/api/session', () =>
        refused(403, 'LocalLoginOff', 'The password and code logins are off'),
      ),
    );
    gate();
    await screen.findByRole('link', { name: 'Sign in with Mock provider' });
    expect(screen.queryByLabelText('Password')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Sign in with a password instead' }));
    expect(screen.getByLabelText('Password')).toBeDefined();
    expect(screen.queryByRole('button', { name: 'E-mail Me a Code Instead' })).toBeNull();
    signInAs('someone@example.org', 'a password');
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Signing in with a password or a code is off here. Use Mock provider.',
    );
  });

  it('says when the ways to sign in cannot be read, and offers to try again', async () => {
    withoutSession();
    let failures = 0;
    server.use(
      http.get('*/api/session/methods', () => {
        failures += 1;
        return failures === 1
          ? refused(503, 'Unavailable', 'The app-api is starting')
          : HttpResponse.json(providerMethods);
      }),
    );
    gate();
    expect((await screen.findByRole('alert')).textContent).toContain(
      'The ways to sign in could not be read: The app-api is starting',
    );
    expect(screen.queryByLabelText('Password')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByRole('link', { name: 'Sign in with Mock provider' });
    expect(screen.getByLabelText('Password')).toBeDefined();
  });

  it('hides the code where no mail is sent', async () => {
    withoutSession();
    withProvider({ ...providerMethods, code: false, provider: null });
    gate();
    await screen.findByRole('heading', { name: 'Sign in' });
    expect(screen.queryByRole('button', { name: 'E-mail Me a Code Instead' })).toBeNull();
    expect(screen.getByText('Sign in with your e-mail address and your password.')).toBeDefined();
    expect(screen.queryByRole('link', { name: /Sign in with/ })).toBeNull();
  });

  it('says in the menu that the session came through the provider, and offers no password to a user without one', async () => {
    withProvider();
    server.use(
      http.get('*/api/session', () =>
        HttpResponse.json({
          ...session,
          user: {
            ...session.user,
            hasPassword: false,
            currentPasswordRequired: true,
            level: 'user',
            signedInWith: 'provider',
          },
        }),
      ),
    );
    gate();
    fireEvent.click(await screen.findByRole('button', { name: 'Signed in as Administrator' }));
    const menu = screen.getByRole('menu', { name: 'Signed in as Administrator' });
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((item) => item.textContent),
    ).toEqual(['Signed in through Mock provider', 'Modern UI', 'Sign Out Everywhere', 'Sign Out']);
    expect(
      within(menu)
        .getByRole('menuitem', { name: 'Signed in through Mock provider' })
        .getAttribute('aria-disabled'),
    ).toBe('true');
  });

  it('offers a first password to a user without one where the session says that the change needs none', async () => {
    server.use(
      http.get('*/api/session', () =>
        HttpResponse.json({
          ...session,
          user: {
            ...session.user,
            hasPassword: false,
            currentPasswordRequired: false,
            signedInWith: 'code',
          },
        }),
      ),
    );
    gate();
    fireEvent.click(await screen.findByRole('button', { name: 'Signed in as Administrator' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Set Password...' }));
    const dialog = await screen.findByRole('dialog', { name: 'Set Password' });
    expect(within(dialog).queryByLabelText('Current password')).toBeNull();
  });

  it('offers no password where the session says the local login does not take the user', async () => {
    withProvider(providerOnlyMethods);
    server.use(
      http.get('*/api/session', () =>
        HttpResponse.json({ ...session, user: { ...session.user, localLogin: false } }),
      ),
    );
    gate();
    fireEvent.click(await screen.findByRole('button', { name: 'Signed in as Administrator' }));
    const menu = screen.getByRole('menu', { name: 'Signed in as Administrator' });
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((item) => item.textContent),
    ).toEqual(['Users...', 'Modern UI', 'Sign Out Everywhere', 'Sign Out']);
  });
});

describe("what the browser keeps of a user's models (#301)", () => {
  const USER_KEY = 'webarchi.session.user';
  const COPY_KEY = 'webarchi.clipboard';
  const OTHER = {
    ...session,
    user: {
      ...session.user,
      id: '5b1d7c1e-0000-4000-8000-000000000002',
      iri: 'https://synarch.nl/id/user/5b1d7c1e-0000-4000-8000-000000000002',
      email: 'other@webarchi-smoke.test',
      displayName: 'Another user',
      level: 'user' as const,
    },
  };
  const snapshot = {
    model: fixtures.MODEL_ID,
    viewClass: 'ArchimateDiagramModel',
    objects: [],
    connections: [],
    concepts: [],
    profiles: [],
  };
  /** What the signed-in user leaves in the browser: a copy, and a view opened last. */
  function copyAndOpen() {
    holdCopy(snapshot);
    rememberView(fixtures.MODEL_ID, '4056');
    expect(window.localStorage.getItem(COPY_KEY)).not.toBeNull();
  }
  function expectNothingKept() {
    expect(heldCopy()).toBeUndefined();
    expect(window.localStorage.getItem(COPY_KEY)).toBeNull();
    expect(recentViews(fixtures.MODEL_ID)).toEqual([]);
  }
  /** The session routes answer as for the other user from here on. */
  const asOther = () => {
    server.use(
      http.get('*/api/session', () => HttpResponse.json(OTHER)),
      http.post('*/api/session', () => HttpResponse.json(OTHER)),
    );
  };

  afterEach(() => {
    // The page of the next test holds nobody's content, in its memory and in the storage.
    keepContentOf(undefined);
    closeExchangeDialog();
    window.localStorage.clear();
  });

  it('removes the copy at the sign-out, so that the next user of the browser cannot paste it', async () => {
    gate();
    await screen.findByRole('button', { name: 'Signed in as Administrator' });
    expect(window.localStorage.getItem(USER_KEY)).toBe(session.user.id);
    copyAndOpen();
    fireEvent.click(screen.getByRole('button', { name: 'Signed in as Administrator' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Sign Out' }));
    await screen.findByRole('heading', { name: 'Sign in' });
    expectNothingKept();
    expect(window.localStorage.getItem(USER_KEY)).toBeNull();
    // The shell that the browser shows is a preference, which stays.
    expect(window.localStorage.getItem('webarchi.shell')).toBe('classic');

    asOther();
    signInAs(OTHER.user.email, 'the password of another');
    await screen.findByRole('button', { name: 'Signed in as Another user' });
    expectNothingKept();
    expect(window.localStorage.getItem(USER_KEY)).toBe(OTHER.user.id);
  });

  it('removes it at the sign-out everywhere', async () => {
    gate();
    fireEvent.click(await screen.findByRole('button', { name: 'Signed in as Administrator' }));
    copyAndOpen();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Sign Out Everywhere' }));
    await screen.findByRole('heading', { name: 'Sign in' });
    expectNothingKept();
  });

  it('removes it when a later call answers 401', async () => {
    gate();
    await screen.findByRole('heading', { name: 'Models' });
    copyAndOpen();
    server.use(
      http.get('*/api/models/:modelId', () =>
        refused(401, 'Unauthenticated', 'The session has expired'),
      ),
    );
    window.location.hash = `#/models/${fixtures.MODEL_ID}`;
    window.dispatchEvent(new Event('hashchange'));
    await screen.findByRole('heading', { name: 'Sign in' });
    expect(screen.getByRole('status').textContent).toContain(
      'Your session has ended. Sign in again to continue.',
    );
    expectNothingKept();
    expect(window.localStorage.getItem(USER_KEY)).toBeNull();
  });

  it('removes it when the page loads without a session, as after one that expired', async () => {
    window.localStorage.setItem(USER_KEY, session.user.id);
    copyAndOpen();
    withoutSession();
    gate();
    await screen.findByRole('heading', { name: 'Sign in' });
    expectNothingKept();
    expect(window.localStorage.getItem(USER_KEY)).toBeNull();
  });

  it('removes it when the page loads as another user, as on the return from the provider', async () => {
    window.localStorage.setItem(USER_KEY, session.user.id);
    copyAndOpen();
    asOther();
    gate();
    await screen.findByRole('button', { name: 'Signed in as Another user' });
    expectNothingKept();
    expect(window.localStorage.getItem(USER_KEY)).toBe(OTHER.user.id);
  });

  it('removes what a browser kept before it named the user of its content', async () => {
    copyAndOpen();
    expect(window.localStorage.getItem(USER_KEY)).toBeNull();
    gate();
    await screen.findByRole('button', { name: 'Signed in as Administrator' });
    expectNothingKept();
  });

  it('keeps it for the same user: on a reload, in another tab, and through a change of the password', async () => {
    window.localStorage.setItem(USER_KEY, session.user.id);
    copyAndOpen();
    gate();
    fireEvent.click(await screen.findByRole('button', { name: 'Signed in as Administrator' }));
    expect(heldCopy()?.snapshot.model).toBe(fixtures.MODEL_ID);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Change Password...' }));
    await screen.findByRole('heading', { name: 'Change Password' });
    fireEvent.change(screen.getByLabelText('Current password'), {
      target: { value: ADMIN_PASSWORD },
    });
    fireEvent.change(screen.getByLabelText('New password'), {
      target: { value: 'a brand new password 1' },
    });
    fireEvent.change(screen.getByLabelText('Repeat the new password'), {
      target: { value: 'a brand new password 1' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Change' }));
    await waitFor(() => {
      expect(screen.queryByRole('heading', { name: 'Change Password' })).toBeNull();
    });
    expect(heldCopy()?.snapshot.model).toBe(fixtures.MODEL_ID);
    expect(recentViews(fixtures.MODEL_ID)).toEqual(['4056']);
    expect(window.localStorage.getItem(USER_KEY)).toBe(session.user.id);
  });

  it('follows a sign-out and a sign-in as another user in another tab of the browser', async () => {
    const { client } = gate();
    await screen.findByRole('heading', { name: 'Models' });
    await screen.findByRole('link', { name: 'Open Archisurance' });
    copyAndOpen();
    const read = () =>
      client
        .getQueryCache()
        .findAll()
        .map((query) => query.queryKey[0])
        .filter((key) => key !== 'session');
    expect(read()).not.toEqual([]);

    // The other tab signs out: the cookie is gone for this page too.
    withoutSession();
    window.localStorage.removeItem(COPY_KEY);
    window.dispatchEvent(new StorageEvent('storage', { key: COPY_KEY }));
    window.localStorage.removeItem(USER_KEY);
    window.dispatchEvent(new StorageEvent('storage', { key: USER_KEY }));
    // At once, before the session is read again: nothing that the user read or copied is kept.
    expect(read()).toEqual([]);
    expect(heldCopy()).toBeUndefined();
    await screen.findByRole('heading', { name: 'Sign in' });
    expect(screen.queryByRole('heading', { name: 'Models' })).toBeNull();
    // The screens that went read nothing again on their way out.
    expect(read()).toEqual([]);

    // The other tab signs in as another user: this page shows that user's screens.
    asOther();
    window.localStorage.setItem(USER_KEY, OTHER.user.id);
    window.dispatchEvent(new StorageEvent('storage', { key: USER_KEY }));
    await screen.findByRole('button', { name: 'Signed in as Another user' });
    expect(window.localStorage.getItem(USER_KEY)).toBe(OTHER.user.id);
  });

  it("drops what the page read when its session turns out to be another user's", async () => {
    const { client } = gate();
    await screen.findByRole('link', { name: 'Open Archisurance' });
    copyAndOpen();
    client.setQueryData(['read by the user before'], 'theirs');
    asOther();
    await client.refetchQueries({ queryKey: ['session'], exact: true });
    await screen.findByRole('button', { name: 'Signed in as Another user' });
    expect(client.getQueryData(['read by the user before'])).toBeUndefined();
    expectNothingKept();
    // The same user's session, read again, drops nothing.
    client.setQueryData(['read by this user'], 'theirs');
    await client.refetchQueries({ queryKey: ['session'], exact: true });
    expect(client.getQueryData(['read by this user'])).toBe('theirs');
  });

  it("forgets the first user's copy on a page that heard nothing of the change of user", async () => {
    const { client } = gate();
    await screen.findByRole('button', { name: 'Signed in as Administrator' });
    copyAndOpen();
    // In another document of the browser the first user signs out and another signs in. No
    // `storage` event of it reaches this page.
    window.localStorage.removeItem(COPY_KEY);
    window.localStorage.removeItem(`webarchi.touch.recentViews.${fixtures.MODEL_ID}`);
    window.localStorage.setItem(USER_KEY, OTHER.user.id);
    asOther();
    // The page reads its session, as when the window regains the focus.
    await client.refetchQueries({ queryKey: ['session'], exact: true });
    await screen.findByRole('button', { name: 'Signed in as Another user' });
    expectNothingKept();
    expect(window.localStorage.getItem(USER_KEY)).toBe(OTHER.user.id);
  });

  it('builds the screens anew on such a page, so that the workbench of the first user does not stay', async () => {
    window.location.hash = `#/models/${fixtures.MODEL_ID}`;
    const { client } = gate();
    const workbench = await screen.findByRole('heading', { level: 1, name: 'Archisurance' });
    await screen.findByRole('button', { name: 'Signed in as Administrator' });
    // The same user's session, read again, leaves the screens as they are.
    await client.refetchQueries({ queryKey: ['session'], exact: true });
    expect(screen.getByRole('heading', { level: 1, name: 'Archisurance' })).toBe(workbench);

    // In another document of the browser another user signs in, who has no access to the model.
    // No `storage` event of it reaches this page, and its session never ends in between.
    window.localStorage.setItem(USER_KEY, OTHER.user.id);
    asOther();
    server.use(
      http.get('*/api/models/:modelId', () => refused(404, 'NotFound', 'No such model')),
      http.get('*/api/models/:modelId/*', () => refused(404, 'NotFound', 'No such model')),
    );
    // The page reads its session, as when the window regains the focus.
    await client.refetchQueries({ queryKey: ['session'], exact: true });
    await screen.findByRole('button', { name: 'Signed in as Another user' });
    // The workbench is the next user's from here on: it reads the model as that user.
    await waitFor(() => {
      expect(screen.queryByRole('heading', { level: 1, name: 'Archisurance' })).toBeNull();
    });
    await screen.findByText('The model could not be opened: No such model');
    expect(document.body.textContent).not.toContain('Archisurance');
  });

  it("removes another user's copy at a sign-in with a mailed code, and keeps the copy of the user who signed in when the session is read again", async () => {
    withoutSession();
    const { client } = gate();
    await screen.findByRole('heading', { name: 'Sign in' });
    fireEvent.change(screen.getByLabelText('E-mail address'), {
      target: { value: 'admin@webarchi-smoke.test' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'E-mail Me a Code Instead' }));
    await screen.findByRole('heading', { name: 'Enter your code' });
    // While the page waits for the code, another document of the browser leaves another user's
    // name, copy, and view opened last in the storage, and no `storage` event of it reaches this
    // page: a page that loads without a session would have removed them before the sign-in.
    const RECENT_KEY = `webarchi.touch.recentViews.${fixtures.MODEL_ID}`;
    window.localStorage.setItem(USER_KEY, OTHER.user.id);
    window.localStorage.setItem(
      COPY_KEY,
      JSON.stringify({ snapshot, offset: { x: 0, y: 0 }, copy: 'the copy of another user' }),
    );
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(['4056']));

    fireEvent.change(screen.getByLabelText('Code'), { target: { value: ADMIN_CODE } });
    // Another user's content is in the browser when the user signs in with the code.
    expect(window.localStorage.getItem(USER_KEY)).toBe(OTHER.user.id);
    expect(window.localStorage.getItem(COPY_KEY)).toContain('the copy of another user');
    expect(recentViews(fixtures.MODEL_ID)).toEqual(['4056']);
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await screen.findByRole('button', { name: 'Signed in as Administrator' });
    // The browser's content is the user's from the sign-in on, as after a sign-in by password.
    expectNothingKept();
    expect(window.localStorage.getItem(RECENT_KEY)).toBeNull();
    expect(window.localStorage.getItem(USER_KEY)).toBe(session.user.id);

    copyAndOpen();
    server.use(http.get('*/api/session', () => HttpResponse.json(session)));
    await client.refetchQueries({ queryKey: ['session'], exact: true });
    expect(heldCopy()?.snapshot.model).toBe(fixtures.MODEL_ID);
    expect(window.localStorage.getItem(COPY_KEY)).not.toBeNull();
    expect(recentViews(fixtures.MODEL_ID)).toEqual(['4056']);
  });

  it('closes an exchange dialog that is open when the session ends in another tab, for the next user of the page', async () => {
    gate();
    await screen.findByRole('link', { name: 'Open Archisurance' });
    openExchangeExport(fixtures.MODEL_ID, 'Plans of the first user');
    await screen.findByRole('heading', { name: 'Export Model' });
    expect(screen.getByDisplayValue('Plans of the first user.xml')).toBeTruthy();

    // The other tab signs out, under the open dialog.
    withoutSession();
    window.localStorage.removeItem(USER_KEY);
    window.dispatchEvent(new StorageEvent('storage', { key: USER_KEY }));
    await screen.findByRole('heading', { name: 'Sign in' });
    expect(screen.queryByRole('heading', { name: 'Export Model' })).toBeNull();

    // Another user signs in on this page, and has no model.
    asOther();
    server.use(http.get('*/api/models', () => HttpResponse.json({ items: [] })));
    signInAs(OTHER.user.email, 'the password of another');
    await screen.findByRole('button', { name: 'Signed in as Another user' });
    await screen.findByRole('heading', { name: 'Models' });
    expect(screen.queryByRole('heading', { name: 'Export Model' })).toBeNull();
    expect(screen.queryByDisplayValue('Plans of the first user.xml')).toBeNull();
  });

  it('closes an exchange dialog that is open when a later call answers 401', async () => {
    const { client } = gate();
    await screen.findByRole('link', { name: 'Open Archisurance' });
    openExchangeExport(fixtures.MODEL_ID, 'Plans of the first user');
    await screen.findByRole('heading', { name: 'Export Model' });
    server.use(
      http.get('*/api/models', () => refused(401, 'Unauthenticated', 'The session has expired')),
    );
    await client.refetchQueries({ queryKey: ['models'] });
    await screen.findByRole('heading', { name: 'Sign in' });

    asOther();
    server.use(http.get('*/api/models', () => HttpResponse.json({ items: [] })));
    signInAs(OTHER.user.email, 'the password of another');
    await screen.findByRole('heading', { name: 'Models' });
    expect(screen.queryByRole('heading', { name: 'Export Model' })).toBeNull();
  });
});

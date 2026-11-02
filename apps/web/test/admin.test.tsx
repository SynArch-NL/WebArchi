// @vitest-environment happy-dom

// The administration of users (ADR-0016, the slice `admin-users`): the screen for an admin with
// the users and the tombstones on request, "Users..." in the admin's menu and the refusal of a
// user; a new user with a generated password shown once; the edit of a user with the app-api's
// refusal shown as it says it; and a password set, the sessions ended, a delete that names the
// models the user owns, and the orphan cleanup.

import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it } from 'vitest';

import { App } from '../src/App.tsx';
import { SessionGate } from '../src/session/SessionGate.tsx';
import { MILA_ID } from './fixtures/access.ts';
import { session } from './fixtures/session.ts';
import { milaRecord } from './fixtures/users.ts';
import { GENERATED_PASSWORD } from './mocks/adminHandlers.ts';
import { refused } from './mocks/handlers.ts';
import { renderWithProviders, server, useFixtureServer } from './render.tsx';

useFixtureServer();
afterEach(() => {
  cleanup();
  window.location.hash = '';
});

const gate = () =>
  renderWithProviders(
    <SessionGate>
      <App />
    </SessionGate>,
  );

async function openAdmin() {
  window.location.hash = '#/admin/users';
  gate();
  await screen.findByRole('heading', { level: 2, name: 'Users' }, { timeout: 10_000 });
  await screen.findByText('mila@example.org');
}

/** The cells of the row with the text (the address, or a name): verified, name, level, state. */
function cells(text: string): string[] {
  const row = screen.getByText(text).closest('tr');
  if (row === null) {
    throw new Error(`No row of ${text}`);
  }
  return within(row)
    .getAllByRole('cell')
    .slice(0, 4)
    .map((cell) => cell.textContent);
}

function dialog(name: string) {
  return screen.getByRole('dialog', { name });
}

describe('the administration of users', () => {
  it('shows the users to an admin, with the tombstones on request and Users... in the menu, and refuses a user', async () => {
    await openAdmin();
    expect(screen.getByText('admin@webarchi-smoke.test').textContent).toContain('(you)');
    expect(cells('mila@example.org')).toEqual(['Yes', 'Mila Jansen', 'User', 'Yes']);
    expect(cells('noor@example.org')).toEqual([
      'Not yet',
      'Noor de Vries',
      'Model administrator',
      'No',
    ]);
    expect(screen.queryByText('Old Account')).toBeNull();
    // The admin's own account: no Delete; the others: the four actions.
    expect(screen.queryByRole('button', { name: 'Delete Administrator' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Delete Mila Jansen' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Edit Mila Jansen' })).toBeDefined();

    fireEvent.click(screen.getByLabelText('Show deleted users'));
    await screen.findByText('Old Account');
    expect(cells('Old Account')[3]).toMatch(/^Deleted /u);
    expect(cells('Old Account')[0]).toBe('');
    expect(screen.queryByRole('button', { name: 'Edit Old Account' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Signed in as Administrator' }));
    const menu = await screen.findByRole('menu');
    expect(within(menu).getByRole('menuitem', { name: 'Users...' })).toBeDefined();
    fireEvent.keyDown(menu, { key: 'Escape' });
    cleanup();

    // A user: the route is refused on the screen, and the menu has no "Users...".
    server.use(
      http.get('*/api/session', () =>
        HttpResponse.json({
          ...session,
          user: {
            ...session.user,
            id: MILA_ID,
            email: 'mila@example.org',
            displayName: 'Mila Jansen',
            level: 'user',
          },
        }),
      ),
    );
    window.location.hash = '#/admin/users';
    gate();
    await screen.findByText('Only an administrator may manage users.', undefined, {
      timeout: 10_000,
    });
    expect(screen.queryByText('noor@example.org')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Signed in as Mila Jansen' }));
    const theirs = await screen.findByRole('menu');
    expect(within(theirs).queryByRole('menuitem', { name: 'Users...' })).toBeNull();
  }, 30_000);

  it('creates a user by address with a generated password shown once, or without a password', async () => {
    const posted: unknown[] = [];
    server.use(
      http.post('*/api/users', async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        posted.push(body);
        return HttpResponse.json(
          {
            user: {
              id: 'c0ffee00-0000-4000-8000-000000000002',
              iri: 'https://synarch.nl/id/user/c0ffee00-0000-4000-8000-000000000002',
              email: String(body.email).toLowerCase(),
              emailVerified: false,
              displayName: body.displayName,
              level: body.level,
              enabled: true,
              createdAt: '2026-10-31T10:00:00.000Z',
              createdBy: session.user.iri,
            },
            ...(body.generatePassword === true ? { password: GENERATED_PASSWORD } : {}),
          },
          { status: 201 },
        );
      }),
    );
    await openAdmin();
    fireEvent.click(screen.getByRole('button', { name: 'New User...' }));
    const form = dialog('New User');
    expect(within(form).queryByLabelText('Username')).toBeNull();
    fireEvent.change(within(form).getByLabelText('E-mail address'), {
      target: { value: 'Sam@Example.org' },
    });
    fireEvent.change(within(form).getByLabelText('Name'), { target: { value: 'Sam Visser' } });
    fireEvent.change(within(form).getByLabelText('Level'), { target: { value: 'model-admin' } });
    // No password by default: the user signs in with a code mailed to the address.
    expect(
      within(form).getByLabelText<HTMLInputElement>(
        'No password: the user signs in with a code mailed to the address',
      ).checked,
    ).toBe(true);
    expect(within(form).queryByLabelText('Must change the password at the first login')).toBeNull();
    fireEvent.click(within(form).getByLabelText('Generate a password, shown once'));
    fireEvent.click(within(form).getByRole('button', { name: 'Create' }));
    await waitFor(() => {
      expect(posted).toEqual([
        {
          email: 'Sam@Example.org',
          displayName: 'Sam Visser',
          level: 'model-admin',
          mustChangePassword: true,
          generatePassword: true,
        },
      ]);
    });
    const shown = await screen.findByRole('dialog', { name: 'Password of Sam Visser' });
    expect(within(shown).getByText(GENERATED_PASSWORD).textContent).toBe(GENERATED_PASSWORD);
    fireEvent.click(within(shown).getByRole('button', { name: 'Close' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Password of Sam Visser' })).toBeNull();
    });

    // Without a password: no password is sent, and none is shown.
    fireEvent.click(screen.getByRole('button', { name: 'New User...' }));
    const second = dialog('New User');
    fireEvent.change(within(second).getByLabelText('E-mail address'), {
      target: { value: 'kim@example.org' },
    });
    fireEvent.change(within(second).getByLabelText('Name'), { target: { value: 'Kim' } });
    fireEvent.click(within(second).getByRole('button', { name: 'Create' }));
    await waitFor(() => {
      expect(posted[1]).toEqual({ email: 'kim@example.org', displayName: 'Kim', level: 'user' });
    });
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'New User' })).toBeNull();
    });
    expect(screen.queryByRole('dialog', { name: 'Password of Kim' })).toBeNull();
  }, 30_000);

  it('edits a user, and shows the refusal of the app-api as it says it', async () => {
    const patched: unknown[] = [];
    server.use(
      http.patch('*/api/users/:userId', async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        patched.push(body);
        return body.enabled === false
          ? refused(
              400,
              'LastAdmin',
              'The last enabled administrator keeps the level and the state',
            )
          : HttpResponse.json({ ...milaRecord, ...body });
      }),
    );
    await openAdmin();
    fireEvent.click(screen.getByRole('button', { name: 'Edit Mila Jansen' }));
    let form = dialog('Edit User');
    expect(within(form).queryByLabelText('Username')).toBeNull();
    expect(within(form).getByLabelText<HTMLInputElement>('Name').value).toBe('Mila Jansen');
    fireEvent.change(within(form).getByLabelText('Level'), { target: { value: 'admin' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(patched).toEqual([{ level: 'admin' }]);
    });
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Edit User' })).toBeNull();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Edit Mila Jansen' }));
    form = dialog('Edit User');
    fireEvent.click(within(form).getByLabelText('May sign in'));
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }));
    expect((await within(form).findByRole('alert')).textContent).toBe(
      'The user could not be saved: The last enabled administrator keeps the level and the state',
    );
    expect(patched[1]).toEqual({ enabled: false });
    fireEvent.click(within(form).getByRole('button', { name: 'Cancel' }));

    // A changed address: the dialog says it must be verified again.
    fireEvent.click(screen.getByRole('button', { name: 'Edit Mila Jansen' }));
    form = dialog('Edit User');
    fireEvent.change(within(form).getByLabelText('E-mail address'), {
      target: { value: 'Mila@Example.net' },
    });
    expect(
      within(form).getByText(
        'A changed address must be verified again: the user enters a code mailed to it at the next sign-in.',
      ),
    ).toBeDefined();
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(patched[2]).toEqual({ email: 'Mila@Example.net' });
    });
  }, 30_000);

  it('disables a user of before iteration 20c without an address, and names a refusal for want of mail', async () => {
    const legacy = {
      id: '5d6e7f80-9a1b-4c2d-8e3f-4a5b6c7d8e9f',
      iri: 'https://synarch.nl/id/user/5d6e7f80-9a1b-4c2d-8e3f-4a5b6c7d8e9f',
      displayName: 'Demo Account',
      level: 'user' as const,
      enabled: true,
      createdAt: '2026-10-31T08:00:00.000Z',
    };
    const patched: unknown[] = [];
    server.use(
      http.get('*/api/users', () =>
        HttpResponse.json({ items: [{ ...milaRecord, ownedModels: undefined }, legacy] }),
      ),
      http.patch('*/api/users/:userId', async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        patched.push(body);
        return HttpResponse.json({ ...legacy, ...body });
      }),
      http.post('*/api/users', () =>
        refused(
          503,
          'MailUnavailable',
          'This installation sends no mail, so a new address could never be verified',
        ),
      ),
    );
    await openAdmin();
    fireEvent.click(screen.getByRole('button', { name: 'Edit Demo Account' }));
    let form = dialog('Edit User');
    expect(within(form).getByLabelText<HTMLInputElement>('E-mail address').required).toBe(false);
    fireEvent.click(within(form).getByLabelText('May sign in'));
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(patched).toEqual([{ enabled: false }]);
    });

    fireEvent.click(screen.getByRole('button', { name: 'New User...' }));
    form = dialog('New User');
    expect(within(form).getByLabelText<HTMLInputElement>('E-mail address').required).toBe(true);
    fireEvent.change(within(form).getByLabelText('E-mail address'), {
      target: { value: 'new@example.org' },
    });
    fireEvent.change(within(form).getByLabelText('Name'), { target: { value: 'New One' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Create' }));
    expect((await within(form).findByRole('alert')).textContent).toBe(
      'This installation sends no mail, so a new e-mail address could never be verified. Configure mail first.',
    );
  }, 30_000);

  it('sets a password, ends the sessions, deletes with the owned models named, and cleans up the grants', async () => {
    const calls: string[] = [];
    server.use(
      http.post('*/api/users/:userId/password', async ({ params, request }) => {
        calls.push(`password ${String(params.userId)} ${JSON.stringify(await request.json())}`);
        return HttpResponse.json({ user: milaRecord });
      }),
      http.post('*/api/users/:userId/sessions/end', ({ params }) => {
        calls.push(`end ${String(params.userId)}`);
        return new HttpResponse(null, { status: 204 });
      }),
      http.delete('*/api/users/:userId', ({ params }) => {
        calls.push(`delete ${String(params.userId)}`);
        return new HttpResponse(null, { status: 204 });
      }),
    );
    await openAdmin();
    fireEvent.click(screen.getByRole('button', { name: 'Set the password of Mila Jansen' }));
    const set = dialog('Set Password');
    fireEvent.click(within(set).getByLabelText('Set a password now'));
    fireEvent.change(within(set).getByLabelText('New password'), {
      target: { value: 'a strong new password' },
    });
    fireEvent.click(within(set).getByLabelText('Must change the password at the first login'));
    fireEvent.click(within(set).getByRole('button', { name: 'Set' }));
    await waitFor(() => {
      expect(calls).toEqual([
        `password ${MILA_ID} {"mustChangePassword":false,"password":"a strong new password"}`,
      ]);
    });
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Set Password' })).toBeNull();
    });

    fireEvent.click(screen.getByRole('button', { name: 'End the sessions of Mila Jansen' }));
    await screen.findByText('The sessions of Mila Jansen are ended; the user signs in again.');
    expect(calls[1]).toBe(`end ${MILA_ID}`);

    fireEvent.click(screen.getByRole('button', { name: 'Delete Mila Jansen' }));
    const confirm = dialog('Delete User');
    expect((await within(confirm).findByRole('listitem')).textContent).toBe('Archisurance');
    fireEvent.click(within(confirm).getByRole('button', { name: 'Yes' }));
    await screen.findByText('The user Mila Jansen is deleted.');
    expect(calls[2]).toBe(`delete ${MILA_ID}`);

    fireEvent.click(screen.getByRole('button', { name: 'Clean Up Grants' }));
    await screen.findByText('Orphan grants removed: 2.');
  }, 30_000);
});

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
  await screen.findByText('mila');
}

/** The cells of the row of a username, the actions left out. */
function cells(username: string): string[] {
  const row = screen.getByText(username).closest('tr');
  if (row === null) {
    throw new Error(`No row of ${username}`);
  }
  return within(row)
    .getAllByRole('cell')
    .slice(0, 3)
    .map((cell) => cell.textContent);
}

function dialog(name: string) {
  return screen.getByRole('dialog', { name });
}

describe('the administration of users', () => {
  it('shows the users to an admin, with the tombstones on request and Users... in the menu, and refuses a user', async () => {
    await openAdmin();
    expect(screen.getByText('admin').textContent).toContain('(you)');
    expect(cells('mila')).toEqual(['Mila Jansen', 'User', 'Yes']);
    expect(cells('noor')).toEqual(['Noor de Vries', 'Model administrator', 'No']);
    expect(screen.queryByText('old')).toBeNull();
    // The admin's own account: no Delete; the others: the four actions.
    expect(screen.queryByRole('button', { name: 'Delete Administrator' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Delete Mila Jansen' })).toBeDefined();
    expect(screen.getByRole('button', { name: 'Edit Mila Jansen' })).toBeDefined();

    fireEvent.click(screen.getByLabelText('Show deleted users'));
    await screen.findByText('old');
    expect(cells('old')[2]).toMatch(/^Deleted /u);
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
            username: 'mila',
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
    expect(screen.queryByText('noor')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Signed in as Mila Jansen' }));
    const theirs = await screen.findByRole('menu');
    expect(within(theirs).queryByRole('menuitem', { name: 'Users...' })).toBeNull();
  }, 30_000);

  it('creates a user with a generated password, shown once', async () => {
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
              username: body.username,
              displayName: body.displayName,
              level: body.level,
              enabled: true,
              createdAt: '2026-10-31T10:00:00.000Z',
              createdBy: session.user.iri,
            },
            password: GENERATED_PASSWORD,
          },
          { status: 201 },
        );
      }),
    );
    await openAdmin();
    fireEvent.click(screen.getByRole('button', { name: 'New User...' }));
    const form = dialog('New User');
    fireEvent.change(within(form).getByLabelText('Username'), { target: { value: 'sam' } });
    fireEvent.change(within(form).getByLabelText('Name'), { target: { value: 'Sam Visser' } });
    fireEvent.change(within(form).getByLabelText('Level'), { target: { value: 'model-admin' } });
    expect(
      within(form).getByLabelText<HTMLInputElement>('Generate a password, shown once').checked,
    ).toBe(true);
    fireEvent.click(within(form).getByRole('button', { name: 'Create' }));
    await waitFor(() => {
      expect(posted).toEqual([
        {
          username: 'sam',
          displayName: 'Sam Visser',
          level: 'model-admin',
          mustChangePassword: true,
        },
      ]);
    });
    const shown = await screen.findByRole('dialog', { name: 'Password of Sam Visser' });
    expect(within(shown).getByText(GENERATED_PASSWORD).textContent).toBe(GENERATED_PASSWORD);
    fireEvent.click(within(shown).getByRole('button', { name: 'Close' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Password of Sam Visser' })).toBeNull();
    });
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

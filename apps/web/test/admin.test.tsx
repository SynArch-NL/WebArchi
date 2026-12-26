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
import { ISSUER, providerMethods } from './fixtures/sso.ts';
import { session } from './fixtures/session.ts';
import { milaRecord } from './fixtures/users.ts';
import { CREATED_ID, GENERATED_PASSWORD } from './mocks/adminHandlers.ts';
import { refused } from './mocks/handlers.ts';
import { renderWithProviders, server, useClassicShell, useFixtureServer } from './render.tsx';

useFixtureServer();
useClassicShell();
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
  await screen.findByRole('heading', { level: 2, name: 'Users' });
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

/** The actions in the row with the text, by their accessible names. */
function actions(text: string): (string | null)[] {
  const row = screen.getByText(text).closest('tr');
  if (row === null) {
    throw new Error(`No row of ${text}`);
  }
  return within(row)
    .getAllByRole('button')
    .map((button) => button.getAttribute('aria-label'));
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
    // The admin's own account: no Set Password... (#561) and no Delete; the others: the four actions.
    expect(actions('admin@webarchi-smoke.test')).toEqual([
      'Edit Administrator',
      'End the sessions of Administrator',
    ]);
    expect(actions('mila@example.org')).toEqual([
      'Edit Mila Jansen',
      'Set the password of Mila Jansen',
      'End the sessions of Mila Jansen',
      'Delete Mila Jansen',
    ]);

    fireEvent.click(screen.getByLabelText('Show deleted users'));
    await screen.findByText('Old Account');
    expect(cells('Old Account')[3]).toMatch(/^Deleted /u);
    expect(cells('Old Account')[0]).toBe('');
    expect(screen.queryByRole('button', { name: 'Edit Old Account' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Signed in as Administrator' }));
    const menu = await screen.findByRole('menu');
    expect(within(menu).getByRole('menuitem', { name: 'Users...' })).toBeDefined();
    // The way to the admin's own password, which stays.
    expect(within(menu).getByRole('menuitem', { name: 'Change Password...' })).toBeDefined();
    // The touch shell has the administration too (T10), so the switch is offered on it.
    expect(within(menu).getByRole('menuitem', { name: 'Modern UI' })).toBeDefined();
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
    await screen.findByText('Only an administrator may manage users.');
    expect(screen.queryByText('noor@example.org')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Signed in as Mila Jansen' }));
    const theirs = await screen.findByRole('menu');
    expect(within(theirs).queryByRole('menuitem', { name: 'Users...' })).toBeNull();
  });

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
  });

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

    // A changed address: the dialog says it must be verified again, and that it ends the sessions.
    fireEvent.click(screen.getByRole('button', { name: 'Edit Mila Jansen' }));
    form = dialog('Edit User');
    fireEvent.change(within(form).getByLabelText('E-mail address'), {
      target: { value: 'Mila@Example.net' },
    });
    expect(
      within(form).getByText(
        'A changed address must be verified again: the user enters a code mailed to it at the next sign-in. Every session of the user ends.',
      ),
    ).toBeDefined();
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(patched[2]).toEqual({ email: 'Mila@Example.net' });
    });
  });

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
  });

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
  });
});

describe('the identities and the sign-in attempts (iteration 20b)', () => {
  const withProvider = () => {
    server.use(http.get('*/api/session/methods', () => HttpResponse.json(providerMethods)));
  };

  it('shows no identities and no attempts without a provider', async () => {
    await openAdmin();
    expect(screen.queryByRole('button', { name: 'Identities of Mila Jansen' })).toBeNull();
    expect(screen.queryByRole('heading', { level: 2, name: 'Sign-in attempts' })).toBeNull();
  });

  it('lists the identities of a user and unlinks one', async () => {
    withProvider();
    const unlinked: string[] = [];
    server.use(
      http.delete('*/api/users/:userId/identities/:index', ({ params }) => {
        unlinked.push(`${String(params.userId)}/${String(params.index)}`);
        return new HttpResponse(null, { status: 204 });
      }),
    );
    await openAdmin();
    fireEvent.click(screen.getByRole('button', { name: 'Identities of Mila Jansen' }));
    const form = dialog('Identities of Mila Jansen');
    await within(form).findByText('sub-mila');
    expect(within(form).getByText('Mock provider')).toBeDefined();
    fireEvent.click(within(form).getByRole('button', { name: 'Unlink sub-mila' }));
    await waitFor(() => {
      expect(unlinked).toEqual([`${MILA_ID}/0`]);
    });
    fireEvent.click(within(form).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('lists the attempts, links one to a user, and makes a user from another, verified as the claim says', async () => {
    withProvider();
    const linked: unknown[] = [];
    const created: unknown[] = [];
    server.use(
      http.post('*/api/users/:userId/identities', async ({ params, request }) => {
        linked.push({ userId: params.userId, ...((await request.json()) as object) });
        return HttpResponse.json(
          {
            index: 0,
            iri: `https://synarch.nl/id/user/${String(params.userId)}/identity/0`,
            issuer: ISSUER,
            subject: 'sub-bare',
            linkedAt: '2026-11-12T11:00:00.000Z',
          },
          { status: 201 },
        );
      }),
      http.post('*/api/users', async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        created.push(body);
        return HttpResponse.json(
          {
            user: {
              id: CREATED_ID,
              iri: `https://synarch.nl/id/user/${CREATED_ID}`,
              email: String(body.email).toLowerCase(),
              emailVerified: body.emailVerified === true,
              displayName: body.displayName,
              level: body.level,
              enabled: true,
              createdAt: '2026-11-12T11:00:00.000Z',
              createdBy: session.user.iri,
            },
          },
          { status: 201 },
        );
      }),
    );
    await openAdmin();
    await screen.findByRole('heading', { level: 2, name: 'Sign-in attempts' });
    const row = (await screen.findByText('new@example.org (verified)')).closest('tr');
    expect(
      row === null
        ? []
        : within(row)
            .getAllByRole('cell')
            .map((cell) => cell.textContent),
    ).toContain('New One');
    // The bare one, without an address, is linked to Mila; a disabled user is not offered.
    fireEvent.click(screen.getByRole('button', { name: 'Link sub-bare to a user' }));
    const linkDialog = dialog('Link to User');
    const choice = within(linkDialog).getByLabelText<HTMLSelectElement>('User');
    expect([...choice.options].map((option) => option.textContent)).toEqual([
      'Administrator (admin@webarchi-smoke.test)',
      'Mila Jansen (mila@example.org)',
    ]);
    fireEvent.change(choice, { target: { value: MILA_ID } });
    fireEvent.click(within(linkDialog).getByRole('button', { name: 'Link' }));
    await waitFor(() => {
      expect(linked).toEqual([{ userId: MILA_ID, issuer: ISSUER, subject: 'sub-bare' }]);
    });
    await screen.findByText('sub-bare is linked to Mila Jansen.');
    expect(screen.queryByRole('dialog')).toBeNull();
    // A new user from the verified one: prefilled, linked in the same change, verified.
    fireEvent.click(screen.getByRole('button', { name: 'New user from sub-new' }));
    const form = dialog('New User from Attempt');
    expect(within(form).getByLabelText<HTMLInputElement>('E-mail address').value).toBe(
      'new@example.org',
    );
    expect(within(form).getByLabelText<HTMLInputElement>('Name').value).toBe('New One');
    const hint = (verified: string) =>
      `The user signs in through Mock provider with the account sub-new; the e-mail address counts as verified when it is the one the token named: ${verified}.`;
    expect(within(form).getByText(hint('yes'))).toBeDefined();
    // Another address than the token named is unverified, as the app-api will have it.
    fireEvent.change(within(form).getByLabelText('E-mail address'), {
      target: { value: 'other@example.org' },
    });
    expect(within(form).getByText(hint('no'))).toBeDefined();
    fireEvent.change(within(form).getByLabelText('E-mail address'), {
      target: { value: 'New@Example.org' },
    });
    expect(within(form).getByText(hint('yes'))).toBeDefined();
    fireEvent.click(within(form).getByRole('button', { name: 'Create' }));
    await waitFor(() => {
      expect(created).toEqual([
        {
          email: 'New@Example.org',
          displayName: 'New One',
          level: 'user',
          identity: { issuer: ISSUER, subject: 'sub-new' },
        },
      ]);
    });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
  });
});

// @vitest-environment happy-dom

// Access, the account, and the administration in the touch shell (#178, touch-shell-plan §2.7):
// - the account under the user's name in `⋯`, with Users… for an admin, the password, and signing
//   out;
// - Access… and Give Myself Access in a model's `⋯` in the library, and Access… in the open model's
//   `⋯`;
// - the administration on its route: the users as rows, a user's `⋯`, New User…, the tombstones on
//   request, and a user's refusal.

import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../src/App.tsx';
import { SessionGate } from '../src/session/SessionGate.tsx';
import { resetShell, switchShell } from '../src/shells/shell.ts';
import { FakeEventSource } from './fakeEventSource.ts';
import { MILA_ID } from './fixtures/access.ts';
import * as fixtures from './fixtures/archisurance.ts';
import { session } from './fixtures/session.ts';
import { useLayoutHeight } from './layoutHeight.ts';
import { renderWithProviders, server, useFixtureServer } from './render.tsx';

const MODEL = fixtures.MODEL_ID;
const LAYERED = '4056';

useLayoutHeight(2000);
useFixtureServer();

beforeEach(() => {
  window.localStorage.clear();
  window.location.hash = '#/';
  resetShell();
  vi.stubGlobal('EventSource', FakeEventSource);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  resetShell();
  window.location.hash = '';
});

/** Shows the touch shell at a route, behind the session's gate. */
function showTouch(hash: string) {
  window.location.hash = hash;
  switchShell('touch');
  return renderWithProviders(
    <SessionGate>
      <App />
    </SessionGate>,
  );
}

/** A plain user's session. */
const asUser = () => {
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
};

const itemsOf = (menu: HTMLElement) =>
  within(menu)
    .getAllByRole('menuitem')
    .map((item) => item.textContent);

/** Opens the menu of a button, and answers it. */
async function menuOf(button: string): Promise<HTMLElement> {
  fireEvent.click(await screen.findByRole('button', { name: button }));
  return screen.findByRole('menu');
}

async function choose(button: string, entry: string) {
  const menu = await menuOf(button);
  fireEvent.click(within(menu).getByRole('menuitem', { name: entry }));
}

describe("the account in the touch shell's `⋯`", () => {
  it("offers an admin Users…, the password, and signing out, under the user's name", async () => {
    showTouch('#/');
    const menu = await menuOf('More');
    const account = within(menu).getByRole('group', { name: 'Signed in as Administrator' });
    expect(itemsOf(account)).toEqual([
      'Users…',
      'Change Password…',
      'Sign Out Everywhere',
      'Sign Out',
    ]);
    // The account's groups stand apart, as in the classic user menu, and the switch comes last.
    expect(within(account).getAllByRole('separator')).toHaveLength(2);
    expect(itemsOf(menu).at(-1)).toBe('Classic Interface');
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Users…' }));
    await waitFor(() => {
      expect(window.location.hash).toBe('#/admin/users');
    });
  });

  it('changes the password in its dialog, and signs out', async () => {
    let signedOut = false;
    server.use(
      http.delete('*/api/session', () => {
        signedOut = true;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    showTouch('#/');
    await choose('More', 'Change Password…');
    expect(await screen.findByRole('dialog', { name: 'Change Password' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Change Password' })).toBeNull();
    });
    await choose('More', 'Sign Out');
    await waitFor(() => {
      expect(signedOut).toBe(true);
    });
  });

  it('offers a user no Users…', async () => {
    asUser();
    showTouch('#/');
    const menu = await menuOf('More');
    expect(itemsOf(menu)).not.toContain('Users…');
    expect(itemsOf(menu)).toContain('Sign Out');
  });
});

describe('access in the touch shell', () => {
  it("opens Access… from a model's `⋯` in the library, and from the open model's `⋯`", async () => {
    showTouch('#/');
    await choose('Actions of Archisurance', 'Access…');
    expect(await screen.findByRole('dialog', { name: 'Access to Archisurance' })).toBeTruthy();
    cleanup();

    showTouch(`#/models/${MODEL}/views/${LAYERED}`);
    await screen.findByRole('button', { name: 'Archisurance, Layered View: Choose a View' });
    await choose('More', 'Access…');
    expect(await screen.findByRole('dialog', { name: 'Access to Archisurance' })).toBeTruthy();
  });

  it('gives the admin access to a model without a role, as a reader', async () => {
    const given: unknown[] = [];
    server.use(
      http.get('*/api/models', () =>
        HttpResponse.json({
          items: [{ ...fixtures.models.items[0], access: { role: null, manage: true } }],
        }),
      ),
      http.put('*/api/models/:modelId/access/:userId', async ({ params, request }) => {
        given.push({ modelId: params.modelId, userId: params.userId, body: await request.json() });
        return HttpResponse.json({});
      }),
    );
    showTouch('#/');
    const menu = await menuOf('Actions of Archisurance');
    expect(itemsOf(menu)).toEqual(['Access…', 'Give Myself Access']);
    // Access… comes first here, without a line above it.
    expect(within(menu).queryAllByRole('separator')).toHaveLength(0);
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Give Myself Access' }));
    await waitFor(() => {
      expect(given).toEqual([
        { modelId: MODEL, userId: session.user.id, body: { role: 'reader' } },
      ]);
    });
  });

  it('offers a reader that does not manage the model no Access…', async () => {
    server.use(
      http.get(`*/api/models/${MODEL}`, () =>
        HttpResponse.json({ ...fixtures.model, access: { role: 'reader', manage: false } }),
      ),
    );
    showTouch(`#/models/${MODEL}/views/${LAYERED}`);
    await screen.findByRole('button', { name: 'Archisurance, Layered View: Choose a View' });
    expect(itemsOf(await menuOf('More'))).not.toContain('Access…');
  });
});

describe('the administration of users in the touch shell', () => {
  it("lists the users with their state, and offers each one's actions, but neither a password nor a delete for oneself", async () => {
    showTouch('#/admin/users');
    const users = await screen.findByRole('list', { name: 'Users' });
    const mila = await within(users).findByRole('listitem', { name: /^mila@example\.org: / });
    expect(mila.getAttribute('aria-label')).toBe('mila@example.org: Mila Jansen · User');
    expect(
      within(users)
        .getByRole('listitem', { name: /^noor@example\.org: / })
        .getAttribute('aria-label'),
    ).toBe(
      'noor@example.org: Noor de Vries · Model administrator · may not sign in · address not verified',
    );
    expect(itemsOf(await menuOf('Actions of Mila Jansen'))).toEqual([
      'Edit…',
      'Set Password…',
      'End Sessions',
      'Delete User…',
    ]);
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('menu')).toBeNull();
    });
    // The own password is the account's Change Password… (#561), as the first test above has it.
    expect(itemsOf(await menuOf('Actions of Administrator'))).toEqual(['Edit…', 'End Sessions']);
  });

  it('edits a user, creates one, and shows the tombstones on request', async () => {
    showTouch('#/admin/users');
    await choose('Actions of Mila Jansen', 'Edit…');
    expect(await screen.findByRole('dialog', { name: 'Edit User' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Edit User' })).toBeNull();
    });
    fireEvent.click(screen.getByRole('button', { name: 'New User…' }));
    expect(await screen.findByRole('dialog', { name: 'New User' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'New User' })).toBeNull();
    });
    expect(screen.queryByText('Old Account', { exact: false })).toBeNull();
    await choose('More', 'Show Deleted Users');
    expect(await screen.findByRole('listitem', { name: /Old Account · .*Deleted / })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Actions of Old Account' })).toBeNull();
  });

  it('cleans up the grants and ends the sessions of a user, and says so', async () => {
    showTouch('#/admin/users');
    await choose('More', 'Clean Up Grants');
    expect(await screen.findByText('Orphan grants removed: 2.')).toBeTruthy();
    await choose('Actions of Mila Jansen', 'End Sessions');
    expect(
      await screen.findByText('The sessions of Mila Jansen are ended; the user signs in again.'),
    ).toBeTruthy();
  });

  it('says that a user without a known state may not sign in, as the classic table does', async () => {
    server.use(
      http.get('*/api/users', () =>
        HttpResponse.json({
          items: [
            {
              id: MILA_ID,
              iri: `https://synarch.nl/id/user/${MILA_ID}`,
              email: 'mila@example.org',
              emailVerified: true,
              displayName: 'Mila Jansen',
              level: 'user',
            },
          ],
        }),
      ),
    );
    showTouch('#/admin/users');
    expect(
      await screen.findByRole('listitem', {
        name: 'mila@example.org: Mila Jansen · User · may not sign in',
      }),
    ).toBeTruthy();
  });

  it('tells a user who is not an admin that only an admin manages users', async () => {
    asUser();
    showTouch('#/admin/users');
    expect(await screen.findByText('Only an administrator may manage users.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'New User…' })).toBeNull();
  });
});

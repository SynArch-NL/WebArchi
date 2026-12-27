// @vitest-environment happy-dom

// The current password in the administration (ADR-0017, the slice `admin-users`), in both shells:
// the admin's own row asks for it when the address changes, and a sign-in attempt when it is linked
// to the admin's own account; the refusals and the wait are told; an account without a password is
// told what to do, and so is an admin who does not know it where no code sets another; and nothing
// asks for it on another user's account or for the own name alone. The dialogs say how the user signs
// in at a new address and which sessions it ends, and the web reads its own again after one. The
// app-api decides; the fixture server
// refuses as it does (mocks/adminHandlers.ts).

import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { App } from '../src/App.tsx';
import { SessionGate } from '../src/session/SessionGate.tsx';
import { resetShell, switchShell } from '../src/shells/shell.ts';
import { MILA_ID } from './fixtures/access.ts';
import { ADMIN_PASSWORD, session } from './fixtures/session.ts';
import { ISSUER, methods, providerMethods, providerOnlyMethods } from './fixtures/sso.ts';
import { refused } from './mocks/handlers.ts';
import { renderWithProviders, server, useFixtureServer } from './render.tsx';

const HINT = 'This changes how you sign in yourself. Confirm it with your current password.';
/** Which sessions a new address ends: of one's own, and of another user. */
const OWN_ENDS = 'Your other sessions end; you stay signed in here.';
const OTHERS_END = 'Every session of the user ends.';
/** Why an account without a password gets no field; what to do follows it. */
const WITHOUT =
  'This changes how you sign in yourself, which your current password confirms, and your account has none.';

/** What the web sent, without what a test does not look at. */
const sent: { readonly route: string; readonly body: unknown }[] = [];

useFixtureServer();
beforeEach(() => {
  window.localStorage.clear();
  resetShell();
  sent.length = 0;
  // Watched, not answered: the fixture server answers.
  server.use(
    http.get('*/api/session/methods', () => HttpResponse.json(providerMethods)),
    http.patch('*/api/users/:userId', async ({ params, request }) => {
      sent.push({ route: `patch ${String(params.userId)}`, body: await request.clone().json() });
    }),
    http.post('*/api/users/:userId/identities', async ({ params, request }) => {
      sent.push({ route: `link ${String(params.userId)}`, body: await request.clone().json() });
    }),
  );
});
afterEach(() => {
  cleanup();
  resetShell();
  window.location.hash = '';
});

/** The session of the fixtures' admin, with other values. */
const sessionWith = (user: Partial<typeof session.user>) => {
  server.use(
    http.get('*/api/session', () =>
      HttpResponse.json({ ...session, user: { ...session.user, ...user } }),
    ),
  );
};

/** The ways to sign in of the installation, other than the ones of the fixture. */
const methodsWith = (offered: typeof providerMethods) => {
  server.use(http.get('*/api/session/methods', () => HttpResponse.json(offered)));
};

type Shell = 'classic' | 'touch';

async function openUsers(shell: Shell, withAttempts = true) {
  window.location.hash = '#/admin/users';
  switchShell(shell);
  renderWithProviders(
    <SessionGate>
      <App />
    </SessionGate>,
  );
  await screen.findByRole('heading', { name: 'Users' });
  if (withAttempts) {
    await screen.findByRole('heading', { name: 'Sign-in attempts' });
    await screen.findByRole('button', { name: 'Link sub-bare to a user' });
  }
}

/** Opens the dialog that edits a user from the row of each shell. */
async function edit(shell: Shell, name: string) {
  if (shell === 'classic') {
    fireEvent.click(await screen.findByRole('button', { name: `Edit ${name}` }));
  } else {
    fireEvent.click(await screen.findByRole('button', { name: `Actions of ${name}` }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Edit…' }));
  }
  return screen.findByRole('dialog', { name: 'Edit User' });
}

async function linkAttempt() {
  fireEvent.click(await screen.findByRole('button', { name: 'Link sub-bare to a user' }));
  return screen.findByRole('dialog', { name: 'Link to User' });
}

const fill = (dialog: HTMLElement, label: string, value: string) => {
  fireEvent.change(within(dialog).getByLabelText(label), { target: { value } });
};
const press = (dialog: HTMLElement, name: string) => {
  fireEvent.click(within(dialog).getByRole('button', { name }));
};
const passwordField = (dialog: HTMLElement) =>
  within(dialog).queryByLabelText<HTMLInputElement>('Current password');
const gone = (name: string) =>
  waitFor(() => {
    expect(screen.queryByRole('dialog', { name })).toBeNull();
  });

for (const shell of ['classic', 'touch'] as const) {
  describe(`the current password in the administration of the ${shell} shell`, () => {
    it('confirms a new address of the own account, and is asked for no other change', async () => {
      await openUsers(shell);
      let dialog = await edit(shell, 'Administrator');
      expect(passwordField(dialog)).toBeNull();
      fill(dialog, 'Name', 'The administrator');
      expect(passwordField(dialog)).toBeNull();
      press(dialog, 'Save');
      await gone('Edit User');
      expect(sent).toEqual([
        { route: `patch ${session.user.id}`, body: { displayName: 'The administrator' } },
      ]);

      dialog = await edit(shell, 'Administrator');
      // The address as it is, in another case, is no other address.
      fill(dialog, 'E-mail address', 'Admin@WebArchi-Smoke.test');
      expect(passwordField(dialog)).toBeNull();
      fill(dialog, 'E-mail address', 'me@example.org');
      expect(within(dialog).getByText(HINT)).toBeDefined();
      expect(within(dialog).getByText(OWN_ENDS, { exact: false })).toBeDefined();
      // Where a code sets another password, the dialog says nothing of one that is not known.
      expect(within(dialog).queryByRole('note')).toBeNull();
      expect(passwordField(dialog)?.required).toBe(true);
      expect(passwordField(dialog)?.type).toBe('password');
      expect(passwordField(dialog)?.autocomplete).toBe('current-password');
      fill(dialog, 'Current password', 'not the password');
      press(dialog, 'Save');
      expect((await within(dialog).findByRole('alert')).textContent).toBe(
        'The current password is wrong.',
      );
      fill(dialog, 'Current password', ADMIN_PASSWORD);
      press(dialog, 'Save');
      await gone('Edit User');
      expect(sent.slice(1)).toEqual([
        {
          route: `patch ${session.user.id}`,
          body: { email: 'me@example.org', currentPassword: 'not the password' },
        },
        {
          route: `patch ${session.user.id}`,
          body: { email: 'me@example.org', currentPassword: ADMIN_PASSWORD },
        },
      ]);
    });

    it('sends no password that was typed for an address that is put back', async () => {
      await openUsers(shell);
      let dialog = await edit(shell, 'Administrator');
      fill(dialog, 'E-mail address', 'me@example.org');
      fill(dialog, 'Current password', ADMIN_PASSWORD);
      fill(dialog, 'E-mail address', session.user.email ?? '');
      expect(passwordField(dialog)).toBeNull();
      fill(dialog, 'Name', 'The administrator');
      press(dialog, 'Save');
      await gone('Edit User');
      const renamed = {
        route: `patch ${session.user.id}`,
        body: { displayName: 'The administrator' },
      };
      expect(sent).toEqual([renamed]);
      // With nothing else changed, nothing is sent.
      dialog = await edit(shell, 'Administrator');
      fill(dialog, 'E-mail address', 'me@example.org');
      fill(dialog, 'Current password', ADMIN_PASSWORD);
      fill(dialog, 'E-mail address', session.user.email ?? '');
      press(dialog, 'Save');
      await gone('Edit User');
      expect(sent).toEqual([renamed]);
    });

    it('reads the session again after a new own address, and after no other change', async () => {
      // The session began with a code, and goes on as one that the password confirmed.
      let moved = false;
      let reads = 0;
      server.use(
        http.get('*/api/session', () => {
          reads += 1;
          return HttpResponse.json({
            ...session,
            user: {
              ...session.user,
              currentPasswordRequired: moved,
              signedInWith: moved ? 'password' : 'code',
            },
          });
        }),
      );
      await openUsers(shell);
      expect(reads).toBe(1);
      let dialog = await edit(shell, 'Administrator');
      fill(dialog, 'Name', 'The administrator');
      press(dialog, 'Save');
      await gone('Edit User');
      dialog = await edit(shell, 'Mila Jansen');
      fill(dialog, 'E-mail address', 'mila@example.net');
      press(dialog, 'Save');
      await gone('Edit User');
      expect(reads).toBe(1);

      dialog = await edit(shell, 'Administrator');
      fill(dialog, 'E-mail address', 'me@example.org');
      fill(dialog, 'Current password', ADMIN_PASSWORD);
      moved = true;
      press(dialog, 'Save');
      await gone('Edit User');
      expect(reads).toBe(2);
      // The change of the password asks for the current one from here on.
      if (shell === 'classic') {
        fireEvent.click(screen.getByRole('button', { name: 'Signed in as Administrator' }));
        fireEvent.click(screen.getByRole('menuitem', { name: 'Change Password...' }));
      } else {
        fireEvent.click(screen.getByRole('button', { name: 'More' }));
        fireEvent.click(await screen.findByRole('menuitem', { name: 'Change Password…' }));
      }
      const password = await screen.findByRole('dialog', { name: 'Change Password' });
      expect(passwordField(password)).not.toBeNull();
    });

    it("is asked for no address of another user's account", async () => {
      await openUsers(shell);
      const dialog = await edit(shell, 'Mila Jansen');
      fill(dialog, 'E-mail address', 'mila@example.net');
      expect(passwordField(dialog)).toBeNull();
      expect(within(dialog).queryByText(HINT)).toBeNull();
      expect(within(dialog).getByText(OTHERS_END, { exact: false })).toBeDefined();
      press(dialog, 'Save');
      await gone('Edit User');
      expect(sent).toEqual([{ route: `patch ${MILA_ID}`, body: { email: 'mila@example.net' } }]);
    });

    it('says before the change how the user signs in at a new address, by what the installation offers', async () => {
      const code = (who: string, whose: string) =>
        `A changed address must be verified again: ${who} a code mailed to it at ${whose} next sign-in`;
      const local = 'with a password or a code. A sign-in through Mock provider asks for none.';
      for (const [offered, localLogin, own, others] of [
        // The local login alone, and beside the provider, which asks for no code.
        [methods, true, `${code('you enter', 'your')}.`, `${code('the user enters', 'the')}.`],
        [
          providerMethods,
          true,
          `${code('you enter', 'your')} ${local}`,
          `${code('the user enters', 'the')} ${local}`,
        ],
        // The provider alone: a password signs in the first admin only, at the address that the
        // host has configured. The session says whether that is the one who edits their own account.
        [
          providerOnlyMethods,
          false,
          'Through Mock provider you sign in without a code, with an account that is linked to yours. With a password only the first administrator signs in here, at the address configured on the host of this installation.',
          'The user signs in through Mock provider, which asks for no code. Only the first administrator signs in with a password here, and at a changed address only once it is configured on the host of this installation.',
        ],
        [
          providerOnlyMethods,
          true,
          'Only the first administrator signs in with a password here, at the address configured on the host of this installation. At a changed address you sign in with your password only once it is configured there; until then only through Mock provider, with an account that is linked to yours and without a code.',
          'The user signs in through Mock provider, which asks for no code. Only the first administrator signs in with a password here, and at a changed address only once it is configured on the host of this installation.',
        ],
      ] as const) {
        sessionWith({ localLogin });
        methodsWith(offered);
        await openUsers(shell, offered.provider !== null);
        for (const [name, told, ends] of [
          ['Administrator', own, OWN_ENDS],
          ['Mila Jansen', others, OTHERS_END],
        ] as const) {
          const dialog = await edit(shell, name);
          expect(within(dialog).queryByText(ends, { exact: false })).toBeNull();
          fill(dialog, 'E-mail address', 'elsewhere@example.net');
          expect(within(dialog).getByText(ends, { exact: false }).textContent).toBe(
            `${told} ${ends}`,
          );
          press(dialog, 'Cancel');
          await gone('Edit User');
        }
        cleanup();
      }
      // It is said before anything is sent.
      expect(sent).toEqual([]);
    });

    it('says before the change that no new address is taken without mail, and asks for no password for one', async () => {
      const none =
        'This installation sends no mail, so it takes no new address: the address could never be verified.';
      server.use(
        http.patch('*/api/users/:userId', () => refused(503, 'MailUnavailable', 'No mail')),
      );
      for (const [offered, hasPassword] of [
        [{ ...methods, code: false }, true],
        [{ ...providerMethods, code: false }, true],
        [{ ...providerMethods, code: false }, false],
      ] as const) {
        sessionWith({ hasPassword });
        methodsWith(offered);
        await openUsers(shell, offered.provider !== null);
        for (const name of ['Administrator', 'Mila Jansen']) {
          const dialog = await edit(shell, name);
          expect(within(dialog).queryByText(none)).toBeNull();
          fill(dialog, 'E-mail address', 'elsewhere@example.net');
          expect(within(dialog).getByText(none)).toBeDefined();
          // Nothing of a code, of sessions, of the password, or of who else makes the change.
          expect(passwordField(dialog)).toBeNull();
          expect(within(dialog).queryByRole('note')).toBeNull();
          expect(dialog.textContent).not.toMatch(/code|sessions? |current password|ask another/iu);
          press(dialog, 'Save');
          expect((await within(dialog).findByRole('alert')).textContent).toBe(
            'This installation sends no mail, so a new e-mail address could never be verified. Configure mail first.',
          );
          press(dialog, 'Cancel');
          await gone('Edit User');
        }
        cleanup();
      }
    });

    it('says which sessions a new address ends when the ways to sign in could not be read', async () => {
      server.use(http.get('*/api/session/methods', () => refused(503, 'Unavailable', 'Not now')));
      await openUsers(shell, false);
      const dialog = await edit(shell, 'Administrator');
      fill(dialog, 'E-mail address', 'me@example.org');
      expect(within(dialog).getByText(OWN_ENDS)).toBeDefined();
    });

    it('confirms the link of an attempt to the own account, and none to another', async () => {
      await openUsers(shell);
      let dialog = await linkAttempt();
      // The own account stands first in the list.
      fill(dialog, 'Current password', 'not the password');
      press(dialog, 'Link');
      expect((await within(dialog).findByRole('alert')).textContent).toBe(
        'The current password is wrong.',
      );
      // Another user chosen after all: the password that was typed is not sent.
      fill(dialog, 'User', MILA_ID);
      expect(passwordField(dialog)).toBeNull();
      press(dialog, 'Link');
      await gone('Link to User');
      dialog = await linkAttempt();
      fill(dialog, 'Current password', ADMIN_PASSWORD);
      press(dialog, 'Link');
      await screen.findByText('sub-bare is linked to Administrator.');
      const identity = { issuer: ISSUER, subject: 'sub-bare' };
      expect(sent).toEqual([
        {
          route: `link ${session.user.id}`,
          body: { ...identity, currentPassword: 'not the password' },
        },
        { route: `link ${MILA_ID}`, body: identity },
        {
          route: `link ${session.user.id}`,
          body: { ...identity, currentPassword: ADMIN_PASSWORD },
        },
      ]);
    });

    it('tells the wait after too many wrong ones, and goes to the sign-in when they ended the session', async () => {
      const wait = () =>
        HttpResponse.json(
          { statusCode: 429, message: 'Try again later', code: 'TooManyAttempts' },
          { status: 429, headers: { 'retry-after': '840' } },
        );
      server.use(
        http.patch('*/api/users/:userId', wait),
        http.post('*/api/users/:userId/identities', wait),
      );
      await openUsers(shell);
      let dialog = await linkAttempt();
      fill(dialog, 'Current password', ADMIN_PASSWORD);
      press(dialog, 'Link');
      const told = 'Too many attempts. Try again in 14 minutes.';
      expect((await within(dialog).findByRole('alert')).textContent).toBe(told);
      press(dialog, 'Cancel');
      dialog = await edit(shell, 'Administrator');
      fill(dialog, 'E-mail address', 'me@example.org');
      fill(dialog, 'Current password', ADMIN_PASSWORD);
      press(dialog, 'Save');
      expect((await within(dialog).findByRole('alert')).textContent).toBe(told);

      server.use(
        http.patch('*/api/users/:userId', () =>
          refused(401, 'Unauthenticated', 'Too many wrong passwords; every session has ended'),
        ),
      );
      press(dialog, 'Save');
      expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeDefined();
      expect(screen.getByText('Your session has ended. Sign in again to continue.')).toBeDefined();
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('is no field for an account without a password, which is told what to do', async () => {
      const none = () =>
        refused(403, 'PasswordNotSet', 'This change is confirmed with the current password');
      sessionWith({ hasPassword: false, currentPasswordRequired: false, signedInWith: 'code' });
      server.use(
        http.patch('*/api/users/:userId', none),
        http.post('*/api/users/:userId/identities', none),
      );
      // This session began with a code, so its menu offers a first password already.
      const does = `${WITHOUT} Set a password in the menu with your name, and then make this change. Or ask another administrator to make it.`;
      const refusal = 'Your account has no password to confirm this with.';
      await openUsers(shell);
      let dialog = await linkAttempt();
      expect(passwordField(dialog)).toBeNull();
      expect(within(dialog).getByRole('note').textContent).toBe(does);
      press(dialog, 'Link');
      expect((await within(dialog).findByRole('alert')).textContent).toBe(refusal);
      press(dialog, 'Cancel');
      dialog = await edit(shell, 'Administrator');
      expect(within(dialog).queryByRole('note')).toBeNull();
      fill(dialog, 'E-mail address', 'me@example.org');
      expect(passwordField(dialog)).toBeNull();
      expect(within(dialog).getByRole('note').textContent).toBe(does);
      press(dialog, 'Save');
      expect((await within(dialog).findByRole('alert')).textContent).toBe(refusal);
    });

    it('tells an account without a password that signed in through the provider what the installation offers', async () => {
      const noted = async () => {
        const dialog = await linkAttempt();
        expect(passwordField(dialog)).toBeNull();
        const { textContent } = within(dialog).getByRole('note');
        press(dialog, 'Cancel');
        cleanup();
        return textContent;
      };
      const throughProvider = { hasPassword: false, signedInWith: 'provider' } as const;
      const another = `${WITHOUT} Ask another administrator to make this change.`;
      const onTheHost = `${another} The password of the first administrator can also be set on the host of this installation.`;
      for (const [offered, localLogin, told] of [
        [
          providerMethods,
          true,
          `${WITHOUT} Sign in with a code, set a password in the menu with your name, and then make this change. Or ask another administrator to make it.`,
        ],
        // Without mail no code is sent; with the local login off, a password signs in the first
        // admin alone. The host sets the password of the first admin in both.
        [{ ...providerMethods, code: false }, true, onTheHost],
        [providerOnlyMethods, false, another],
        [providerOnlyMethods, true, onTheHost],
      ] as const) {
        sessionWith({ ...throughProvider, localLogin });
        methodsWith(offered);
        await openUsers(shell);
        expect(await noted()).toBe(told);
      }
    });

    it('tells who does not know the password what to do where no code sets another', async () => {
      const another = 'If you do not know it, ask another administrator to make this change.';
      const onTheHost = `${another} The password of the first administrator can also be set again on the host of this installation.`;
      for (const [offered, localLogin, told] of [
        // The local login on without mail, and off for everybody but the first admin.
        [{ ...providerMethods, code: false }, true, onTheHost],
        [providerOnlyMethods, false, another],
        [providerOnlyMethods, true, onTheHost],
      ] as const) {
        sessionWith({ signedInWith: 'provider', localLogin });
        methodsWith(offered);
        await openUsers(shell);
        let dialog = await linkAttempt();
        expect(passwordField(dialog)?.required).toBe(true);
        expect(within(dialog).getByRole('note').textContent).toBe(told);
        press(dialog, 'Cancel');
        // Without mail no new address is taken, so the link alone is told of (above).
        if (!offered.password) {
          dialog = await edit(shell, 'Administrator');
          fill(dialog, 'E-mail address', 'me@example.org');
          expect(within(dialog).getByRole('note').textContent).toBe(told);
        }
        cleanup();
      }
    });
  });
}

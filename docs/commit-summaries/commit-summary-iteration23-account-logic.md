# Commit summary: the account and the administration of users shared by both shells (iteration 23, T10, workset 1)

## Scope

This is the first workset of #178 (T10), on the branch `feat/178-touch-shell-access` from `main` at `c25edf3`, the merge of #202. The touch shell gets the classic shell's access, account, and administration. This workset moves what of them still lived in the classic shell's own screens to shared modules, without a change of behaviour. The touch shell may not import from `admin/` (`.dependency-cruiser.cjs`).

The dialog of a model's grants (`access/AccessDialog.tsx`), the change of a password (`session/ChangePasswordDialog.tsx`), and the sign-in (`session/LoginScreen.tsx`) were shared already.

## Changes

- **The administration's dialogs and API** move from `admin/` to `users/`, unchanged:
  - `UserDialog.tsx`, `SetPasswordDialog.tsx`, `IdentitiesDialog.tsx`, `AttemptsPanel.tsx`, `usersApi.ts`;
  - the styles, as `users/Users.module.css`.
- **The administration's state and the rest of its dialogs** move from `admin/AdminUsers.tsx` to `users/usersScreen.tsx`:
  - `useUsersScreen`: the users with the tombstones on request, sorted; the provider; the open dialog; the status; End Sessions and Clean Up Grants with their messages;
  - `UsersDialogs`: the dialog that is open, the delete's confirmation and the password shown once included.

  The classic screen (`admin/AdminUsers.tsx`) keeps its table and header, on them.
- **The account's entries** move from `session/UserMenu.tsx` to `session/account.tsx` (`useAccount`):
  - the way the session began;
  - "Users..." for an admin;
  - "Change Password..." or "Set Password...", with its dialog;
  - "Sign Out Everywhere" and "Sign Out".

  The classic user menu shows them as before, with the switch to the touch shell between "Users..." and the password.

## Behaviour

Nothing can be observed in the classic shell: the administration, the user menu, and their dialogs show the same entries, in the same order, from the same state.

## Archi sources

None: Archi has no counterpart of the users, the sessions, or the grants.

## Validation

- **`pnpm check`** passed: 3137 unit tests, with 1 skipped, and the performance tests. The tests of the administration, the session, and the access (`admin.test.tsx`, `session.test.tsx`, `access.test.tsx`) pass unchanged.
- **The smoke stack and the GUI suite** run on the next workset, which ends the pull request. There, the classic shell's flows of the administration, the session, and the access (`admin-users.spec.ts`, `session.spec.ts`, `access.spec.ts`, `sso.spec.ts`) cover the moved code.

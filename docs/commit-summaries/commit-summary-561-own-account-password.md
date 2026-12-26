# Commit summary: an admin's own password is not set through the administration of users (#561)

Closes #561.

## Scope

The owner's decision of 2026-12-26 on issue #561, its option 1. `POST /api/users/{userId}/password` refuses the account of the admin who calls it with `400 OwnAccount`, as the routes beside it do for the own level, the own state, and the own deletion. Both shells leave "Set Password..." out of the own row. An admin changes their own password as every user does: through the own menu, with the current one, or in a session begun with a code.

## Changes

- **The route** (`apps/app-api/src/routes/users.ts`): the refusal comes before anything else that the route does. An account has one name in the path: the contract takes an ID in small letters only, and the router decodes the path before the route sees it. The description in the contract says so, and the OpenAPI document and the client (`packages/app-api-client`) are generated anew.
- **The classic shell** (`apps/web/src/admin/AdminUsers.tsx`) and **the touch shell** (`apps/web/src/touch/TouchAdmin.tsx`): the own row offers neither the password nor the delete. The account's menu, which both shells share, is unchanged.
- **Tests:**
  - `apps/app-api/test/users-routes.test.ts`: the refusal for the ID as it is and percent-encoded, with a generated, a given, and a weak password; the ID in capitals, which is none; nothing written, the session and the password as they were; and another admin who sets the password.
  - `apps/web/test/admin.test.tsx` and `apps/web/test/touchAccount.test.tsx`: every action of the own row and of another user's, and "Change Password..." in the admin's own menu.
  - The smoke suite's step on the management of users asks for the refusal, with the password that the admin has, so that the suite can still sign in when the refusal is lost. The GUI flows `admin-users` and `touch-shell-account` read the actions of the own row.
  - The reviewed access table (`apps/app-api/test/access-table.ts`) says whose password the route sets.
- **Documents:** [ADR-0017](../adr/0017-email-login-and-one-time-codes.md), "The password of an admin", with what follows for an admin who does not know the current password; a sentence in [ADR-0016](../adr/0016-end-user-authentication-and-https.md); a row in the [ADR index](../adr/README.md); decision 5.18, the rules, the route table, and the screens of the [authentication plan](../end-user-authentication-plan.md); `docs/testing.md`; and the inventory of `docs/touch-shell-plan.md`.

## Comparable places checked

- **The routes of `users.ts` that change an account** were each read for what they do with the own one. The level, the state, the password, and the deletion of the own account are refused, each with `400 OwnAccount`, and the contract says so at each of the three routes.
- **The suites:** neither the smoke suite nor a GUI flow set the admin's own password through this route. The access matrix calls it for a guest that it makes, and changes the password of every role, the admin's included, through `POST /api/session/password` with the current one. So no step had to go another way.
- **The break-glass** (`docs/testing.md`) sets the password from its file and asks for a change at the next sign-in, which the own route makes. It does not use this route, and its text stays.

## Archi

Nothing ported; Archi has no users.

## Validation

- `pnpm check`: passed, 412 test files with 6,620 tests passed and 2 skipped, and the 32 performance tests. A first run under a heavy load of the machine failed two timed tests that this change does not touch (`apps/app-api/test/layout.test.ts` and `packages/archimate-io/test/archive-work.test.ts`, each at its time limit); both pass alone and in the second run.
- The smoke suite on a fresh smoke stack with Trilibre at `main`, `0c7ab0c`: 173 of 173 steps passed. The GUI flows `admin-users` and `touch-shell-account`: 11 tests passed.
- **Mutations,** each of which fails a test: the route without the refusal; the refusal only after the password was looked at; the classic shell with the action on the own row; and the touch shell with it.
- Not run: the rest of the GUI suite, which CI runs, and the preview with this change.

## Known limitations and follow-up

- An installation that sends no mail and has one admin has the break-glass on the host as the only way for that admin to set a password without the current one. It works for the admin who holds the first admin's address (ADR-0017).

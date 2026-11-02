# Commit summary: iteration 20c, workset E6, the web

## Scope

Workset E6 of iteration 20c (the plan's section 9, ADR-0017), on `email-login`, built together with the app-api's workset E4 (the previous commit): the web signs in by address with the password or a mailed code, asks for the code when the address is not verified yet, lets a user without a password set a first one, and the administration manages users by address. The Playwright flows follow with the smoke suite (E5), as both need the smoke stack's Mailpit.

## Changes

- `apps/web/src/session/LoginScreen.tsx`: the e-mail address and the password; "E-mail Me a Code Instead" (enabled for an address of a valid form); the code step ("We sent a code to x. It is valid for ten minutes.", the code field with `autocomplete="one-time-code"`, "Send Another Code", "Use the Password Instead"); a password sign-in answered `EmailNotVerified` goes to the code step with its own explanation; the refusals `InvalidCode` and `MailUnavailable` have their texts. `session.ts`: `Credentials` by address, `requestCode`, `signInWithCode`; the password change without a current password for a user without one.
- `ChangePasswordDialog.tsx`, `SessionGate.tsx`, `UserMenu.tsx`: "Set Password..." and a dialog without the current password for a user without one (`hasPassword`, passed as a property, which keeps the session modules free of a cycle).
- `apps/web/src/admin/UserDialog.tsx`: the address first and required; no username; for a new user no password (the default: the user signs in by code), a generated one, or a typed one, "must change" only with a password; a changed address says it must be verified again. `SetPasswordDialog.tsx`: the choice's type. `AdminUsers.tsx`: the columns "E-mail address" and "Verified" instead of the username, sorted by address. `access/AccessDialog.tsx`: the address next to the name.
- `packages/texts/src/en.ts`: the sign-in by address, the code step, "Set Password...", the administration's address texts.
- Tests: the fixtures by address (`session.ts` with `ADMIN_CODE`, `access.ts`, `users.ts` with the verification), the fixture server's sign-in by address and the two code routes, the administration's handlers by address; `session.test.tsx` (by address; three new tests: a code instead of the password with a wrong code and another code, the verification asked by a password sign-in, an installation without mail), `admin.test.tsx` (the address and its verification in the table, a new user with a generated password and one without, an address changed), `access.test.tsx` (the address in the dialog).

## Archi sources

None.

## Validation

`vitest run apps/web`: 382 tests in 44 files pass; `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm depcruise`: clean. Not performed yet: the GUI tests (E5).

## Known limitations and follow-up

- The sign-in screen remembers no address between visits; the browser's autofill does (`autocomplete="username"` on the address).

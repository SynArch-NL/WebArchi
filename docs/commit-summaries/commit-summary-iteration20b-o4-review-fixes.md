# Commit summary: the review fixes of workset O4 of iteration 20b

## Scope

The own review of pull request #129 (issue #122), the full form, with a second agent refuting against the plan's section 10 and ADR-0017: eight findings, two of them design-level, all fixed in this commit.

## The findings

1. **A user from an attempt kept `emailVerified: true` after the admin changed the address** (fixed, with 4): the verification is the app-api's, from the attempt, and the dialog's hint follows the address typed: yes only for the address the token named.
2. **A whitespace subject reached the store** (fixed; narrowed: the shape refused it with an opaque error): `checkedSubject` serves the create and the link routes alike, `400 ValidationFailed` as before on the link.
3. **The menu offered the password to every admin where the local login is off** (fixed, design): the web equated an admin with the break-glass, which is one address the methods do not name. The session now says per user whether the password and the code take them (`localLogin`: the local login on, or the first admin's break-glass held by an enabled admin), the menu shows that answer, and `POST /api/session/password` refuses with `403 LocalLoginOff` where it is false, so no password is set that no sign-in would take.
4. **`emailVerified` on `POST /api/users` bypassed ADR-0017's verification** (fixed, design): the field is gone. The app-api peeks at the attempt of the identity given and marks the address verified only when that attempt's ID token said `email_verified` for the very address posted; another address is a new, unverified one, as any new address is. The attempt store got `peek`, beside `take`. Without mail a user is created with an identity alone.
5. **No focus after "Sign in with a password instead"** (fixed): the effect depends on the form's state.
6. **A failed read of the methods fell back to the full local login** (fixed; narrowed: it needs a failing public GET): the screen says the methods could not be read, with "Try again", and offers nothing it did not get from the app-api; while they are read it says so with a text of its own.
7. **`messageOf` copied twice more** (fixed): one helper beside `api` in `api/queries.ts`, used by the administration's screens.
8. **`useAttempts` took an `enabled` nobody passed** (fixed; the exported query builders follow the file's pattern and stay).

## Archi sources

None.

## Validation

- `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm generate:check` (the app-api client regenerated: `localLogin` on the session, `emailVerified` gone from the new user): clean.
- `pnpm test`: 246 files, 2,803 tests passed (the attempt store's peek, the verification from the attempt for the same address alone, the whitespace subject refused, the session's `localLogin` for the first admin and for a second admin with the password change refused, the methods failure with "Try again", the menu without a password where the local login does not take the user, the hint following the address).
- On a fresh smoke stack under the repository's lock, HealthyData `main` at 5cd8efb: `pnpm smoke:integration` 144 of 144 steps passed; `pnpm test:gui` 124 passed, the three single sign-on flows included.

## Limitations and follow-up

- None beyond those of the first commit summary.

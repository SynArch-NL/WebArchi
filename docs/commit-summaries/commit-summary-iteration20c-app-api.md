# Commit summary: iteration 20c, workset E4, the app-api

## Scope

Workset E4 of iteration 20c (the e-mail address as the login and one-time codes; the plan's section 9, ADR-0017), on `email-login`: the app-api signs users in by their address, with the password or with a one-time code mailed to it, verifies addresses by such a code, and manages users by address. The generated client follows; the web's matching slice is the next commit (E6), built together with this one, as the client's types change under the web.

## Changes

- **The store** (`access/store.ts`): `User.email` and `emailVerifiedAt`; `NewUser` takes an address (and `emailVerified` for the first admin) instead of a username; `userByEmail`; uniqueness by address under the registry's lock (`EmailTaken`); `markEmailVerified`, `setVerifiedEmail`; `updateUser` changes the address (unverified again, free among the users that are not deleted) and no longer removes it; a tombstone loses its address and its verification. `UsernameTaken` is gone.
- **The codes** (new `access/codes.ts`): six digits from `randomInt`, ten minutes, one use, five tries, the latest replacing the earlier, kept as an HMAC under the session key in memory; `codeMail` writes the mail (the code, its validity, the web's address, no link that signs in). `access/rate-limit.ts`: `createRequestLimiter` with three requests per address and twenty per client address in fifteen minutes.
- **The session routes** (`routes/session.ts`): `POST /api/session` takes `{ email, password }`; the right password with an unverified address mails a code and answers `403 EmailNotVerified` (`503 MailUnavailable` without mail); new `POST /api/session/code` (`202` the same for every address of a valid form, the mail after the answer, only to an enabled user's address; `429`; `503`) and `POST /api/session/code/verify` (the session, the address verified, the actor of that change the user; `401 InvalidCode`, wrong codes counted in the per-address limit); `GET /api/session` answers `email`, `emailVerified`, `hasPassword`; the password change asks for the current password only when the user has one. The authenticated session carries `hasPassword`.
- **The user routes** (`routes/users.ts`): a new user has an address (required) and a password given, generated on request (`generatePassword`), or none (`400 PasswordConflict` for both); the address may change (`409 EmailTaken`) and no longer be removed; the records carry `emailVerified`; the directory shows the address to every signed-in user (decision 9.2) and the verification to admins, searches the address and the name. The grants' records name the address (`routes/access.ts`).
- **The password policy** (`access/password.ts`): a password may equal none of the user's logins (`EqualsLogin`: the address, or a username of before).
- **The bootstrap** (`access/bootstrap.ts`): the first admin is created with `WEBARCHI_BOOTSTRAP_ADMIN_EMAIL`, verified by configuration (without it, a configuration error, as the address is the login); an existing `admin` without an address gets it at start; the break-glass finds the admin by the address, else by the name `admin`. `server.ts` wires the codes, the limits, and the address.
- `packages/app-api-client`: regenerated (the OpenAPI document and the types).
- **Tests**: `access-store.test.ts` (the address, its verification, its change and uniqueness, the tombstone without it; the races by address), `grants.test.ts`, `session-routes.test.ts` (sign-in by address; eight new tests: a code request answered alike for a known and an unknown address and mailed to the known one only, a code once as a cookie or a bearer and not after ten minutes, five wrong entries and a replaced code, the verification asked by a password sign-in, a disabled user mailed nothing, the per-address limit, a user without a password who signs in by code and sets a first one, an installation without mail), `users-routes.test.ts` (rewritten for the address: a given, a generated, and no password; the verification through the code at a first sign-in; `EmailTaken`, `PasswordConflict`, a password equal to the address; the address changed and unverified again; the tombstone without it), `authorization.test.ts` (the role users by address, verified at their first sign-in), `bootstrap.test.ts` (the first admin with its verified address; refused without one; an admin of before given the address and reset by it), `password.test.ts`, new `codes.test.ts` (five tests), new `mail-codes.ts` (reads a code from the recorded mail); the test app gets the codes, the limits, and a mailer that sends or refuses.

## Archi sources

None.

## Validation

`vitest run apps/app-api`: 652 tests in 61 files pass; `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm depcruise`, `pnpm generate:check`: clean on the tree with E6. Not performed yet: the smoke suite and the GUI tests (E5 converts them; the stack run follows).

## Known limitations and follow-up

- The codes live in one app-api's memory (ADR-0017); a restart voids them.
- Self-service change of one's own address is not built (an admin changes it); a forgotten password is no lockout, as the code signs in, but resetting it stays with an admin.

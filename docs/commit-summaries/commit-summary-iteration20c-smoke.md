# Commit summary: iteration 20c, workset E5, the smoke suite, the scripts, and the GUI tests by address

## Scope

Workset E5 of iteration 20c (the plan's section 9, ADR-0017), on `email-login`: every host-side caller signs in by e-mail address, the users the suites make verify their addresses with the code mailed at their first sign-in, read from the smoke stack's Mailpit, and the smoke suite and the GUI tests cover the sign-in by code. The leftovers of the username in the web's texts and in the app-api's comments go with it.

## Changes

- `scripts/lib/mailpit.mjs` (new): Mailpit's API of the smoke stack (`WEBARCHI_SMOKE_MAILPIT_URL`, `http://127.0.0.1:8026` by default); `mailsTo` lists the mails to an address after a time, newest first; `mailMark` answers the IDs of the mails an address holds now; `codeFor` waits for the newest mail after a time and outside such a mark and answers its code. The mark is needed because the app-api mails a requested code after its `202` answer: the first stack run read the user's code of the step before, still within the second's allowance for the clocks, and failed the new step with `401 InvalidCode`. `mailpit.test.mjs`: the code in a mail's text, the newest mail after the time, the wait for a mail after a mark while an older one is within the allowance, and the GUI tests' helper kept equal (the default URL, the domain) with the compose file's published port.
- `scripts/lib/app-api-secrets.mjs`: `SMOKE_ADMIN_USERNAME` gone; `SMOKE_ADMIN_EMAIL` (`admin@webarchi-smoke.test`), `SMOKE_MAIL_DOMAIN`, and `smokeRoleEmail(name)` for the five role users. `app-api-session.mjs`: `signIn` and `installSession` by address; a `403 EmailNotVerified` is completed with the code that `codeOf(email, after)` reads, when given.
- `tests/integration/smoke-suite.mjs`: the role users, the made user, the owner, the leaver, the concurrent create (`409 EmailTaken`), and the login limit by address; the admin's session by address and verified; the directory shows the address to every signed-in user (decision 9.4 of ADR-0017) but no level, state, or verification; a helper `signInAs` completes a first sign-in with the code from Mailpit. A new step "one-time code": `POST /api/session/code` for an unknown address and for the user's address in capitals answers `202` alike, one mail reaches the user and none the unknown address, a wrong code answers `401 InvalidCode`, the code with spaces around it signs in once, and its second use answers `401 InvalidCode`. Another new step, "the code limit": four code requests for one throw-away address in changing case answer `202` three times and then `429 TooManyAttempts` with `Retry-After`, and no mail goes to it. The made user's first password sign-in is asserted as `403 EmailNotVerified`.
- `tests/gui/mailpit.ts` (new): the codes for the GUI tests, `firstSignIn` on the login screen and `firstSignInByApi` with the bearer form. `tests/gui/auth.ts`, `global-setup.ts`: the admin by address.
- `tests/gui/specs/session.spec.ts`: the login by address; a made user's first sign-in goes to the code step, a wrong code is told, the mailed code signs in and verifies the address (the admin reads it so), and the forced change follows; a new test signs a user without a password in by "E-mail Me a Code Instead", sets a first password without a current one, and signs in with it after. `admin-users.spec.ts`: the address in "New User...", "Not yet" in the Verified column, the columns shifted by one, the user's first sign-in with the code. `access.spec.ts`, `read-only.spec.ts`: users by address, the first sign-in with the code; the Access dialog shows `Administrator (admin@webarchi-smoke.test)`.
- The username's leftovers: the web's texts (the directory's hint, the delete question: the address is free again), the Access dialog's class `.email`, the comments of `usersApi.ts`, `accessApi.ts`, `ChangePasswordDialog.tsx`; the app-api's login limiter counts by address (`LOGIN_FAILURES_PER_EMAIL`, its parameters and comments; behaviour unchanged), and the comments of the registry and the store.
- The web's recorded fixtures (`archisurance.ts`, `operations.ts`, `metamodel.ts`, `validation.ts`) hold no user data but IRIs and still fit the contract (the typecheck), so they are not recorded again; the hand-written session, access, and users fixtures changed with E6.
- `docs/testing.md`: the sign-in by address of the scripts and suites, the codes through Mailpit, the public sign-in routes, the smoke steps by address with the new step, the GUI tests' flows.

## Archi sources

None.

## Validation

- `pnpm check` (generation, typecheck, lint, format, depcruise, 2618 unit tests in 231 files, 10 performance tests): clean, before the code-limit step and the mark; afterwards the Mailpit helper's tests (5), the session helper's and the secrets' tests, the GUI tests' typecheck, eslint and prettier on the changed files: clean.
- The stack runs on the smoke stack under the machine-wide lock, with HealthyData at `origin/main` `7a96e79` (`pnpm healthydata:check`):
  - the first run: 135 of 136 smoke steps and 108 of 112 GUI tests. The new code step read the user's code of the step before (the mark above fixes it), and four GUI tests failed on `getByLabel('Code')`, which also matches the code step's form, labelled by its heading "Enter your code" (now `exact: true`);
  - the second run, with both fixes and the code-limit step: 137 of 137 smoke steps and 112 of 112 GUI tests; the stack down afterwards.
- Not performed: the web's fixture recorder (see above); the preview, which gets 20c with E7.

## Known limitations and follow-up

- The suites read the codes from Mailpit and so need the smoke stack; the preview has no Mailpit and gets its mail provider with workset E7 (decision 9.8 is open).
- The app-api's limits on code requests (three per address and twenty per client in fifteen minutes) are in memory; the suites stay well below them in one run, and a restart of the app-api by `pnpm stack:test:up` resets them.

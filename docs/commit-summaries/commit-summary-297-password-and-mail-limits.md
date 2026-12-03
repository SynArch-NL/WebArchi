# Commit summary: the password change and the verification mail are limited as the sign-in is (#297)

## Scope

Issue #297, a medium finding of the quality review 2026-12 (#333). Two session paths verified a credential or sent mail without the limits of the sign-in routes:

- `POST /api/session/password` verified the current password at every request and counted nothing: twelve wrong values from one session answered `401` twelve times, never `429`. Whoever held a session could guess the password as fast as scrypt allowed, and any signed-in user could keep busy the threads of the pool that every sign-in needs.
- A sign-in with the right password of an address that still needs its verification mailed a code every time, outside the limits of code requests, and each mail voided the code before.

Both are confirmed by the new route tests, which fail on `main` (below). The limits themselves, their numbers and whether they count per address or per address and client, are the open decision of issue #296; this change uses the existing limiters with their numbers and keys.

The branch is `fix/297-password-and-mail-limits` from `main` at `ce52d8d`.

## Changes

- **`apps/app-api/src/routes/session.ts`, the password change:** when the current password is needed (the user has one and the session did not begin with a code), the route takes the login limiter for the user's address before it verifies anything, as the sign-in does: `429 TooManyAttempts` with `Retry-After` while the address is refused, also for the right password, and the attempts under way count, so parallel guesses stay within the limit. A wrong current password is recorded as a failed sign-in of the address; the right one counts as a success, which clears the address's failures. A user without an address is counted by its IRI. A missing current password still answers `401` without counting, as nothing is verified.
- **The session ends:** five wrong current passwords of a user in fifteen minutes (the login limiter's numbers, `LOGIN_FAILURES_PER_EMAIL` and `LOGIN_WINDOW_SECONDS`) end every session of the user: the credential version is raised as "sign out everywhere" does, the cookie is cleared, and the answer is `401 Unauthenticated`, which the web already takes for an ended session and shows the sign-in for. This count is kept per user apart from the login limiter, so that failures at the sign-in, which anyone may cause, end no session, and one there in between neither saves the guessing session nor resets the count. A failed write of the credential version answers `503` and leaves the failures counted, so a wrong current password that again makes five in fifteen minutes tries it again (corrected by the review of pull request #341: the count does not stay at its limit once failures leave the window).
- **`apps/app-api/src/routes/session.ts`, the verification mail of a password sign-in:** before it mails, it takes the per-address limits of a code request, in the same count as `POST /api/session/code` (three per address in fifteen minutes, ten a day), and answers `429` with `Retry-After` beyond them; no code is issued then, so the code mailed before stays valid. It does not take the client's limit, which bounds how many addresses one client may have mailed: the client has proven the address's password within the limits of failed sign-ins, and one client's code requests (an office's, a test runner's) should not refuse a user's verification.
- **`apps/app-api/src/access/rate-limit.ts`:** `takeAddressCode`, the per-address part of `takeCodeRequest`, which now calls it after the client's limit; and `createFailureCount`, a count of failures per key in a window that tells when a key's failures in the window reach its limit.
- **The OpenAPI document** describes both and adds `429` to the password change; the app-api client is regenerated.
- **Documents:** ADR-0017 records the two limits, the choice to end every session rather than the one that guessed, and its consequences; `docs/end-user-authentication-plan.md`, section 9 (the routes table and "Limits"), says the same.

Comparable paths, as the issue names them. `verifyPassword` has two callers, both in `session.ts`: the sign-in, which was limited already, and the password change, now limited. `sendCode` has two callers, both in `session.ts`: `POST /api/session/code`, which was limited already, and the sign-in's verification mail, now limited. Nothing else issues a code or sends mail (`codes.issue` and `mailer.send` are called from `sendCode` only). `hashPassword` (scrypt without a verification) is called by the bootstrap, by an admin's setting of a password, and by the password change after its check; none of them verifies a guess, so they are outside the issue.

Archi sources: none; this is WebArchi's own access control.

## A choice to look at

Five wrong current passwords end **every** session of the user, not only the one that sent them. A token is stateless, so ending one session can only clear its cookie, which leaves a copied or bearer token valid until it expires; raising the credential version is the only way that holds. The cost: whoever holds a session of the user, a stolen one too, can sign the user out everywhere with five wrong passwords. That session could already do so with `POST /api/session/end-all`, and the user signs in again with the password, which the holder lacks, once the address is no longer refused (within a minute). Recorded in ADR-0017.

## Tests

- `apps/app-api/test/session-limits.test.ts` (new), over HealthyData in memory:
  - a wrong current password after four failed sign-ins refuses the address: the sign-in and the change answer `429` with `Retry-After: 60`, the change before the right password is verified; after the minute the change succeeds; one wrong password ends no session;
  - failures at the sign-in alone refuse the change with `429` and end no session;
  - the fifth wrong current password answers `401 Unauthenticated`, raises the credential version, and ends both of the user's sessions; the user signs in again after the minute;
  - a cookie session that ends so gets its cookie cleared;
  - a failure at the sign-in between the wrong current passwords neither saves the session nor resets the count;
  - seven parallel wrong current passwords: two `429`, four `InvalidCredentials`, one `Unauthenticated`;
  - the right current password clears the count;
  - the verification mail of a password sign-in: three sign-ins mail three codes, the fourth answers `429` without a mail, and the last code still signs in; three code requests for the address refuse the sign-in's mail; the client's limit of code requests, spent at other addresses, does not refuse it.
- `apps/app-api/test/codes.test.ts`: `takeAddressCode` shares the address's count with `takeCodeRequest` and counts no client.
- `apps/app-api/test/rate-limit.test.ts`: `createFailureCount` reaches the limit per key, stays there while the failures are in the window unless it is cleared, and forgets failures beyond the window.

With the change to `session.ts` and `rate-limit.ts` undone, eight of the ten route tests fail, as do the two unit tests; the two route tests that pass then guard the choices of this change (a success clears the count; the client's limit is not taken).

## Validation

- `pnpm check` passed: the generator check (the app-api client current after its regeneration), typecheck, lint, formatting, the architecture rules, 3397 unit tests with 2 skipped, and the 20 performance tests.
- On a fresh smoke stack with HealthyData at `main` `f6071c6` (`pnpm healthydata:check` confirmed it): `pnpm smoke:integration` passed, 156 of 156 steps. The GUI flows `session.spec.ts`, `admin-users.spec.ts`, and `touch-shell-account.spec.ts` passed (14 tests). The smoke suite needs no new step and no change: it gives no wrong current password, and it mails at most two verification codes to an address, within the limit; the route tests cover the limits.
- Not run: the other GUI flows, which CI runs on the pull request. The preview is not updated by this branch.

## Known limitations and follow-up

- The numbers of the limits and their keys stay as they were; issue #296 decides them, and the count that ends the sessions takes the login limiter's numbers, so a change there carries over.
- The web shows a `429` of the password change as "The password could not be changed: Too many attempts; try again later", the app-api's message; it has no text of its own for it. A `429` of the sign-in shows the web's existing "Wait a minute" text, also when the wait of the code limits is longer, as it does for a code request already; issue #345 (the review fixes remove the sign-in's case).

# Commit summary: the review fixes of no write to a deleted user (#385)

## Scope

The fixes of the first review of pull request #411 (issue #385), on the branch `fix/385-deleted-user-not-enabled` after commit `c887933`. The review kept three findings after the refutation, all P3; candidates that it refuted are not listed here. All three are fixed.

## Findings and what changed

1. **The user's own session routes answered an undeclared `404 UserNotFound` when the user was deleted during the request.** Since `c887933` the store refuses every write to a tombstone, so an admin's deletion that commits between the authentication's read of the user and the route's write made "sign out everywhere" (`POST /api/session/end-all`), the password change and the fifth wrong current password (`POST /api/session/password`), and the sign-in by code that verifies the address (`POST /api/session/code/verify`) answer `404`, which none of them declares, and which the web's "sign out everywhere" showed as a refusal. Now:
   - **`apps/app-api/src/routes/session.ts`:** `endedByDeletion` answers such a refusal in the signed-in routes as the authentication answers a deleted user's next request: `401 Unauthenticated` with `WWW-Authenticate: Bearer`, the cookie cleared, and the user forgotten from the cache. "Sign out everywhere", the password change, and the fifth wrong current password use it. The sign-in by code answers `401 InvalidCode`, as for an address without a user (ADR-0017), and hands out no session. Each is a status that the route already declares. The web takes each as before: `signOutEverywhere` treats a `401` as a session that has already ended, the session guard ends the session at the password change's `401 Unauthenticated`, and the sign-in screen shows a wrong code for `InvalidCode`.
   - **`apps/app-api/test/session-deleted-meanwhile.test.ts`** (new): each of the four commits a deletion from a second access store over the same HealthyData stand-in, through its hook before the route's dry run, and checks the answer, the challenge, and the cleared cookie; the password change also checks that the tombstone keeps no credential. Without the change to `session.ts`, all four answer `404`.
2. **ADR-0016 said that a tombstone's address change is refused as for no user, but without mail the route answered `503 MailUnavailable`.** The route was changed, so that the ADR's promise holds: `PATCH /api/users/:userId` (`apps/app-api/src/routes/users.ts`) refuses a tombstone with `404 UserNotFound` before an installation without mail weighs its address, as the store refuses it. The test of an installation without mail in `apps/app-api/test/users-routes.test.ts` deletes a user and changes its address: `404`, where it answered `503` without the change. ADR-0016's bullet says so, and also states the answer of the user's own routes from finding 1.
3. **The commit summary of `c887933` named neither the outcome of `pnpm check` and of the smoke run nor the HealthyData commit.** It deferred to the pull request, because a summary is part of the commit that the checks run on. They are recorded here: for `c887933`, `pnpm check` passed (348 test files, 5111 tests), and the integration smoke on a fresh smoke stack passed 163/163 steps against HealthyData `f6071c6` (`origin/main`). The validation of this commit follows. The first summary stays as it is, because what it says is true of its own commit.

## Choices

- **401 rather than declaring the 404.** The review gave two options: answer the deletion as an ended session, or declare the `404` on the three routes and accept it. The `401` is chosen because ADR-0016 treats a deletion as a revocation of the session, the authentication already answers a deleted user so, and the web already handles it; a declared `404` would have needed handling in the web, and "sign out everywhere" would have shown a refusal for a sign-out that the deletion had already done.
- **The route refuses the tombstone, rather than an ADR that promises only the refusal.** The route is changed, so that an admin working from a stale list gets the same answer for a deleted user with or without mail, and the ADR keeps one promise for every write to a tombstone.

## Validation

- `pnpm exec vitest run` of `session-deleted-meanwhile`, `users-routes`, `session-routes`, `session-limits`, and `access-store` in `apps/app-api`: all pass.
- Mutation: with `session.ts` and `users.ts` as in `c887933`, the four new route tests answer `404` where `401` is expected, and the test of an installation without mail answers `503` where `404` is expected.
- `pnpm check`: passed on the tree of this commit (349 test files, 5115 tests, 2 skipped; the performance tests 20 of 20). Two earlier runs under load each failed on one timed test that this commit does not touch, which passed alone and in the third run: `markdown-text.performance.ts` (two budgets of 2 s, while the smoke stack was being built) and `read-bounds.test.ts` (a socket hang-up after 5.5 s).
- Integration smoke (`pnpm smoke:integration`) on a fresh smoke stack with the code of this commit: 163/163 steps passed, HealthyData `f6071c6` (`origin/main`). No GUI spec was run: no GUI flow changed.

## Known limitations and follow-up

- The descriptions of the routes in the OpenAPI document do not name the deletion during a request; the answers are statuses that each route declares already.

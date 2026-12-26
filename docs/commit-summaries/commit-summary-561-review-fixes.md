# Commit summary: the review fixes of the admin's own password (#561)

Refs #561, pull request #590. It builds on `docs/commit-summaries/commit-summary-561-own-account-password.md`.

## Scope

The findings of the agent's own review of pull request #590: three, all P3 and all fixed. The behaviour does not change.

## Findings and what changed

- **What another answer than the refusal does to the smoke suite.** A password that is set ends the admin's session, so the steps after it fail too. The step's comment and the first summary say what the same password is for: the suite and the GUI tests can still sign in.
- **No test held that the refusal comes before the route reads the user.** `apps/app-api/test/users-routes.test.ts` holds it: a refused request reads the user once at most, for its authentication. With the check moved behind the read the test fails.
- **What is left for an only admin** without a password, or with another address than the first admin's, was in no document. ADR-0017 names a sign-in with a code, another admin, and what the break-glass needs.

## Validation

- `pnpm check` passes: 6,620 tests, 2 skipped, and the 32 performance tests.
- Not run: the smoke suite again, which runs in the pull request's CI; in its step only a comment has changed.

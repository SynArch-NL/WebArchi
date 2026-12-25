# Commit summary: the second review's fixes of the app-api that builds only with end users

Refs #316, pull request #558. It builds on `docs/commit-summaries/commit-summary-316-review-fixes.md`.

## Scope

The findings of the agent's second review of pull request #558, of the commit of the first review's fixes alone: five, all P3 and all fixed. Nothing under `apps/app-api/src` changes.

## Findings and what changed

- **The test of a read route while Trilibre is unreachable** (`apps/app-api/test/read-routes.test.ts`) shows by the list of handled requests that the route failed, and not a hook before it.
- **Every failure of a route in `failure-answers.test.ts`** is held to have reached the route now, those of the users, the grants, and the sign-in included, as the summary of the first round already said. The two cases of a hook's own lookup stay as they are.
- **The comment of `lookUpOwner`** (`apps/app-api/test/fixed-owner.ts`) says which failed writes end the keeping of a role, and why for good in the tests.
- **Two sentences of the first round's summary** are corrected there: `docs/testing.md` names what the harness gives, not all that a test may give; and a route declared public by mistake runs with the hooks and the guard in place.

The two alerts of the code scan on the pull request, on the authentication's and the authorization's hook in `apps/app-api/src/app.ts`, are on `main` as well: the lines moved with the change of their indentation. #569 judges them.

## Archi

Nothing ported.

## Validation

- `pnpm check`, with `main` at `57994084` merged in (#322, #305, and #565 among it): passed, with 5,992 unit tests (2 skipped) and 32 performance tests. The merge took the hooks of `exchange-routes.test.ts`, `models.test.ts`, and `trust-proxy.test.ts` without a limit of their own, as #565 has it.
- Not run: the smoke suite, which runs in the pull request's CI. No Trilibre commit was tested in this round (`main` was `0c7ab0c`).

## Findings not fixed

None.

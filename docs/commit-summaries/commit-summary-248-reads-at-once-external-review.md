# Commit summary: the list of models reports a failure of the models at once (#248)

## Scope

The fix for the external review of pull request #259 (issue #248) at `2005552`. Its one finding (P2) stands and is fixed.

## Finding and change

- **A failure of the models waited for the grants** (`apps/app-api/src/routes/models.ts`, F8). The route read the models and the caller's grants with `Promise.allSettled`. When the models failed while the grants were slow, it answered only once the grants had answered or reached their time limit, where before it answered the models' `503` at once. Both reads still start together, but the models are awaited first, so their failure is answered at once. The grants are awaited after them, and their failure is handled meanwhile. A new test in `apps/app-api/test/reads-at-once.test.ts` lets the grants never answer: the route answers `503` at once. Against the code with `allSettled`, the test does not end.

No Archi source is involved.

## Validation

- `pnpm check` passed: 3257 unit tests, with 1 skipped, and the performance tests.
- The smoke suite was not run again: the change concerns a failure of the catalog, which the smoke stack does not cause, and the unit tests cover it. The first commit's stack runs stand, HealthyData at `origin/main` `f6071c6`, and CI runs the full smoke suite on the pull request.

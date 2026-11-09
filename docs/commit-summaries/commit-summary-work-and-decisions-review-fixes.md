# Commit summary: the review of the move to "Work and decisions"

Refs #65.

## Scope

The review of pull request #66 in its lighter form (reviewer angles, then a second agent that tried to refute every finding; posted as a comment review on `77b844b`). Of seven candidates four were refuted and three stand.

## Fixed

- **F3:** the folder overviews in `README.md` and `docs/development-agreements.md` no longer list the removed to-do file.

## Fixed in the last commit of the pull request

- **F1:** the comment in `tests/integration/measure-mutations.mjs` points to the issue about the import at the capacity budget, which exists only just before the pull request is marked ready.
- **F2:** the summary said that CI runs the smoke suite, which it skips for a pull request of documentation only. The fix of F1 touches a script, so the sentence holds for the pull request as a whole; the smoke run is checked after the last commit.

## Refuted

- `README.md:137`: the development plan still has a section "Decision points", with the open ones.
- The feature prompt in the development agreements: it says to follow `AGENTS.md`, whose rules cover opening the issue.
- `AGENTS.md`, the size of an issue against `Refs`: one is the size of an issue, the other how a pull request links; a stacked pull request is the named exception.
- The summary's claim about the Current section of the to-do file: it did name a pull request that was merged.

## Validation

`pnpm format:check` is clean. Only documents change here, and `pnpm check` was green on `77b844b`. No stack test was run, so no HealthyData commit applies.

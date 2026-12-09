# Commit summary: the review fixes of the layout queue's bound (#451)

## Scope

The fixes of the own review of pull request #452 (three reviewers, correctness, security and tests, and documents and rules, then a refutation): three findings held, all on the documents; the correctness and the security-and-tests angles found nothing.

## Changes

- `docs/commit-summaries/commit-summary-451-layout-queue-bound.md` names the results of `pnpm check` and of the smoke run, with the HealthyData commit used (P2), in place of a reference to the pull request.
- ADR-0014, the comment of `LAYOUT_QUEUE_LENGTH` in `apps/app-api/src/models/layout.ts`, and the first commit summary no longer call the view of 9,000 objects with 16,000 connections the largest within the contract (P3): the contract bounds the selected elements, not those that the model relates to them, so a waiting graph is bounded by its model; the figure is the view that the second review of pull request #356 built.
- The doc comment of the error code `LayoutBusy` in `apps/app-api/src/models/operations.ts` names both causes, the wait and the full queue (P3).

No finding was left unfixed. No code changed behaviour.

## Validation

- `pnpm check`, run on this commit; the smoke suite is not run again, as no code changed (the pull request's CI runs it).
- HealthyData `main` at `7befee5` for the smoke run of the first commit.

## Known limitations and follow-up

As in `commit-summary-451-layout-queue-bound.md`.

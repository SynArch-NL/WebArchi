# Commit summary: the fixes of the fifth review of the Validator's IDs to repair (#459)

Refs #459.

## Scope

The agent's own review of the commit that makes the selection follow a repaired view ID in both shells (`commit-summary-459-review-fixes-4.md`) kept one finding after the refutation (P3) and refuted three candidates. The finding is fixed here with a test; no code changes.

## The finding and what changed

- **P3, no test held that a tab behind others gets no selection under its new ID** (`apps/web/src/workbench/Workbench.tsx`, the condition `old.api.isVisible` in `replaceView`). The only test of the handed-over selection repaired a view whose tab was in front, and the other tests of #459 select the view itself, which hands over no figures. A new test in `apps/web/test/workbench.test.tsx` selects a figure in the Layered View, brings a second view to the front of the same area by its link (which leaves the selection as it was), repairs the Layered View's ID in the Validator, brings its tab to the front, and waits until the reads have settled: the scene is drawn and nothing in it is selected. With `&& old.api.isVisible` removed, the test fails (the figure's nine handles are drawn), in three runs out of three.

## Refuted candidates

- The handed-over selection can overwrite a selection made before the new scene arrives: the window is one read of the new view, in front of its area, through the same once-per-request path that a switch from the touch shell and a Validator issue use; the commit did not create it.
- Figures selected in the view are dropped when the workbench selection moved elsewhere: by design, the new tab takes the workbench's selection in the view, so that the view and Properties agree.
- The touch view's `leaving` could stay set if the route does not move: the touch view is mounted per view ID, and the route always moves away from the old ID, so the view that set it unmounts.

## Tests

- `apps/web/test/workbench.test.tsx`: "selects nothing in the tab under the new ID when the tab was behind another" (fails without `old.api.isVisible`). It waits for the drawn view and for the reads to settle, not for the clock.

## Validation

- Targeted: the new test passes; the mutation above makes it fail. The web suite passes (843 tests in 76 files). Prettier and ESLint pass on the changed file.
- `pnpm check`: see the pull request's validation (run after this commit was made).
- No smoke run in this round: the smoke suite and the whole GUI suite run in the pull request's CI. The last local smoke run was the one of the first commit, with HealthyData `7befee5`.

## Known limitations and follow-up

- As before, another client does not follow a new ID (ADR-0007, choice 10).

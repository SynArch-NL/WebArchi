# Commit summary: the GUI flows check their exports in the test (#235)

## Scope

Issue #235. The branch is `test/235-gui-export-check` from `main` at `b3f60b7`, the merge of #233 (#232).

Since #232 every GUI flow that edits checks its model's export in the test with the first step of the app-api's import, the reading and Archi's model checker (`exportPassesTheChecker`). After that check it still imported the export into HealthyData once more and deleted the copy, in every project. The external review of #233 had asked for that, as the touch flows edit differently per device. In CI the GUI step took 18.3 minutes with that way back in two projects, and 21.3 with it in all of them. The time without it is measured on this pull request's run.

The user decided on 2026-11-27 that whether an export imports again is a question for the API, and that one test of it is enough. That test is the operations smoke, which imports its exports of edited models again since the agent's review (`commit-summary-235-gui-export-check-review-fixes.md`). The user accepts the risk that an edit made only through the interface, whose export HealthyData would refuse, is not caught by the GUI suite.

(Corrected after the agent's review. This summary first said that the API's tests already took edited exports back, and that the risk concerned touch edits of one device only. Neither was so.)

## Changes

- **`tests/gui/support.ts`:** `exportPassesTheChecker` checks the export in the test only. No call of it writes to HealthyData any more.
- **What took an export back into HealthyData at this commit:** only unedited models. `apps/app-api/test/round-trip.test.ts` runs against the in-memory HealthyData, without the shapes. The stack smoke suite imports the reference models and the kitchen sink's export again. In the GUI suite, the Open Exchange flow (`exchange.spec.ts`) and the touch shell's library (`touch-shell-library.spec.ts`) import exports of the demo model and of an unedited copy of Archisurance. The review fixes add the edited models.
- **`docs/adr/README.md`:** the decision as a row of "Other decisions".
- **`docs/testing.md`, "GUI tests":** what the check does, where the way back is tested, and the risk the user accepts.

## Validation

- `prettier`, `eslint`, and `tsc --noEmit` of the GUI tests.
- `pnpm test:gui --trace off archi-check editing touch-shell-edits exchange touch-shell-library` on a fresh smoke stack, HealthyData at `origin/main` `f6071c6`: 36 passed and 2 skipped with four workers, and 2 passed in the part that runs alone.
- The full suite runs in the pull request's CI. The pull request records its GUI step time; a commit summary cannot hold the time of the run on its own commit.

## Known limitations

- An edit made only through the interface is checked by Archi's model checker in the test, but its export is not imported into HealthyData. The user accepts this.

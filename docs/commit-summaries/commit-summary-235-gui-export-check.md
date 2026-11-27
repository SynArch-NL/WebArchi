# Commit summary: the GUI flows check their exports in the test (#235)

## Scope

Issue #235. The branch is `test/235-gui-export-check` from `main` at `b3f60b7`, the merge of #233 (#232).

Since #232 every GUI flow that edits checks its model's export in the test, as the app-api's import reads it, with Archi's model checker (`exportPassesTheChecker`). After that check it still imported the export into HealthyData once more and deleted the copy, in every project. The external review of #233 had asked for that, as the touch flows edit differently per device. That way back cost about three minutes of the GUI step in CI: 18.3 minutes with it in two projects, 21.3 with it in all of them.

The user decided on 2026-11-27 that whether an export imports again is a question for the API, and that one test of it is enough in the GUI suite. The user accepts the risk that a touch edit only one device makes, whose export would no longer import, is not caught there.

## Changes

- **`tests/gui/support.ts`:** `exportPassesTheChecker` checks the export in the test only. No call of it writes to HealthyData any more.
- **What still takes an export back into HealthyData:**
  - the API's tests: `apps/app-api/test/round-trip.test.ts` (the export after one operation of every type reads as the stored model), and the stack smoke suite (the reference models, and the kitchen sink's export imported again);
  - in the GUI suite, the flows that import an export through the interface: the Open Exchange flow (`exchange.spec.ts`), and the touch shell's library (`touch-shell-library.spec.ts`, an `.archimate` and an Open Exchange export, in the three touch projects).
- **`docs/adr/README.md`:** the decision as a row of "Other decisions".
- **`docs/testing.md`, "GUI tests":** what the check does, where the way back is tested, and the risk the user accepts.

## Validation

- `prettier`, `eslint`, and `tsc --noEmit` of the GUI tests.
- `pnpm test:gui --trace off archi-check editing touch-shell-edits exchange touch-shell-library` on a fresh smoke stack, HealthyData at `origin/main` `f6071c6`: 36 passed and 2 skipped with four workers, and 2 passed in the part that runs alone.
- The full suite runs in the pull request's CI; its GUI step time is recorded in the pull request.

## Known limitations

- A touch edit that only one device makes is checked by Archi's model checker in the test, but its export is not imported into HealthyData again. The user accepts this.

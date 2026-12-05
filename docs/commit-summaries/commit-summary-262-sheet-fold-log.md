# Commit summary: the views flow of Modern UI records what may fold the details sheet (#262)

## Scope

Issue #262: on CI, the details sheet of Modern UI folded twice in the flow `touch-shell-views.spec.ts` ("creates a view with its viewpoint and builds it with the view objects, a reference among them"), and the cause was not in the trace. Local runs did not reproduce it: slow answers, a slow server, a throttled CPU, and 16 runs with four workers at once. The user chose on 2026-11-28 to log in the flow, so that the next failure on CI says which of the ways that fold the sheet did. This workset does that and fixes nothing yet, so the pull request refers to #262 without closing it. The branch is `test/262-sheet-fold-log` from `main` at `e2f905f`.

## Changes

- **`tests/gui/sheet-record.ts` (new):** `recordSheetAndHistory(page)` starts a record before the page loads.
  - In the page:
    - every move of the history (`pushState`, `replaceState`, `go`, `back`, `popstate`, `hashchange`), with its state and address;
    - every change of the sheet's head, expanded or folded;
    - the action bar of the selection as it comes and goes.
  - Beside the page: the edits (`POST …/operations`) and the reads of the views, with their answers.

  All are on one clock, `Date.now()`. It answers a function that, for a test that failed, attaches the record to the result as `sheet-and-history` and prints it in the log.
- **`tests/gui/specs/touch-shell-views.spec.ts`:** every flow of the file starts the record, and its `afterEach` attaches it when the flow failed. Its four ways that fold the sheet leave a trace in the record:
  - a change of the view, by the address;
  - back through the layers, by a `popstate` without a `go` before it;
  - the head's button, and a swipe, by the sheet's change without either.

No Archi source is involved.

## Validation

- Lint and the GUI tests' typecheck passed for the two files.
- On a fresh smoke stack, HealthyData at `origin/main` `f6071c6`:
  - `pnpm test:gui --trace off touch-shell-views`: 6 passed, on the phone, the tablet, and the PC;
  - a run of the flow with an assertion added for the purpose, which failed after the sheet's step, printed the record of 39 lines. The assertion was taken out again.

## Known limitations

- The record helps only once the flow fails again on CI. #262 stays open for the cause and its fix.

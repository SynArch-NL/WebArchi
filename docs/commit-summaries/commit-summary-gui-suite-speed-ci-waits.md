# Commit summary: the GUI suite waits for what parallel writes show (#232)

## Scope

The pull request's CI run on 653c345 ran the parallel suite in CI for the first time with the export's re-import in every project. Two tests failed in the parallel part (195 passed); the part that runs alone passed (34). This commit fixes both. Neither failure was a bug of the app: each test asked too soon.

## The failures

1. **`select-actions.spec.ts`, "selects the objects of the same type, and every object with Ctrl+A".** The test counted the selection handles right after Ctrl+A, without waiting: 18 handles, the same-type selection before it, where at least 333 were expected. Beside three other workers the browser had not yet drawn the new selection.
   **Fixed:** `expect.poll` waits for the count, within the expect limit.
2. **`visual.spec.ts`, "in the dark theme › the editing states".** The test adds a property, names it, and sets its value: three writes in a row. The assertion waited 10 s for "Undo Set Property Value". At that moment the undo button still said "Undo Set Property Name" and the status said "Saving…"; the screenshot taken just after the failure shows the value's undo. Beside the other workers' writes, each one validated by HealthyData over the whole graph, the chain took longer than 10 s.
   **Fixed:** an assertion waits up to 20 s instead of 10 (`expect.timeout` in `tests/gui/playwright.config.ts`). That is the general cause, not this test's: every flow that waits for the result of a chain of writes meets the same queue. A passing assertion returns as soon as it holds, so the longer limit costs time only in a run that fails. The test limit stays 90 s.

Running `visual.spec.ts` alone was considered and dropped: it would have cured one test and left the cause for the others.

## The comparable places

The specs were searched for other counts asserted right after an action without waiting. The two that remain (`import-results.spec.ts`, the problems listed in the error dialog; `diagram-editing.spec.ts`, the clip paths of a drawn view) follow a state that is already visible and rendered in the same update, so they need no wait.

Two waits keep an explicit limit of 10 s, below the new default: the resize after a move in `diagram-editing.spec.ts` and the move in `quick-edits.spec.ts`. Both run with one worker (the first is tagged `@alone`, and `quick-edits` runs alone), so they do not meet the parallel queue.

## Changes

- `tests/gui/specs/select-actions.spec.ts`: the count after Ctrl+A is polled.
- `tests/gui/playwright.config.ts`: `expect.timeout` 20 s, with its reason.
- `docs/testing.md`, "GUI tests": the assertion limit beside the test limit.

## Validation

- `prettier --check`, `eslint`, and `tsc --noEmit` of the GUI tests.
- `pnpm test:gui --trace off select-actions visual editing` on a fresh smoke stack, HealthyData at `origin/main` `f6071c6`: 25 passed with four workers, and 1 in the part that runs alone. A local run does not reproduce the load of CI, so it shows that the waits pass, not that they are long enough there.
- The full suite runs in the pull request's CI.

## The suite's time in CI

The step "Run GUI tests" of the pull request's CI, before and with the parallel suite:

| Run | The step |
| --- | --- |
| Before, one worker (the last runs of #226 and #227) | 29.1 to 29.8 min |
| bf631ad, the first build | 18.2 min |
| 6b1cde3, the re-import in `desktop` and `touch-phone` | 18.3 min |
| 653c345, the re-import in every project | 21.6 min |

The run on 653c345 holds the two failures above, which each waited out their 10 s.

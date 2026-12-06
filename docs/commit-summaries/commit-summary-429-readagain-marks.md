# Commit summary: a read started again stays marked stale when it is cancelled (#429)

Closes #429. Found while fixing #415 (pull request #419).

## Scope

`readAgain` (`apps/web/src/api/queries.ts`) marks the matching queries stale after a write and starts every matching read under way again (cancel, then fetch). It marked only the queries it did not start again. A read started again that is cancelled because its last observer leaves (TanStack Query 5.108 cancels a read whose abort signal was taken with `revert`) gets back the state from before the read began, which was neither marked nor read after the write, so the query stayed fresh: a view or folder opened again within its fresh time showed the state before the write until another read.

## Changes

- `startAgain(query)` in `apps/web/src/api/queries.ts` holds what `readAgain` did to a read under way, and now marks the query stale (`query.invalidate()`) after the cancel and before the new read. TanStack Query takes the state to restore on a cancel as the read starts, so the restored state holds the mark; an answer clears it, as before. Marking after the new read began would not survive a cancel (tried, below). `readAgain` uses `startAgain`; the queries it does not start again are marked as before.
- Comparable places:
  - `EditingContext`'s `restartUnderWay`, which starts a read of the model or the list of models under way again when an answer brings the model's last change, cancelled and fetched in the same way without a mark. After the provider's end, the write's other changes are marked right after it (`flush('mark')`), on the read started again, and a cancel by its last observer leaving (the library's list, say) restored the state from before that mark. It now uses `startAgain` too. Before the end, a read started again there that is cancelled now leaves the model or the list marked, so what shows it next reads it once more.
  - `close` (`invalidate` in `EditingContext.tsx`) cancels the reads under way and then marks them: the mark is set on the restored state, so it stays. No change.
  - The event stream's changes are marked and read through `invalidateReads` and so through `readAgain`; a deleted model through `reread` and `invalidateModel`, also `readAgain`. They are fixed by the change to `readAgain`. So are the other callers of `readAgain` (users, grants, validation, the list of models after an import or a template).

## Tests

- `apps/web/test/queries.test.ts`: a fresh query with an observer, a read of it under way that takes the abort signal, `readAgain` after the write, and then the observer leaving before the read ends: the query is idle, holds the answer from before, is marked stale, and an observer that comes again within the fresh time reads the state after the write. On `main` it fails (`expected false to be true` for `isInvalidated`); with the mark set after the new read began instead of before it, it fails the same way.
- `apps/web/test/editing.test.tsx`: after the provider's end, a rename's answer arrives while an observer outside the workbench reads the model; the answer starts that read again and marks the model, and the observer then leaves before the read ends: the model stays marked. With `restartUnderWay` cancelling and fetching without the mark, as on `main`, it fails; so it does with `startAgain` without its mark.
- The existing tests of a read started again (`queries.test.ts`, "reading again after a write") and of `restartUnderWay` and #415's end (`editing.test.tsx`) pass unchanged.

## Archi

Nothing ported.

## Validation

- `pnpm exec vitest run test/editing.test.tsx test/queries.test.ts` in `apps/web`: 36 passed.
- `pnpm check`: green; the unit suites 360 files, 5266 tests passed and 2 skipped.
- Smoke on a fresh smoke stack with HealthyData `main` at `7befee5`: `pnpm smoke:integration`, 163 of 163 steps passed; the GUI specs that open, edit, and reopen models (`library.spec.ts`, `touch-shell-back.spec.ts`, `editing.spec.ts`), 45 passed. The rest of the GUI suite was not run locally.

## Known limitations and follow-up

- The `mark` way of `invalidate` in `EditingContext.tsx` (what an edit answered after the provider's end changed) marks a read under way without starting it again or cancelling it: TanStack Query clears the mark with that read's answer, which began before the write, and a cancel restores the state from before it without the mark. It does not cancel and restart reads, so it is outside this issue; #423 covers it, also for a read without an observer (a folder read through `client.query`).

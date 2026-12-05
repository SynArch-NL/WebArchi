# Commit summary: the editing provider leaves no timer behind when it unmounts (#415)

Closes #415.

## Scope

The editing provider (`apps/web/src/editing/EditingContext.tsx`) schedules the read that only confirms a gesture after a quiet time (`CONFIRMING_READ_QUIET_MS`) and never cleared that timer when it unmounted. When it fired after the provider was gone, it marked the closed model's reads stale and set the state of an unmounted component; in the unit tests, after the test environment was torn down, that surfaced as an unhandled `ReferenceError: window is not defined`, which failed CI runs of pull requests that changed no web code. This workset gives the provider an end, and checks the other timers of the web.

## Changes

- **The provider ends when it unmounts.** An effect begins it on mount and ends it in its cleanup. At the end, the timer is cleared, and what waits to be read again (a confirming read in its quiet time, or reads held by a gesture or by an edit under way) is marked stale at once, without being read: the model's reads stay in the query cache, so they are read when the model opens again, and nothing is read for a workbench that has closed. After the end, whatever would read again (an edit answered late, a refusal that asks for a re-read, a hold released as its view goes) only marks its reads stale: no timer is set, nothing is read, and no state of the provider is set. A provider that begins again with its state, as Strict Mode and a hidden `Activity` make it, takes up what waits.
- **`invalidateReads` and `invalidateModel`** take how to invalidate: `read` (as before, through `readAgain`) or `mark` (`invalidateQueries` with `refetchType: 'none'`). Their other callers keep the default.
- **Tests** (`apps/web/test/editing.test.tsx`): the provider unmounted within the quiet time of a confirming read marks the view stale at the end, and after the quiet time nothing is marked stale or read; a provider whose effects end and begin again (a hidden and shown `Activity`) still reads after an edit.

### The comparable places

Every `setTimeout`, `setInterval`, and `requestAnimationFrame` in `apps/web/src` was checked. These are cleared when what started them goes, or touch no state of a component: the retry of a view's read (`views/viewEdits.ts`), the debounces of the tree filter, the label preview, the touch search, and the touch undo offer (`TreePanel.tsx`, `model/labelPreview.ts`, `touch/ModelSearch.tsx`, `touch/TouchHistory.tsx`), the long press of the touch browser (`touch/Browse.tsx`, cleared on unmount), `afterFrame` (cancelled by `OutlinePanel.tsx`'s effect), the viewport tick of `touch/TouchView.tsx`, the event stream's retry (`api/modelEvents.ts`, cleared by `stop`), the image load limit (`api/queries.ts`, cleared in `finally`), and the module-level timers that change no component (`download.ts`, `touch/swallowClicks.ts`, and the focus moves of `touch/AddPicker.tsx` and `touch/TouchView.tsx`, which check the focus first). Two zero-delay timers of `workbench/views/ViewEditor.tsx` (the rename after the context menu closes, and the close of the magic connector's menu) are not cleared on unmount; they run in the next task, so they meet an unmounted editor only when it closes in the same task as the menu. That is not this defect and is reported as a finding.

## Validation

- `pnpm exec vitest run test/editing.test.tsx` in `apps/web`: 16 passed, three runs.
- Mutations: without the end in the effect's cleanup, the new test fails (the view is not marked stale at the end); with the provider of `main`, it fails because the timer marks the view stale after the unmount (`expected 1 to be +0`); without the begin, the test of the provider that begins again fails (`expected 2 to be 3`: no read after the edit).
- `pnpm check`: green; the unit suites 357 files, 5198 tests passed and 2 skipped, with no unhandled error.
- Smoke on a fresh smoke stack with HealthyData `main` at `f6071c6`: `pnpm smoke:integration`, 163 of 163 steps passed. No GUI spec was run: no GUI flow changes, as the provider behaves as before while it is mounted.

## Known limitations and follow-up

- At the end, a read under way is only marked stale, not started again (`readAgain` would read now, which a closed workbench does not need). When that read began before the write, its answer clears the mark, so a model opened again within the freshness time (`FRESH_FOR_MS`) can show its state before the write until its next read. That needs a read under way at the moment the workbench closes, within the quiet time after an edit; no issue is opened for it.

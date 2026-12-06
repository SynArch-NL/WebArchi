# Commit summary: the review fixes of the editing provider's end (#415)

Refs #415. The own review of pull request #419 in its full form (reviewers per angle, then a second agent that tried to refute every finding; posted as a comment review on `f0bc9b1`). Of ten candidates two were refuted (one merged into another finding, one unreachable in the product) and eight stand: three P2 and five P3. Six are fixed here; two stay as follow-up issues.

## Fixed

- **The mark of the end survives a read under way** (P2, a regression from `main`): the provider ends in its cleanup before the views' observers leave; the last observer to leave cancels a read under way, and TanStack Query then restores the state from before that read, without the mark, so a model opened again within the freshness time showed its state before the write. At the end itself the reads that wait are now cancelled first (`cancelQueries`) and marked after (`invalidateQueries` with `refetchType: 'none'`), as the third way to invalidate, `close`, beside `read` and `mark`. That also removes the known limitation of the first summary, which is corrected there.
- **No state of the provider is set after the end** (P2): an edit, undo, or redo refused late or with an unknown outcome still showed a notice (`notify`, `setNotices`) on the provider that had ended. `notify` now does nothing after the end; `bump` was already skipped by `flush` and `reread` after the end. The first summary's claim that no state of the provider is set after the end holds now.
- **A test of an edit answered after the end** (P2): it unmounts while the operations route is pending, answers it with success, and checks that the view is marked stale, nothing is read, and no state update is asked of React.
- **A test of a refusal answered after the end**: the same with a 409; the model is marked stale, nothing is read, no notice and no state is set.
- **The #415 test tells a mark from a read** (P3): it counts the reads begun in the query cache (`fetch` actions), which must stay at none, and the state updates after the end.
- **The summary's mutation message** (P3): with `main`'s provider, the #415 test fails at the check right after the unmount (`expected false to be true`), not at the count after the quiet time; corrected in `commit-summary-415-editing-timer.md`.
- **`takeLastChange` after the end** (P3): it keeps starting again a read of the model or the list of models under way, which began before the write and is no longer the closed workbench's (whose observers cancelled their reads as they left) but one of what shows them now, as the library's list. The comments on `ended` and `takeLastChange` now say so instead of "nothing is read".

### How the tests see a state update

React DOM asks `window.event` for the priority of a state update made outside a transition and outside a priority that React set itself (`requestUpdateLane`), as the provider's late updates from the answers of its requests are, also of a component that is gone; that read is where a late update fails once the test environment is torn down (corrected by the second review fixes, `commit-summary-415-review-fixes-2.md`; this first said every state update). The tests replace `window.event` with a getter that counts the reads that come from `requestUpdateLane`, until the test ends. React's other reads of it, as the passive effects of a commit scheduled before, are not counted: under load one of those once fell inside the window of the #415 test.

## Not fixed

- **A late answer's mark on a workbench opened again** (P3): an answer that arrives after the user closed the model and opened it again only marks the reads that the new workbench shows, and its provider does not hear of the change. For an edit answered late, no regression (on `main` such an answer was never flushed), and outside #415's timers: #423. A refusal or an unknown outcome answered late was a regression of this pull request, as `main` read what showed the model then; the second review fixes restore that (`commit-summary-415-review-fixes-2.md`; this item first called the whole path no regression).
- **The two zero-delay timers of `ViewEditor.tsx`** (P3): outside the editing provider; the first summary now names their issue instead of "reported as a finding": #424.

## Refuted

- A provider hidden and shown by `Activity` would lose the stale counts of what changed while it was hidden: unreachable, as `apps/web/src` uses no `Activity`, and Strict Mode's remount ends and begins the provider with nothing waiting.
- The known limitation without an issue: the same defect as the first finding, which removes it.

## Tests and mutations

In `apps/web/test/editing.test.tsx`, 19 tests (three new):

- Without the cancel at the end, the test of a read under way at the close fails (`isInvalidated` false).
- With `bump` after the end in `reread`, or `notify` without the check of the end, the refusal test fails (2 and 1 state updates).
- Without the flush in `markStale` after the end, the test of a late edit fails (the view is not marked); with `bump` after the end in `flush`, it fails on 2 state updates.
- With the end reading (`read`) instead of `close`, the #415 test fails (`fetched: 1`), and so does the test of a read under way.
- With the provider of `main`, all four tests named for #415 fail; with the provider of the first commit, the tests of the read under way and of the refusal fail.

## Archi

Nothing ported.

## Validation

- `pnpm exec vitest run test/editing.test.tsx` in `apps/web`: 19 passed, three runs, and 18 runs six at a time without a failure; with the related suites (`views`, `editingRenders`, `touchTextInput`, `touchMenus`, `documentationPreview`, `requiredAccess`) 111 passed.
- `pnpm check`: green after the last change; the unit suites 357 files, 5201 tests passed and 2 skipped, with no unhandled error.
- Smoke on a fresh smoke stack with HealthyData `main` at `f6071c6`: `pnpm smoke:integration`, 163 of 163 steps passed; the GUI specs `library.spec.ts` and `touch-shell-back.spec.ts`, which open models and close them (an edit in a workbench, then the library), 27 passed.

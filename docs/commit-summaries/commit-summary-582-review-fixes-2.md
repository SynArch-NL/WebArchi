# Commit summary: the second review's fixes of the moved row in the model tree (#582, #511)

Closes #582 and #511. Refs #423.

## Scope

The second review of pull request #583, at `1e1d7a7a`: a review by angle (correctness; tests and documents), after which another reviewer tried to refute each finding. Nine findings held, and no candidate was refuted as a whole. The refuter corrected one claim: starting again only what is being read, once the last edit is answered, leaves a workbench opened again with the state from before the edits.

All nine findings are fixed. [commit-summary-582-cancelled-read.md](commit-summary-582-cancelled-read.md) describes the change itself. Its wrong statements are corrected there, as nothing of the pull request is merged yet.

## Changes of behaviour

- **Edits answered after the workbench closed are read once, after the last of them** (correctness-1, `apps/web/src/editing/EditingContext.tsx`). Each answer marks what its edit changed as stale, at once, as before. Once the edits that were handed over are all answered, what is shown then is read, and a read under way starts again. Nothing else is read. Two exceptions, as the [third review](commit-summary-582-review-fixes-3.md) found: a read under way that ends between two answers brings the state from before the later one's edit until the last is answered, and a read under way of the model's details or of the list of models starts again at every answer, as on `main`. Before this fix every answer started every read under way again.
- **A workbench opened again on the same model therefore shows what those edits stored.** On `main` its reads were only marked, so it kept the state from before them. This is a part of #423. What stays open there is the model tree of such a workbench, which is not told that its folders are stale.
- **A query that is removed or reset while it is read is not read again** (correctness-2, `readQuery` in `apps/web/src/api/queries.ts`). That happens at the end of the session, of the access to the model, or of the model itself. The caller gets the `CancelledError` of that end. Before this fix each reader read again, up to ten times, and `uncancelled` on `main` up to three times.

## Comments

- `readQuery` and `READS_AT_MOST` say what the limit counts and what it does not (correctness-3). A read that a write replaces while it is under way is not counted, and the caller waits for the read that replaced it, as on `main`.
- The comments of the closed workbench no longer say that no read is left behind (tests-docs-4). What its components showed is cancelled. A folder that its model tree waits for is read once more, and again after the last late answer.

## Tests

- **`apps/web/test/views.test.tsx`: four new tests, which #511 asks for, one per read** (tests-docs-1). Each drags another figure during the read, which takes the Properties panel from the query and so cancels the read:
  - the relationships of an element dropped from the model tree;
  - a relationship dropped from the model tree;
  - the element that is dropped into another one, for ARM;
  - the relationships of an element that is moved into another one, for ARM.

  With the plain read of `main` put back at one of the four places, its own test fails, and the other three pass. `viewEdits.ts` serves both shells, so there is one test per read.
- **`apps/web/test/editing.test.tsx`: two new tests** with three moves that wait as the workbench closes and opens again. The view that it shows is read once, after the last answer, and is marked stale from the first answer on. A read of the view that is under way starts again once.
- **The test of the closed workbench holds its reads with a gate** instead of 100 ms (tests-docs-3), and counts them.
- **`apps/web/test/queries.test.ts`:** the test of the limit cancels five times, so that three reads would fail it (tests-docs-6). The two tests of a query that is removed or reset say the opposite of before: it is not read again.
- **The test that the closing workbench cancels its reads (#415) holds the cancel again** (tests-docs-2). It passed without the cancel at `1e1d7a7a`, and fails without it now, as on `main`.

Mutations:

| Change to the code | Tests that fail |
| --- | --- |
| Three reads instead of ten | the limit |
| A removed or reset query is read again | the two of `queries.test.ts` |
| No cancel as the workbench closes | the one of #415 |
| Every late answer reads again | the two new ones of `editing.test.tsx` |
| Late answers only mark | those two, and the one of the closed workbench |
| Late answers mark only at the end | the one that reads the view once |

## Documents

- **`commit-summary-582-cancelled-read.md`** (tests-docs-5): seven reads used no helper, not six; three kinds of edits took the old version, not the rename alone; the cases with more and with fewer requests are listed; and the mutations name every test that fails.

## Validation

- `pnpm check` passes: 6,256 unit and component tests (2 skipped) and the 32 of the performance suite.
- The smoke suite on a fresh smoke stack with Trilibre `0c7ab0c` (`origin/main`): 170 of 170 steps.
- The GUI specs `acceptance`, `editing`, `quick-edits`, `live-updates`, and `touch-shell-model`: 39 flows pass; one is skipped.
- The mutations above, each run over the test files of the change.
- Not run: the other GUI specs, which run in the pull request's CI, and the proof in the browser of the first summary, as the read of the model tree did not change.

## Known limitations and follow-up

- #423 stays open for the model tree of a workbench opened again.
- Pull request #559 changes `apps/web/src/views/viewEdits.ts` at the same places and is not in `main` yet. Whichever of the two is merged last resolves the conflict, so that every read outside a component goes through `readQuery`.

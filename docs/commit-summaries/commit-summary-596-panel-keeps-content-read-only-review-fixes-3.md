# Commit summary: the third review fixes of a panel in which nothing can be changed (#596)

The own review of [the second review fixes](commit-summary-596-panel-keeps-content-read-only-review-fixes-2.md) had three findings after the check of each (2 P2, 1 P3), none refuted. The two P2 are of the rename in the model tree in normal use, and are fixed. The P3 stays.

## Findings

1. **The row of a new object that came in while a name was typed in another row stored the half-typed name** (P2). Fixed: only the user's own rename of another row applies the name before. When the app starts the rename, as of a new object, the name is dropped with the notice, by the owner's decision on #571.
2. **F2 on another row applied the name before without asking whether it still stood,** so it replaced a newer name that the user gave the same object (P2). Fixed: it applies when the object still has the name that it was typed over, and is dropped with the notice otherwise. So too when its row is not there any more.
3. **What was left replaces a newer own edit of the same value that is still under way,** when its field goes in that moment (P3). Stays: it takes a value that was left while the panel waited, an edit of the same value elsewhere, and a move to another object, all within the time of one answer after an outage. Waiting for the edit there made cells and names go astray before (finding 2 of the second review fixes).

## Main changes

- `apps/web/src/model/treeRename.ts`: `goOn` applies the name before, for the user's own rename; `start` drops what is left of it. `apps/web/src/workbench/tree/TreeRows.tsx` calls the first for F2 and Rename....
- `apps/web/test/leaving.test.tsx`: a text of the test has every line break replaced, and not the first alone (the code scan).

The touch shell renames in the details of an object, whose field follows the shared rule already.

## Tests

- `create.test.tsx`: a name that is typed in another row as the new one comes.
- `keptWaits.test.tsx`: a name whose row was scrolled out of sight, with its object's name as it was and with a newer one; and one whose row is not in the answer, which is dropped now.
- Three one-line changes, which take out the question whether the name stands, the notice, and the difference between the two starts, each fail a test.

## Validation

- `pnpm check` passes: 8,129 unit and component tests (2 skipped) and the 32 of the performance suite.
- The smoke suite and the GUI suite were not run again for this change of the classic tree; the pull request's CI runs them. The last run is in the second review fixes, with Trilibre `main` at `337f3a1`.

## Archi

Nothing ported.

## Known limitations and follow-up

- Finding 3.
- The other limitations are those of the summaries before.

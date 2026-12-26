# Commit summary: the second review's fixes of the objects that come by another way (#506)

Refs #506. The second review of pull request #584, of the fixes of the first (`3a16d7cd`): five findings, all P3 and all fixed. One is a missing test; four are about texts. No behaviour changes.

## Findings

- **The gap of a view that was closed and opened again is wider than the texts said.** Its own nesting does not count until the view has read itself after the answer, as it opens from what was read before. ADR-0014, the header of `apps/web/src/editing/addedObjects.ts`, the first round's summary, and #587 say so.
- **A gesture that has nothing left to do ends without a notice.** When another tab took the last child out of a container, Delete from View (keep children) sends nothing and the container shows again; a Bring to Front of an object that is the last where the other tab nested it sends nothing either. ADR-0014 names both. Not chosen: a notice, for a case in which the screen shows the reason, the empty container, with the same read.
- **No test held that a container that another tab nested elsewhere is deleted there**, with its children going to the container that holds it. `apps/web/test/addedObjects.test.tsx` has one.
- **The Redo of a CSV import counts, as its Undo does.** ADR-0014 and the first summary name both.
- **The first round's summary counted its own findings wrong,** and is corrected.

## Validation

- `pnpm check` passes: 6,522 tests, 2 skipped, and the 32 performance tests.
- The new test fails when `runOnChildren` makes nothing for a container that has moved.
- Not run: the smoke suite again, which runs in the pull request's CI. The run on a fresh smoke stack with Trilibre `0c7ab0c` is in `commit-summary-506-review-fixes.md`; since then only a test, a comment, and documents have changed.

## Follow-up

- #587, whose text names the wider gap now.

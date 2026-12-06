# Commit summary: the review fixes of the reader's drag test (#428)

## Scope

The fixes of the Claude review of pull request #432 at `5be67c5`, in its full form: reviewer agents per angle, then an agent that tried to refute every finding. Of three candidates none was refuted, so three findings stand: one P2 and two P3. All three are handled here.

## Findings

- **docs-rules-1 (P2), the pull request does more than its issue:** the fix of the tree's drag in `apps/web/src/workbench/tree/move.tsx` was not in the scope of #428. The issue's scope is now amended to include it, as the cause that the work found. The scope of `commit-summary-428-reader-drag-test.md` and the pull request's description say so.
- **docs-rules-2 (P3), the known limitation:** the summary did not record the decision to leave the stale answer after a role change, and its "as the test shows" was wrong. The test went over the folder afresh after the role change, so no test dropped with the held answer. Changes:
  - The known limitation in `commit-summary-428-reader-drag-test.md` now records the decision and its reason, with no issue. The case is rare and harmless: the drop moves nothing, as headless-tree asks `canDrop` again at the drop. The wrong clause is gone.
  - A new test in `apps/web/test/readOnly.test.tsx`, "refuses the drop of a drag that the tree took before the role changed, with no drag over it since (#428)". An editor's drag goes over the business layer's folder, and the tree takes it. That folder is open, so no timer opens anything while the drag rests on it. The editor is made a reader, and the drag is dropped there with no drag over it since. The drop is not cancelled, and nothing is sent or read.
- **security-tests-1 (P3), the reads that the test records:** `recordReads` recorded only reads of concepts, so the checks that a drop reads nothing could not see the versions that a move reads first. It now also records reads that end in `/versions`, and its comment says which reads it records.

## Not fixed

None.

## Validation

- `pnpm exec vitest run test/readOnly.test.tsx` in `apps/web`: 11 of 11. Six runs at once: 11 of 11 each.
- Mutations, each failing the file:
  - `canDrop` ignores the role: both tree tests fail, at the drop's check that it is not cancelled. That includes the new test's drop with the held answer.
  - The review's mutation: `canDrop` ignores the role, the drop does not open the folder, and the tests' checks that the drop is not cancelled are removed. Both tests now fail at the check that nothing is read, as the move read the versions. With `recordReads` as before, they passed that check and failed only later, at the read-only notice.
  - Without `canDragForeignDragObjectOver`, the reader's folder shows a drop target.
- `pnpm check`: passed (360 test files, 5265 tests passed and 2 skipped; the performance tests 24 of 24). A first run on a loaded machine timed out in two app-api tests that this commit does not touch, `read-bounds.test.ts` and `reader.test.ts`; both passed alone (60 of 60) and in the second full run.
- No smoke run: only a unit test and documents change. The smoke run of `5be67c5` (HealthyData `7befee5`) stands for the tree's code, which this commit does not change.

## Known limitations and follow-up

None beyond those of `commit-summary-428-reader-drag-test.md`.

# Commit summary: the test of a reader's drag in the tree waits for what it asserts (#428)

## Scope

Issue #428. Its scope was amended to include the fix of the tree's drag below, a defect that the work found as the cause. The test "moves nothing in the tree by a reader's drag, also when the role changes during the drag (#357)" in `apps/web/test/readOnly.test.tsx` failed now and then under load, with `expected 'true' to be 'false'` at its last assertion that the folder Processes is closed after the drop.

### The cause

headless-tree opens a closed folder when a drag rests on it for 800 ms (`openOnDropDelay`), provided the tree took the drag over that folder. The test left a drag on Processes while it waited, twice:

1. **The reader's drag.** The reader's drag start is cancelled, so the tree has no dragged items, and headless-tree treats the drag over the folder as a drag from elsewhere. Its default for such a drag over a row takes any drag whose `effectAllowed` is not `none`. It does so even though its default for the drop of such a drag refuses it. So the reader's tree took the drag over Processes, showed it as the drop target, and armed the timer that opens it.
2. **The editor's drag.** The editor's drag over Processes armed the timer as well. The test then waited for the role change to reach the workbench with the drag still on the folder. headless-tree keeps its answer for the same row and position until the drag moves elsewhere, so the role change did not undo it.

Whenever the time from such a drag over to the last assertion passed 800 ms, the folder opened. That happened on a loaded machine. A forced wait of one second at either place makes the test fail the same way every time.

The first is a defect of the tree's drag, not only of the test. The tree drops no drag that did not start in it, yet it showed the folder as the drop target and opened it under such a drag: a file or text from elsewhere, or a drag of the tree in another window. That also happened in a reader's tree, which drops nothing (#357). The second is how a held drag behaves, as Archi's tree opens a folder under a drag. Only the test was wrong there.

The test's check that the tree takes the editor's drag over the folder asserted that the browser's event was cancelled. That never said anything about the tree: the panel around the tree (dockview) cancels every drag over it for its own docking. So that check passed by the panel. The first half's drag over was also accepted by the tree itself, and from that cached state the editor's drag over the same row was cancelled too.

## Changes

- **`apps/web/src/workbench/tree/move.tsx`:** `useTreeDrag` sets `canDragForeignDragObjectOver: () => false`. The tree takes no drag over its rows that did not start in it, so it shows no drop target and opens no folder for a drop it never takes. The tree's own drag, in the tree and to a view, is unchanged. The comment of `useTreeDrag` says why.
- **`apps/web/test/readOnly.test.tsx`, the test of #357:**
  - The reader's drag over Processes is followed by a render, and the folder shows no drop target (`data-drop-target`). Before the fix it did.
  - The editor's drag goes over its own row first, as a browser's does, and then over Processes, in one synchronous `act`. The tree takes it there (`data-drop-target` is `true`). The drag then goes back over its own row in the same task, so no timer can open the folder while the test waits for the role change. After the role change, the drag goes over Processes again and is dropped. The drop is not cancelled, nothing is sent or read, the folder stays closed, and no read-only notice shows.
  - The test answers the versions that a move reads first (`recorded.versions`). Without that answer, a drop that moved failed on the unanswered read before anything was sent, so the check that nothing is sent could not see a move.

## Comparable places

- The other tests in `apps/web/test` that drop and then check whether a folder is open: none use the tree's drag. `move.test.tsx` checks that the folder Functions is open after Cut and Paste, which arms no drag timer. `views.test.tsx` drops on a view, which has no folders.
- The GUI specs: in `read-only.spec.ts`, a reader drags Asset Management onto Processes and expects the folder closed. The browser cancels that drag at its start, so no drag rests on the folder. In `editing.spec.ts`, an editor's drop is expected to open the folder, and both the drop and the timer open it. Neither depends on the time between steps.
- The filtered tree uses the same `useTreeDrag`, so the fix covers it too.

## Validation

- Reproduced on the unchanged code: twelve runs of `readOnly.test.tsx` at once, twice. Three of the twelve in the second round failed at the same line as in the issue.
- With the change, the same load passes 24 of 24.
- `pnpm exec vitest run` in `apps/web`, four runs at once on a machine that was loaded besides: `readOnly.test.tsx` passed in all four. In other files, 9 to 11 tests per run failed, all touch-shell and Markdown tests. Their errors were time-outs: 39 test time-outs, and twice an element not found in time. Those are load, not this change; the same files pass in the full check below.
- Mutations, each failing the test:
  - Without `canDragForeignDragObjectOver`, the reader's folder shows a drop target.
  - A tree drop that ignores the role is cancelled, and the folder opens. That is the case where the editing layer still refuses the move.
  - A tree drop that ignores the role and moves without opening the folder is cancelled. With the drop's check taken out of the test, the move is sent when the editing layer lets it through, and a read-only notice shows when it does not.
- `pnpm check`: passed (360 test files, 5264 tests passed and 2 skipped; the performance tests 24 of 24).
- Smoke run on a fresh smoke stack with HealthyData at `7befee5` (`origin/main`): 163 of 163 smoke steps passed. The GUI specs `read-only.spec.ts` and `editing.spec.ts` passed, 18 and 1 tests.

## Known limitations and follow-up

- After a role change, headless-tree keeps its answer for the row and position that the drag is over, until the drag moves to another row. An editor who is made a reader while holding a drag on a closed folder still sees it as the drop target, and the folder still opens. The drop itself is refused: headless-tree asks `canDrop` again at the drop, with the current role. The review fixes add a test of that drop (`commit-summary-428-review-fixes.md`). The answer is kept by decision, with no issue: the case is rare and harmless, as the drop moves nothing, and clearing the answer would mean resetting the library's internal drag state on a role change.

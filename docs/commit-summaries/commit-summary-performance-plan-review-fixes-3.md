# Commit summary: the fixes of the second review's second round on the performance plan

## Scope

The six findings of the second, independent review of pull request #56 on its head `be81afa`. Documentation only: the plan's design of phases B and C and three worksets of phases D and E are made precise, and one question for the user is added. Nothing is built.

## The review and its outcome

Each finding was first tested against the code and the measurements, to refute it. None was refuted; all six are fixed in `docs/performance-plan.md`.

1. **Edits built on a failed edit must not be stored** (B1). The plan kept the engine's scene when a later gesture was built on a failed one, and the command stack would then send the later edit. Checked in the code: an edit carries its place in the coordinates of the container that the screen shows (`apps/web/src/workbench/views/ViewEditor.tsx:937-970`), so after a failed move into another container a later `setBounds` would be stored in the old container at the wrong place. B1 now says that a failed or refused edit takes along what was built on it: the edits of the view that wait behind it are not sent, a gesture under way ends, one message says so, the engine goes back to the scene that the failed gesture started from, and the view is read again. This is a choice of behaviour that the user has not made yet: it is decision 10 of the plan, open and proposed, and under "Waiting for the user" in `docs/todo.md`. The guard of A2, the state machine's tests, principle 1, and a risk follow.
2. **The number of reads must not follow the speed of a write** (C2). With a write answered before the next press, as after G1, the stack and the gesture are both idle and a read would start after every drag. C2 now gives a read that only confirms what a gesture put on the screen a quiet time (proposed: 300 ms), and lets a read that brings what the screen lacks start at once. The numbers and the acceptance of phase C name S2 at 80 and 250 ms, also with a write faster than the gap between two drags.
3. **The guard covers a bendpoint drag** (A2), which has its own state and end in the engine.
4. **A kept scene object follows what is drawn, the line jumps included** (D1): a moved route can begin or stop crossing a connection that is not its own, whose line then changes. D1 names those connections and a test of that crossing.
5. **The container under the pointer is worked out for every move** (E2): it follows the pointer and not the snapped place (`packages/diagram/src/dom.ts:1165-1171`), so a move within one step of the grid can cross a container's edge. E2 skips only the building of the scene, with a test of that crossing.
6. **The acceptance of phase E measures the frame's work, not the handler** (E1): after one update per frame the handler only queues. E1 now brings the timing of the frame's work, and the acceptance and decision 3 speak of the work that a pointer move causes, wherever it runs.

`docs/todo.md` names this summary with the workset.

## Archi sources

None.

## Validation

- The two code references above were read at `be81afa`.
- `pnpm format:check` passes.
- No stack run: no code, configuration, test, or fixture changed. The measurements are those of `commit-summary-performance-plan.md` (HealthyData `67ffd6f`).

## Limitations and follow-up

- Decision 10 waits for the user; phase B is not built before it.
- The quiet time of C2 stays within the user's decision 2 (read again when the edits are done); its value is set with the measurements of workset A1.

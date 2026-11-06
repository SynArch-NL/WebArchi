# Commit summary: the fixes of the second review's third round on the performance plan

## Scope

The three findings of the second, independent review of pull request #56 on its head `f20e232`. Documentation only: the design of phases B and C is made precise, and one more question for the user is added. Nothing is built.

## The review and its outcome

Each finding was first tested against the code, to refute it. None was refuted; all three are fixed in `docs/performance-plan.md`.

1. **An edit without an answer is not a refused edit** (B1). A connection lost after the app-api stored an edit leaves the client without the answer, and the plan treated that as a failure: the scene back, the waiting edits dropped, though the edit is stored. Checked in the code: the web knows a refusal by the status of the app-api's answer (`packages/editing/src/operations.ts`), and the last change of a model names the type of its operation, not the request (`apps/app-api/src/models/read-contract.ts:137-144`), so nothing tells whether such an edit was stored. B1 now separates the two: a refusal goes back at once, as it did; without an answer the editor does not go back first, sends none of the waiting edits, reads the view again, shows it, and says that the outcome was not known. That a stored edit then misses its place in the undo history, as today, is said, with a way to mend it as the optional workset B5 (an operation key that the app-api remembers) and decision 11, open, to be weighed after phase B.
2. **The guard starts when a gesture ends with a change, not when its edit reaches the command stack** (B1). After a move into an element's object the editor reads relationships and may ask ARM's question first (`apps/web/src/workbench/views/ViewEditor.tsx:1029-1039`); a read that arrives meanwhile would have taken the move off the screen. The guard now lasts from the end of the gesture through the preparation, the queue, and the write; the guard of A2 and the state machine's tests name it.
3. **The kind of a read follows from the operation that was sent** (C2). A move that nests an element's object can carry what ARM added, relationships and their connections (`packages/editing/src/arm.ts`), which the engine's scene does not show; its read brings what the screen lacks and must not wait for the quiet time. Only an operation of nothing but the gesture's own `setBounds`, `reparentComponents`, and `setBendpoints` has a confirming read.

`docs/todo.md` names this summary with the workset and decision 11 under "Waiting for the user".

## Archi sources

None.

## Validation

- The code references above were read at `f20e232`.
- `pnpm format:check` passes.
- No stack run: no code, configuration, test, or fixture changed. The measurements are those of `commit-summary-performance-plan.md` (HealthyData `67ffd6f`).

## Limitations and follow-up

- Decisions 10 and 11 wait for the user; decision 10 before phase B is built, decision 11 after it.

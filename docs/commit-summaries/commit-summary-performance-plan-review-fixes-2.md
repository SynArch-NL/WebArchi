# Commit summary: the fixes of the second review of the performance plan

## Scope

The four findings of the second, independent review of pull request #56 on its head `eb1d861`. Documentation only: the plan's design of phases B and C and two of its later worksets are made precise. Nothing is built.

## The review and its outcome

Each finding was first tested against the code and the measurements, to refute it. None was refuted; all four are fixed in `docs/performance-plan.md`.

1. **A refused edit must not bring back a read older than the edits stored before it** (B1). The plan said that a refused or failed edit shows the last read at once, as the editor does now (`apps/web/src/workbench/views/ViewEditor.tsx:1039-1047`). When a drag is refused right after one that was stored, and the read after the stored one has not arrived, that last read is older than the stored drag: the screen would take it back until the new read arrives, the very jump that phase B removes. B1 now says: the refusal reads the view again; until that read is shown, the last read is shown only when it began after the answer of every earlier edit, and otherwise the engine goes back to the scene that the refused gesture started from, or keeps its scene when a later gesture built on it. Principle 1, the state machine's events and tests, and the guard of A2 follow.
2. **The command stack alone does not give one read for quick drags** (C2). With the measured times a write is answered 120 ms after the release and the next drag is handed over at about 195 ms, so the stack has nothing under way in between and a read would start after every answer. C2 now also waits for a gesture that changes a scene, says that a pause without a gesture gets its read, and names the numbers for S2 at 80 ms (28 reads now, one then); the acceptance of phase C names that scenario.
3. **A narrower validation lock must keep the graph valid** (G4). The request is reworded: less waiting only in a form that leaves the stored graph valid after every commit, as if the writes had run one after another; a lock per model is not that form, as shapes may reach across any boundary and HealthyData knows no models. It is marked as the least certain request, with its gain unknown.
4. **The token of a conditional read must follow the user's level** (F9). An answer's `access` follows from the role and from the user's level (`apps/app-api/src/access/authorization.ts:73-76`), so a token of the model's triples and the role alone would keep an `access` that a changed level no longer gives. The token is now made of the model's own triples and of the `access` as answered.

`docs/todo.md` names this summary with the workset.

## Archi sources

None.

## Validation

- The two code references above were read at `eb1d861`.
- `pnpm format:check` passes.
- No stack run: no code, configuration, test, or fixture changed. The measurements are those of `commit-summary-performance-plan.md` (HealthyData `67ffd6f`).

## Limitations and follow-up

- The refinement of C2 stays within the user's decision 2 (read again when the edits are done): a gesture under way counts as an edit that is not done yet.
- Otherwise none beyond those of `commit-summary-performance-plan.md`.

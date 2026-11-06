# Commit summary: the fixes of the second review's seventh round on the performance plan

## Scope

The three findings of the second, independent review of pull request #56 on its head `de46435`. Documentation only: three passages of the plan's phases B, C, and F are made precise. Nothing is built.

## The review and its outcome

Each finding was first tested against the code, to refute it. None was refuted; all three are fixed in `docs/performance-plan.md`.

1. **After an outcome that is not known, the view takes no changing gesture until a fresh read is shown** (B1). The plan ended the gesture under way and dropped the waiting edits, but a new drag could start on the scene that may hold an edit that was never stored, while the read after it is slow or fails. B1 now keeps the view as a reader's until a read that began after that moment is shown, and asks for a failed read again. The guard of A2 and the state machine's tests name a gesture tried meanwhile.
2. **The images that a view has loaded are among the reads** (C1). They are left out of the present invalidation, as the bytes at a path do not change by an ordinary edit. Checked in the code: the inverse of an import into a model gives back an image that the import gave other bytes (`apps/app-api/src/models/model-import.ts:222-237`), so those operations can change them. C1 names them with those operations, and its acceptance an import with its undo that change an image's bytes under the same path. The gap exists today and is not made by this plan.
3. **A clearing of the kept role sets aside the lookups under way** (F1), so that a lookup that began before a grant was withdrawn does not bring the old role back for another lifetime; a test withdraws a grant while a lookup is under way.

`docs/todo.md` names this summary with the workset.

## Archi sources

None.

## Validation

- The code reference above was read at `de46435`.
- `pnpm format:check` passes.
- CI was green on `de46435` (the checks and the smoke suite against HealthyData `main`); this commit changes documentation only.
- No stack run of the agent: no code, configuration, test, or fixture changed.

## Limitations and follow-up

None beyond those of the earlier summaries of this workset.

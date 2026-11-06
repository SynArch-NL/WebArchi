# Commit summary: the fixes of the second review's sixth round on the performance plan

## Scope

The five findings of the second, independent review of pull request #56 on its head `6ff79a1`, one of them from its security review. Documentation only: passages of the plan's phases B, C, and F are made precise. Nothing is built.

## The review and its outcome

Each finding was first tested against the code, to refute it. Four are fixed in `docs/performance-plan.md`; one stays as the user decided it, with its condition written down.

1. **A refusal is known by its code, not by its status** (B1). The round before made every answer outside the 400s an outcome that is not known. Checked in the code: the operations route answers 500, 503, and 507 for refusals that store nothing, such as `DatasetFull`, `StorageRejected`, `StoredModelInvalid`, `MetamodelUnavailable`, `ValidationTimeout`, and `WritesDisabled` (`apps/app-api/src/routes/operations.ts:46-82`). B1 now calls a refusal an answer whose code says that the edit was not made, and keeps the unknown outcome for a lost connection, a timeout, an answer without a code of the contract, and `StorageUnavailable`. The guard of A2 and the state machine's tests follow.
2. **The list of models is a read that an edit can change** (C1): a model's name shows there, and the present invalidation reads it again. C1 names it.
3. **No read starts while an edit is being prepared** (C2). The moment of reading now also waits for the guard of B1, which covers an edit through ARM's reads and its dialog; the acceptance of phase C names a write answered while that dialog is open.
4. **The token of a conditional read holds the app-api's revision** (F9), so that an answer in a new form is never taken for an unchanged one after a release.
5. **A kept role and more than one instance of the app-api** (F1, the security review): a grant withdrawn through another instance would hold for the role's lifetime on every route of the model. Not changed in its substance: the user chose on 2026-11-06 to keep the role for 5 to 10 s, knowing that a withdrawn grant holds until it ends, and one instance runs today, whose own grant writes clear the role at once. The condition is now written with F1 and in the risks: before a second instance runs, the kept role gets a clearing that the instances share, or F1 falls back to the shared lookup alone.

`docs/todo.md` names this summary with the workset.

## Archi sources

None.

## Validation

- The code reference above was read at `6ff79a1`.
- `pnpm format:check` passes.
- No stack run: no code, configuration, test, or fixture changed. The measurements are those of `commit-summary-performance-plan.md` (HealthyData `67ffd6f`).

## Limitations and follow-up

- The kept role of F1 is safe for one instance of the app-api; the condition for more is with F1.

# Commit summary: the fixes of the second review's fourth round on the performance plan

## Scope

The two findings of the second, independent review of pull request #56 on its head `d98fe53`. Documentation only: two passages of the plan's phases B and C are made precise. Nothing is built.

## The review and its outcome

Each finding was first tested against the code, to refute it. Neither was refuted; both are fixed in `docs/performance-plan.md`.

1. **An answer of the app-api is not always a refusal** (B1). The plan took every answer of the app-api as proof that an edit was not stored. Checked in the code: a failure of HealthyData that is not its own answer, such as a commit whose answer was lost or late, becomes `503 StorageUnavailable` (`apps/app-api/src/models/model-store.ts:148-160`), while the commit may be stored; the backlog of `docs/todo.md` records an import that HealthyData stored after the app-api's write timeout. B1 now calls a refusal an answer that says the edit was not made (a status of the 400s), and counts everything else, the app-api's own `503` included, as an outcome that is not known. The guard of A2, the state machine's tests, and decision 10 follow.
2. **The table of reads covers every read of the model** (C1). The list in the plan left out the search of the filtered tree, whose key is its own (`apps/web/src/api/queries.ts`), so an edit that changes the matches would have left the filtered tree as it was. C1 now names every read of the model that the web makes, the Validator's included, adds a test that fails for a read that the table does not know, and its acceptance names edits made while a filter of the tree is on.

`docs/todo.md` names this summary with the workset and words decision 10 as the plan does.

## Archi sources

None.

## Validation

- The code references above were read at `d98fe53`.
- `pnpm format:check` passes.
- No stack run: no code, configuration, test, or fixture changed. The measurements are those of `commit-summary-performance-plan.md` (HealthyData `67ffd6f`).

## Limitations and follow-up

None beyond those of the earlier summaries of this workset.

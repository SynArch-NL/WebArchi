# Commit summary: the fixes of the second review's eighth round on the performance plan

## Scope

The two findings of the second, independent review of pull request #56 on its head `142da65`. Documentation only: two passages of the plan's phases B and C are made precise. Nothing is built.

## The review and its outcome

Each finding was first tested against the code and the development plan, to refute it. Neither was refuted; both are fixed in `docs/performance-plan.md`.

1. **What the app-api answers before it carries an operation out is a refusal** (B1). The round before left an answer without a code of the operations contract as an outcome that is not known, which took in the answers of the access hook: no session (401) and no access to the model (403) come before the route runs (`apps/app-api/src/access/authorization.ts`), so nothing is stored. B1 now counts them, a request that fails its schema, and a body that is too large as refusals, and says that the refusals are a list that the editing package holds: what is not on it counts as not known, so that a new answer is never taken for a refusal by mistake.
2. **The Validator's result is not read again after an edit** (C1). The round before last put it among the reads of the table. The development plan's iteration 16 says "One read, on demand", and the panel keeps its result until the user validates again. C1 now says that it is not among the reads.

`docs/todo.md` names this summary with the workset.

## Archi sources

None.

## Validation

- The code and the passage of `docs/development-plan.md` named above were read at `142da65`.
- `pnpm format:check` passes.
- No stack run of the agent: no code, configuration, test, or fixture changed.

## Limitations and follow-up

None beyond those of the earlier summaries of this workset.

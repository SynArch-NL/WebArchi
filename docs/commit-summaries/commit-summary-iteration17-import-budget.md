# Commit summary: iteration 17, the import into a model over the import budget

## Scope

The user's decision on the duration of the import of a model into a model, which waited since workset 6 of iteration 17. Documentation only.

## Decision

The import of Archisurance into an empty model takes 6.0 to 7.5 s, above the import budget of 5 s ([measurements/iteration17-exchange.md](../measurements/iteration17-exchange.md), workset 6 and the acceptance). Nearly all of it is HealthyData's transaction of about 7,000 new triples, whose change is validated in the dry run and again in the commit; the reading, the merge in memory, and the model checker take about 0.2 s. The user accepted it, as the other large writes of a transaction were accepted over the mutation budget (iteration 9 on 2026-10-12, a paste on 2026-10-16), on 2026-10-18. Making it faster would need a change in HealthyData, which stays in the backlog.

## Main changes

- **`docs/todo.md`:** the item leaves "Waiting for the user" and becomes a row of "Decisions taken"; the backlog item on the budget of large writes names the import into a model.
- **`docs/development-plan.md`:** the result of iteration 17 records the decision.
- **`docs/measurements/iteration17-exchange.md`:** the acceptance's note on the budget names the decision.

## Validation

- `pnpm format:check` and `git diff --check`. No code changes, so no tests, smoke, or preview rollout were needed.

## Known limitations and follow-up

- A commit that validates once, or faster incremental validation of large inserts, would bring this and the other large writes within their budgets; it needs a change in HealthyData and the user's approval (backlog).

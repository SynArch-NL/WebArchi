# Commit summary: follow-up of iteration 4, a capacity budget of 200,000 triples

## Scope

Workset F6 of the follow-up of iteration 4. On 2026-10-09 the user raised the capacity budget of ADR-0010 from 120,000 to 200,000 triples. The occasion was the measurements of F4: with incremental validation and a worker heap of 2048 MB, full validations fit up to HealthyData's limit of 250,000 triples.

## Main changes

- **App-api:**
  - `apps/app-api/src/config.ts`: the default of `WEBARCHI_DATASET_TRIPLE_BUDGET` is 200,000, with a comment that names the user's decision.
  - `apps/app-api/test/config.test.ts`: the default, and an explicit value other than the default (150,000).
- **ADR-0010:**
  - an update with the new budget and its measurement;
  - the consequence now says that the check covers a model on its own, while the dataset as a whole is bounded by HealthyData's limit.
- **Development agreements:**
  - §9: the capacity budget is 200,000, with its history and its measurement;
  - §12-E: the outcome names the new budget, and records that the revisit before the editing iterations is done.
- **ADR-0007:** the default of the budget in the description of the capacity check.
- **Measurements:** a third addendum in `docs/measurements/iteration04-storage.md` with the large scenario at the new budget.
- **`docs/todo.md`:** F5 is merged; F6 and decision E are updated.

The check itself is unchanged: a model on its own must fit within the budget. The commit summary of the review fixes of pull request #6 (`commit-summary-iteration04-followup-review-fixes.md`, finding 2) explains why it cannot see the dataset as a whole.

## Validation

All stack tests use HealthyData `main` `a896b3c` (`pnpm healthydata:check`: OK).

- `pnpm check`: exit 0 (610 unit and contract tests, plus the performance budgets).
- **Smoke suite** on a clean smoke stack with the new app-api: `pnpm smoke:integration` passes all 22 steps.
- **`pnpm measure:storage large`** on a clean smoke stack:
  - the model of 197,051 triples, which was refused before, now passes the budget check and imports in 47.2 s, which gives a dataset of 221,218 triples;
  - it exports in 4.4 s;
  - a rename takes 126 ms (dry run) plus 133 ms (commit);
  - the audit takes 10.0 s, valid;
  - the large model of iteration 3 (593,472 triples) is still refused with 413 `ModelAboveCapacity`;
  - the HealthyData container used 2.7 GiB.
- **Not run:** `pnpm measure:storage fill`. Its fill models are each far below both budgets, so its course does not depend on the budget.
- The smoke stack was rebuilt clean afterwards.
- **Preview:** `pnpm stack:preview:update` after the commit, so that the app-api runs with the new default. The data and the install variant are kept.

## Limitations and follow-up

- **Import near the budget:** a model of about 200,000 triples takes almost 50 s to import, within the app-api's write timeout of 120 s. HealthyData could build the subgraph of incremental validation in fewer queries, which would speed this up.
- **Dataset as a whole:** the budget still applies to a model on its own. The whole dataset is bounded by HealthyData's limit of 250,000 triples.

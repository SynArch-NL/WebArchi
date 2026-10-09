# Commit summary: follow-up of iteration 4, capacity budget and HealthyData `e2fc7be`

## Scope

Workset F3 of the follow-up of iteration 4, together with the result of F2 in HealthyData:

- **HealthyData:** pull request #22 (`e2fc7be`) speeds up the writes that WebArchi makes. The work was done with the user's approval and merged through GitHub.
- **App-api:** the capacity budget of ADR-0010 is enforced.
- **Measurements:** the storage measurements ran again on the new HealthyData `main`.

## HealthyData pull request #22 (workset F2)

Commit `a2249c4` "perf: validate a commit once and drop per-subject work of the batch", with the Dutch commit note `docs/commits/2026-10-09-validation-performance.md`, merged as `e2fc7be`:

- A commit of `POST /triples/transaction` validates the dataset once, as written inside the transaction, instead of twice; a violation still rolls it back.
- Deleted IDs and touched subjects are looked up in sets. Deleting 7,082 triples from 147,000 took 15.6 s for the dry run alone, and now takes 7.9 s.
- With the core validator, an all-or-nothing batch no longer queries every new subject (`hasBySubject`) or builds subject graphs that only the legacy validator uses.
- `SHACL_WORKER_MAX_OLD_GENERATION_MB` makes the heap of the validation worker configurable (default 512 MB, as before), and `GET /validation/capabilities` reports it.
- **Index analysis** (`EXPLAIN ANALYZE` on a copy of 147,201 triples): the database is not the bottleneck. A whole-dataset validation takes about 6 s:

  | Step | Time |
  | --- | ---: |
  | Reading the dataset | 1.0–1.4 s |
  | Transfer to the worker | ~0.4 s |
  | Building the dataset in the worker | ~0.65 s |
  | Checking the shapes | ~0.3 s |
  | Validation | 3.1–3.9 s |
  | Applied shapes | ~0.45 s |

  A composite index for the subject search would save 4 ms on 25 pages, so no index was added.
- **Tests:** 195 HealthyData tests passed against a temporary PostgreSQL 16, with new unit tests for every change.
- **Comparison on the copy of 147,201 triples**, `45f1402` against the branch:

  | Operation | `45f1402` | Branch |
  | --- | ---: | ---: |
  | Commit of a small change | 13.0–18.3 s | 8.5–9.2 s |
  | Batch of Archisurance | 17.2 s | 9.8 s |
  | Deletion of 7,082 triples (dry run) | 15.6 s | 7.9 s |
  | Deletion of 7,082 triples (commit) | 22.4 s | 8.6 s |

- A "Claude review" comment review, without findings, is on the pull request.

## Main changes in WebArchi

- **App-api, capacity budget (ADR-0010):**
  - `WEBARCHI_DATASET_TRIPLE_BUDGET` (default 120,000) is a new setting in `apps/app-api/src/config.ts`.
  - The model store refuses a model above the budget, or above HealthyData's triple limit when that is lower, with `ModelAboveCapacity` (413) before anything is written. Before, only the 250,000 of the capabilities counted.
  - Tests: the configuration, and a model just above and just at the budget.
- **ADRs:** ADR-0007 (the check before writing) and ADR-0010 (the consequence is implemented) name the budget.
- **Measurements:** an addendum in `docs/measurements/iteration04-storage.md` with the results on `e2fc7be`.
- **Development agreements §9:** the budget of an editor mutation now has the new figures (1.5 s next to the profile and one model, 16.3 s at 147,000 triples). The capacity budget is enforced, and incremental validation is the remaining step.
- **`docs/todo.md`:** F2 and F3 are done, and F4 (incremental validation) is next.

## Validation

- `pnpm check`: exit 0 (610 unit and contract tests, plus the performance budgets).
- **Smoke stack**, rebuilt clean at HealthyData `main` `e2fc7be` (`pnpm healthydata:check`: OK): `pnpm smoke:integration` passes all 22 steps.
- **`pnpm measure:storage fill`** on a clean smoke stack. A small change takes 1.5 s at 31,252 triples, 3.9 s at 45,422, and 16.3 s at 147,201, against 2.4, 4.2, and 24.8 s before. The memory limit stays at about 160,000 triples.
- **`pnpm measure:storage large`** on a clean smoke stack:
  - the models of 197,051 and 138,545 triples are refused with 413 `ModelAboveCapacity` in 0.3–0.4 s;
  - the model of 99,634 triples imports in 19.1 s and exports in 2.1 s.
- The smoke stack was rebuilt clean afterwards.
- **Preview:** `pnpm stack:preview:update` rolls out HealthyData `e2fc7be` and the app-api with the budget. The data is kept.

## Limitations and follow-up

- A dataset that other models have filled is still detected only by HealthyData's refusal, because HealthyData does not report its triple count.
- **F4:** incremental validation in HealthyData, which the editor mutation budget needs.

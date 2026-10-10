# Commit summary: iteration 5, close

## Scope

Workset 9 of iteration 5 (read models and model library): the result and acceptance in the development plan, the final smoke run, and the state for the pull request. Documentation only.

## Main changes

- **`docs/development-plan.md`, the result of iteration 5:**
  - what was delivered;
  - the acceptance against the plan;
  - the findings that the refinement did not foresee: the chain of pages of a subject search, a folder's own properties, and the untyped HealthyData responses;
  - the deviations: routes under the model, no regular expressions in the search, no canvas views, and a loose schema of the view;
  - what iteration 6 inherits, with the follow-up work.
- **`docs/todo.md`:** workset 9 is done up to the merge, and the user's merge of the pull request is the next step.

## Acceptance of iteration 5

| Criterion | Proof |
| --- | --- |
| All routes are in the OpenAPI | the smoke step "app-api publishes its OpenAPI contract" and `apps/app-api/test/health.test.ts` |
| The performance budgets of iteration 4 are met for Archisurance and the large model (197,051 triples) | `docs/measurements/iteration05-reads.md`: every read below 10 s; a view within 0.3 s against a budget of 2 s; the search on the large model 4.4 s after the change of workset 8 |
| A database fingerprint before and after the read smoke proves that reading writes nothing | the smoke steps "dataset fingerprint before reading" and "reading wrote nothing": the count, the highest ID, and a hash of all triple IDs are unchanged |
| A HealthyData client generated from the OpenAPI, with the contract check against `main` | `packages/healthydata-client`, `pnpm generate:check`, and the smoke step "HealthyData's contract equals the snapshot of the generated client" |

## Validation

All stack tests use HealthyData `main` `a896b3c` (`pnpm healthydata:check`: OK).

- `pnpm check`: exit 0 in workset 8 (672 unit and contract tests, plus the performance budgets); this workset changes documentation only.
- **Smoke suite** on a newly rebuilt, clean smoke stack: `pnpm smoke:integration` passes all 36 steps, the read smoke and the fingerprint included.
- **Preview:** current since workset 8; this workset changes no code.

## Limitations and follow-up

The development plan lists them under "Iteration 6 inherits":

- a schema of the view generated from the metamodel;
- a faster search for large models;
- response schemas for the three untyped HealthyData routes.

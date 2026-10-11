# Commit summary: HealthyData's pages of 1000

## Scope

WebArchi reads HealthyData in pages of 1000 instead of 100, on the branch `healthydata-page-size` from `main` at `41540dc`, as the user asked on 2026-10-11.

- **The cause:** a view of 500 objects did not open within its budget of 2 s at the close of iteration 8. The read of the view was bound by HealthyData's pages of 100 subjects ([measurements/iteration08-view-open.md](../measurements/iteration08-view-open.md)).
- **HealthyData:** with the user's approval, it serves pages of up to 1000 items since pull request [SynArch-NL/HealthyData#25](https://github.com/SynArch-NL/HealthyData/pull/25) (`main` `1faecc6`).
  - Without a limit, a page still holds 50, as the user asked for backward compatibility.
  - Its review fixes:
    - a `null` limit gives the default page;
    - a limit that is not a number gives 400;
    - `GET /triples` without metadata reads the values of a page in one batch;
    - a page with metadata is expanded in chunks of 100 triples.
- **This workset follows it:**
  - the snapshot of HealthyData's contract;
  - the page size of the app-api and the semantic installation;
  - the measurement of the view of 500 objects, and the budget.

## Decisions

- **The budget of a view of 500 objects is met,** as the user accepted on 2026-10-11, with the measurements below.
- **A branch of its own,** as the user chose. Until it is merged, the contract step of the smoke suite fails in the CI of every other branch: the snapshot on `main` says 100, HealthyData `main` says 1000.

## Main changes

- **`packages/healthydata-client/openapi/healthydata.openapi.json`:** the maximum of `limit` of `GET /triples` and `POST /triples/subjects/search` is 1000 (`pnpm healthydata:contract:update` against the smoke stack). The generated types do not change, because they do not carry the maximum.
- **`apps/app-api/src/healthydata/client.ts`:** `PAGE_SIZE` 1000, for the triples of a query and for the subject searches. The probe that reads only a first page (`firstPage: 1`) stays.
- **`packages/semantic-install/src/healthydata.ts`:** `PAGE_SIZE` 1000 too, so that WebArchi reads HealthyData with the same page wherever it pages through it.
- **Tests:**
  - `apps/app-api/test/healthydata-client.test.ts`: the triples of a query and a subject search ask for pages of 1000;
  - `packages/semantic-install/test/healthydata.test.ts`: the installation's subject search asks for pages of 1000.
- **Documentation:**
  - `docs/measurements/iteration08-view-open.md`: the measurements with pages of 1000, and the conclusion;
  - `docs/development-agreements.md` §9: the budget of a view of 500 objects is met;
  - `docs/development-plan.md`: the result of iteration 8 records the budget as met after the close;
  - `docs/todo.md`: the branch, the decision, and the next step.

## The measurement

On a smoke stack rebuilt from clean with HealthyData `main` `1faecc6`, five runs per measurement:

| Pages of | Opening (median) | Read (median) |
| ---: | ---: | ---: |
| 100 | 2.43 s | 1.62 s |
| 1000 | 1.23 s, 1.97 s, 1.25 s (three measurements) | 0.76 s, 1.10 s, 0.81 s |

- **The view's read takes 16 HealthyData calls** instead of 29.
- **In the second measurement with pages of 1000** the browser's own work took twice as long as in the others, so the machine was busier.
- **The slowdown over consecutive measurements** of iteration 8 did not return.

## Comparable paths

- **The app-api** pages through HealthyData in two places, the triples of a query and the subject searches. Both take `PAGE_SIZE`.
- **The semantic installation** pages through HealthyData in the same two ways. It now asks for the same page.
- **The test scripts** read HealthyData directly with pages of 100: `tests/integration/smoke-suite.mjs`, `read-smoke.mjs`, and `measure-storage.mjs`. That stays valid, and their paging keeps exercising HealthyData's cursor and offset with several pages.
- **The fakes of HealthyData** in the tests page by the limit they are given. The tests of following pages stub `nextCursor` themselves, so they cover the paging whatever the page size.

## Validation

- **`pnpm check`:** passed with 1008 tests (the generate check, typecheck, lint, format, dependency rules, unit and performance tests).
- **Integration smoke:** 45/45 steps on a smoke stack rebuilt from clean with this workset, the semantic installation included. Before the snapshot was updated, the same suite on the code of `main` failed only its contract step (44/45).
- **GUI tests:** 22/22 passed on that stack.
- **`pnpm compare:archi`:** 32 views within the tolerance on that stack; the page size does not change what a view reads.
- **`pnpm measure:view`:** as above.
- **`pnpm healthydata:check`:** both stacks run HealthyData `main` `1faecc6`.
- **Preview:**
  - moved to HealthyData `1faecc6` with `pnpm stack:preview:update` before this workset, with the code of `main`;
  - updated again after the commit;
  - install profile `demo` and its data kept.
- **HealthyData:** `main` `1faecc6`.

## Known limitations and follow-up

- **A link from components to their view** in the RDF mapping (ADR-0007, ADR-0008) would save about a third of the pages of a view's read. Iteration 8 proposed it as another way to the budget. The budget is met without it, so it is not scheduled.
- **The test scripts** keep reading HealthyData in pages of 100 (above).

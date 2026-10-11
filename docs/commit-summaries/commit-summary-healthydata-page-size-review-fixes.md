# Commit summary: HealthyData's pages of 1000, review fixes

## Scope

The findings of the Claude review of pull request [#12](https://github.com/SynArch-NL/WebArchi/pull/12) (HealthyData's pages of 1000), on the branch `healthydata-page-size`. Three of the four findings are fixed; the first needed no change of code, as its measurement shows.

## Findings and fixes

1. **The reads at the capacity budget were not measured with pages of 1000** (`apps/app-api/src/healthydata/client.ts`).
   - **The risk:** every HealthyData call keeps its read timeout of 5 s, while one call now carries up to ten times the subjects.
   - **Measured:** `pnpm measure:reads` on the largest generated model within the capacity budget (197,051 triples), three runs on two clean smoke stacks with HealthyData `main` `1faecc6`:
     - no call reaches the read timeout;
     - every route stays within its budget of the development agreements §9 in the runs on a settled stack: a folder at most 1.85 s (budget 2 s), a concept, its relations, and the views that use it at most 126 ms (budget 0.2 s), a view at most 271 ms, and the searches at most 3.8 s (budget 6 s);
     - the searches take 42 to 46 calls instead of 173 to 187, and 0.5 to 1.4 s less;
     - in the run straight after an import, "the views that use it" took up to 315 ms. That route reads pages of a few subjects, so the page size does not change it; a few minutes later it took at most 126 ms.

     **No change of code.** The measurement is in `docs/measurements/iteration08-view-open.md`.
2. **The page size was a fixed 1000 in two packages,** with nothing tying it to the contract snapshot. **Fixed:**
   - `MAX_PAGE_SIZE` in `@webarchi/healthydata-client` is the one page size;
   - the app-api and the semantic installation take it;
   - a test of the package checks it against the `maximum` of `limit` in the snapshot, for `GET /triples` and the subject search. A change of HealthyData's maximum then fails the tests as soon as the snapshot follows it.
3. **ADR-0011 still said that pages hold at most 100 subjects.** **Fixed:** the agreement and the explanation of "plus pages" say 1000, and when the page grew.
4. **The development agreements** still described the pattern searches as "at most 100 per page". **Fixed** in the table of HealthyData routes.

## Main changes

- **`packages/healthydata-client/src/api.ts`, `src/index.ts`:** `MAX_PAGE_SIZE` (1000).
- **`packages/healthydata-client/test/api.test.ts`:** the page size equals the `maximum` of `limit` of both paged routes in the snapshot. With another value, the test fails.
- **`apps/app-api/src/healthydata/client.ts`, `packages/semantic-install/src/healthydata.ts`:** `MAX_PAGE_SIZE` instead of an own `PAGE_SIZE`.
- **`docs/adr/0011-read-models-over-healthydata.md`, `docs/development-agreements.md`:** pages of at most 1000.
- **`docs/measurements/iteration08-view-open.md`:** the read routes at the capacity budget with pages of 1000, in three runs.
- **`docs/todo.md`:** the state of the pull request, and a backlog item for the import at the capacity budget (below).

## Validation

- **`pnpm check`:** passed with 1009 tests, the new test of the page size included. Of two earlier runs, the first failed lint on the new test (dot notation, fixed); in the second, a test of the web app timed out under load (the viewpoint filter of the tree, 5 s) and a test worker did not start; the web app is not changed here, and the next run passed.
- **Integration smoke:** 45/45 steps on a smoke stack rebuilt from clean with HealthyData `main` `1faecc6`.
- **GUI tests:** 22/22 passed on that stack.
- **`pnpm measure:reads`:** as above. For two of its runs, a temporary copy of the script measured the model that was already stored instead of importing it again; the copy is not kept.
- **`pnpm compare:archi`:** not run. The review fixes only change where the page size is defined, not what a view reads or draws.
- **Preview:** updated with `pnpm stack:preview:update` after the commit; install profile `demo` and its data kept.
- **HealthyData:** `main` `1faecc6`.

## Known limitations and follow-up

- **The import of a model at the capacity budget** took 109 s on a clean stack, and once more than the app-api's write timeout of 120 s (`HEALTHYDATA_WRITE_TIMEOUT_MS`). HealthyData then still stored the model. In iteration 5 the import took 90.5 s.
  - The import writes, and this branch changes only reads, so it is not caused by the page size. It lies close to the timeout, though.
  - Added to the backlog: measure where the time goes, and make the import faster or the timeout fit the capacity budget.

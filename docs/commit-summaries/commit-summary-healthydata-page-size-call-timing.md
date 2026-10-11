# Commit summary: the time of one HealthyData call, a correction

## Scope

A correction of the measurements of iteration 8 and of this branch, on the branch `healthydata-page-size`. The user asked which share of HealthyData's performance is the database's and which the API's. Measuring that showed that an earlier figure was wrong.

## The correction

Iteration 8 concluded that every page of 100 subjects costs HealthyData about 0.2 s. That figure came from requests that curl sent to `http://localhost:3011` on the development machine.

- **The cause:** curl tries `localhost` over IPv6 first, where the stacks do not listen, and falls back to IPv4 after 200 ms. About 0.2 s of every such request was the client's.
- **What stays valid:** the app-api reaches HealthyData inside Docker without this delay. Its `Server-Timing`, the measurements in the browser, and the gain of the pages of 1000 (an opening of 2.43 s against 1.23 s) stand.
- **Over `127.0.0.1`:**
  - `GET /health` takes 4–7 ms;
  - a subject search of 8 subjects takes 10–18 ms;
  - a search of 502 subjects (3,015 triples, 1.68 MB) takes 73–148 ms, median 99 ms.

## The database's share

`EXPLAIN (ANALYZE)` of the SQL that HealthyData's repositories send for the search of 502 subjects, read only, on the smoke stack:

- **The database takes about 31–39 ms of the 99 ms.** The rest is HealthyData's application: the HTTP request, the queries one after another, and building and sending the JSON (about 560 bytes per triple).
- **The integers take 23–29 ms of it.** `dtInt` holds only 702 rows, so PostgreSQL scans the table and compares each row with the 480 IDs of the list instead of using its key. The other steps take 0.1 to 3 ms each.
- **The pattern of the search** takes 1.2 ms with the separate indexes on predicate and object. At this size no combined index is needed.

## Main changes

- **`docs/measurements/iteration08-view-open.md`:**
  - a section "Correction" with the new measurements;
  - the passages that gave 0.2 s per page say what they measured.
- **`docs/development-agreements.md` §9, `docs/development-plan.md`:** the result of iteration 8 no longer names HealthyData's work per page as the cause, but the twelve calls one after another.
- **`docs/commit-summaries/commit-summary-iteration08-view-budget.md`:** its figure of 0.2 s per page is demonstrably incorrect, so it says so, with a reference to the correction.
- **`docs/todo.md`:**
  - a backlog item for the scan of `dtInt`, a possible change to HealthyData;
  - the item of the import names the shares to measure.

## Validation

- **The measurements** are those above, on the smoke stack with HealthyData `main` `1faecc6` and 62,983 triples. The SQL was repeated with constants instead of bind parameters, so PostgreSQL may plan HealthyData's own queries differently.
- **`pnpm exec prettier --check`** on the changed documents passed.
- **`pnpm check`, smoke suite, and GUI tests:** not run. Only documentation changed, and no test reads it.
- **HealthyData:** `main` `1faecc6`.

## Known limitations

- **The database's share of a write,** such as the import of a model at the capacity budget, is not measured. That needs timings of the steps inside HealthyData (backlog).

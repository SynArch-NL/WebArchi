# Commit summary: iteration 10, HealthyData's schema keeps its statistics

## Scope

The follow-up of workset 12 that the user approved on 2026-10-12: HealthyData's schema alters a value column only when its type differs, through HealthyData pull request [#30](https://github.com/SynArch-NL/HealthyData/pull/30). WebArchi picks the change up through HealthyData `main`, and corrects its own description of the cause.

## HealthyData

- **Why a change there:** the stacks apply HealthyData's schema on every start. Its thirteen `ALTER COLUMN ... TYPE` statements ran also when the column had the type already, and dropped the planner statistics of the value columns each time. WebArchi's `ANALYZE` after the schema (workset 12) made up for it; the cause was in HealthyData, which has other consumers that apply the schema again too.
- **The change:** one `DO` block that runs the same statement only for a column whose `format_type` differs, with a test that applying the schema again keeps the statistics and still converts a column of another type. Generic and backward compatible: no change to the data model or the stored data.

## Corrections in WebArchi

While verifying the change, the schema's statement turned out to leave the table and its indexes alone for an unchanged type (the cast is a no-op): it only drops the statistics of the column. The texts that said it rewrote the value tables are corrected:

- `infra/docker/docker-compose.preview.yml` and `docker-compose.test.yml`, the comment of the schema service. Its `ANALYZE` stays as a cheap guard.
- `docs/development-agreements.md` and `docs/testing.md`.
- `docs/development-plan.md`, the finding of iteration 10.
- `commit-summary-iteration10-flows.md` and `commit-summary-iteration10-close.md`: demonstrably incorrect on this point, so corrected and marked as corrected after the fact (AGENTS.md).

## Validation

- **HealthyData:** `main` `a7c0f3a` (the merge of pull request #30). Both stacks were brought to it: `pnpm stack:test:up` and `pnpm stack:preview:update` (the preview kept its data and its `demo` profile); `pnpm healthydata:check` reports `origin/main (a7c0f3a)` for both.
- **The schema keeps the statistics:** on the smoke stack, with 39,765 stored strings, the schema of `a7c0f3a` was applied a second time without `ANALYZE` (`psql -f "OneDB Postgres.sql"` in the PostgreSQL container). Before and after, `pg_stats` has the statistics of the `value` column of `dtString`, `dtInteger`, and `dtBoolean` (`n_distinct` −1, `null_frac` 0). Before pull request #30, the same statement dropped them.
- **`pnpm format:check` and `git diff --check`:** passed. Documentation and comments only, so no tests were run.
- **Smoke tests:** not affected (the compose files change in a comment only).
- **Not performed:** the GUI and smoke suites; nothing in the code changed.

## Known limitations and follow-up

- None.

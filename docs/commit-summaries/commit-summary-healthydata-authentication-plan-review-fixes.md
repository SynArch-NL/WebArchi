# Commit summary: review fixes of the HealthyData authentication plan

## Scope

Documentation only, on branch `docs/healthydata-auth-impact`, after the Claude review of pull request #22 (two findings, both documentation accuracy).

## Changes

- W0, published ports: `measure-storage.mjs` has no database access (it reads the token from the compose file and measures over HTTP), so the sentence no longer says it moves to `docker compose exec psql`; only database inspection does.
- W0, PostgreSQL: the `healthydata-schema` service verifies the server certificate from W0 on (`PGSSLMODE=verify-full`, `PGSSLROOTCERT`), because `psql` supports that today; only HD's own connection waits for HD's phase 1b image. The risk entry in section 8 is narrowed to HD's connection.

## Validation

- Checked against `tests/integration/measure-storage.mjs` (line 81 reads the compose file; no `psql`, `pg` or port usage) and the `healthydata-schema` service definition (`psql` with `PGUSER`), which accepts the libpq SSL variables.
- No code changed; no tests or stacks run.

## Known limitations

- None; both findings are fixed. No findings were left unfixed.

# Commit summary: HealthyData authentication W6, the stack runs and the schema service's ANALYZE

## Scope

The stack runs of W6 (`commit-summary-healthydata-auth-w6.md`, commit `3fa0d40`, and its review fixes, `commit-summary-healthydata-auth-w6-review-fixes.md`, commit `48fd957`, on `feat/healthydata-database-roles`): the readiness of WebArchi `main` against HealthyData's phase 2 branch, the rehearsal of the preview's migration on the smoke stack, and the full suites on a clean W6 stack. And one change: the schema service analyzes the public schema only, with `vacuumdb`, as HealthyData's documents advise since `cb65c3d`.

## Changes

- **The schema service's `ANALYZE`** (both compose files): `sh -c "psql … -f 'OneDB Postgres.sql' -c \"SELECT format('schema applied as …')…\" && vacuumdb --analyze-only --schema=public --quiet"` instead of `psql … -c 'SET client_min_messages = error' -c ANALYZE -c "SELECT …"`. HealthyData's branch added to its `docs/operations/pki.md` (commit `cb65c3d`, after W6's first commit) that a database-wide `ANALYZE` as `onedb_owner` warns for every shared catalog and should be restricted to the public schema with `vacuumdb --analyze-only --schema=public`; W6 had silenced the warnings instead. Now the statistics of the public schema's tables alone are refreshed, as the guard of iteration 10 needs, and no warning is hidden. `vacuumdb` uses the same `PG*` variables, so it logs in as `onedb_owner` with the certificate. The unit test of the command, `infra/docker/README.md` and the plan follow.
- `docs/commit-summaries/commit-summary-healthydata-auth-w6-runs.md` (this file).

No Archi source was ported.

## Validation

Under the machine's smoke lock (`flock /var/lib/ci-locks/smoke.lock`), 2026-10-27, in worktrees of this repository (the working copy of `main` and its `.cache/healthydata`, which the preview's bind mounts use, were not touched). HealthyData `feat/database-roles` (pull request #45) through `WEBARCHI_HEALTHYDATA_REF=feat/database-roles` wherever W6 ran: at `ef94281` until 22:30 UTC, at `cb65c3d` (the same code and scripts, documentation only) for the runs E and F; `pnpm healthydata:check` confirmed it on every start, and the preview on `origin/main (d36e4bc)`.

**Readiness: WebArchi `main` (`a463915`, unchanged) against HealthyData `ef94281`, 20:08 to 20:29 UTC.** HealthyData with phase 2 changes nothing while WebArchi connects as `onedb`:

- a clean smoke stack: every service healthy; the volume has only the role `onedb` (WebArchi's image has no role init script before W6), and `dataTypes` has its 16 rows from the schema file, so WebArchi does not depend on HealthyData's removed seed fixture `10-minimal-datatype-catalog.sql` (it never ran the seed);
- `pnpm smoke:integration`: **107/107 passed** (HealthyData as `onedb` with `/CN=onedb`, W5's `pg_hba.conf`, the contract snapshot unchanged at 13 paths);
- `pnpm test:gui`: **104/104 passed** (17.4 minutes);
- `pnpm healthydata:fingerprint -- test` after the suite: `{"count":24224,"highest":"24224","hash":"205ac35f…a413d"}`.

**`pnpm check`** on `3fa0d40`: green, 196 test files with 2,387 tests, and the 10 performance tests (4 files); on `48fd957`: 196 files with 2,390 tests, and the 10.

**Rehearsal of the preview's migration** (`3fa0d40`), 20:42 to 21:08 UTC, with the steps of `infra/docker/README.md`, "Moving an existing volume to the database roles (W6)", as the preview's rollout in `commit-summary-healthydata-auth-w6.md` uses them:

- **A, the stack of `main`** (`a463915`) with HealthyData `main` (`d36e4bc`), as the preview runs: `pnpm smoke:integration` 107/107; then Archisurance and the kitchen sink imported through the app-api and kept (`201`, `201`), so the volume holds user models. HealthyData's connections `onedb` with `/CN=onedb`; the public schema's 21 tables, 48 indexes and 20 sequences owned by `onedb`. **Fingerprint before: `{"count":35203,"highest":"111809","hash":"75e4c4c79e7d862857ae0af9c1a2941bbde1b3742c34c64413cec4d2903dad5c"}`**, and the model list kept.
- **The guard:** `pnpm stack:test:up` of W6 on that stack refused before anything changed (`PostgreSQL's volume is from before W6 and lacks the role onedb_api, the role onedb_owner, a pg_hba.conf line for onedb_api, a pg_hba.conf line for onedb_owner. …`); every container's ID and status the same before and after.
- **B, the one-time steps:** `pnpm healthydata:sync`; the two role files by the superuser over the local socket, from standard input; the check: both roles `LOGIN`, no superuser, no `CREATEROLE`, no `CREATEDB`, no password; the database and the 21 tables, 48 indexes and 20 sequences owned by `onedb_owner`. The fingerprint right after the roles: equal. `pg_hba.conf` kept as `pg_hba.conf.before-w6` and written anew; `pg_hba_file_rules`: `local all all trust`, `hostssl onedb onedb_api 10.231.11.0/24 cert`, `hostssl onedb onedb_owner 10.231.11.0/24 cert`, the two `hostnossl … reject`, no error. `pg_reload_conf()` at 20:45:59.
- **C, the update to W6:** `pnpm stack:test:up` (the guard: `PostgreSQL has the database roles of W6 and their pg_hba.conf lines`) finished at 20:46:49, **50 s after the reload**; HealthyData's new container started 34 s after it, so the old HealthyData was without new database connections for about 35 to 50 s. Recreated: the CA (W6's policy lists), `healthydata-db-cert` and `healthydata-schema-cert` (issued `onedb_api` and `onedb_owner`), PostgreSQL and its sidecar (the volume and the new file kept), the schema service, HealthyData, the installer and the app-api; the other sidecars and the web kept running. The superuser's password set from `POSTGRES_PASSWORD` (README step 6; its hash changed). Then:
  - every container healthy, the schema service exited 0 with `schema applied as onedb_owner with /CN=onedb_owner`; `pg_stat_ssl`: 8 connections of `onedb_api` with `/CN=onedb_api`;
  - **fingerprint after: equal to before** (`{"count":35203,"highest":"111809","hash":"75e4c4c7…dad5c"}`), and the model list byte for byte equal;
  - `pnpm smoke:integration` on the migrated stack: **111/111 passed** (the four new steps included: `onedb` over TLS with its password `no pg_hba.conf entry …`; the roles and their 41 relations owned by `onedb_owner`; `onedb_api` refused `CREATE TABLE`, `TRUNCATE "Triples"`, `DROP TABLE "Triples"` and `DELETE FROM "dataTypes"` with `42501`, a read and a row write done; the schema service as `onedb_owner` with its certificate; and the CA's refusal `cn name "onedb" not allowed`);
  - `pnpm stack:test:up` again on the running stack: the schema service ran a second time on the same volume, exit 0 (two `schema applied as onedb_owner` lines in its log);
  - `pnpm test:gui`: **104/104 passed** (18.2 minutes).
- **D, a clean W6 stack:** `pnpm stack:test:down`, `pnpm stack:test:up`: PostgreSQL's log shows `10-onedb-schema.sh`, `20-onedb-roles.sh` and `30-pg-hba.sh` in that order; the roles `onedb` (the superuser), `onedb_api` and `onedb_owner` (no superuser, no `CREATEROLE`, no `CREATEDB`, no password). `pnpm smoke:integration` **111/111**; the fingerprint after the suite `{"count":24224,"highest":"24224","hash":"205ac35f…a413d"}`, the same as the readiness run's with WebArchi `main`; `pnpm test:gui` **104/104** (17.6 minutes).

**The review fixes** (`48fd957`):

- the guard's path for a stopped PostgreSQL, on a throwaway volume of a made-up project (`w6test`), never a stack's: no volume `null` (not checked), an empty volume `null`, W5's `pg_hba.conf` `["a pg_hba.conf line for onedb_api","a pg_hba.conf line for onedb_owner"]`, W6's `[]`; the volume removed afterwards;
- **E, a clean stack of `48fd957`** (22:32 to 22:55 UTC; HealthyData `cb65c3d`, the app-api's revision `48fd957`): `pnpm smoke:integration` **111/111**, with `onedb_owner` refused without TLS as well (`pg_hba.conf rejects connection for host …, user "onedb_owner", …, no encryption`); `pnpm stack:test:up` again: exit 0, the schema service's second run as `onedb_owner`; the fingerprint after the suite again `{"count":24224,"highest":"24224","hash":"205ac35f…a413d"}`; `pnpm test:gui` **104/104** (17.8 minutes).

**The schema service with `vacuumdb`** (this commit's working tree on `48fd957`, F, 23:06 to 23:21 UTC): `pnpm check` green (196 test files with 2,390 tests, and the 10 performance tests); a clean stack: the schema service's log holds `schema applied as onedb_owner with /CN=onedb_owner` and the `NOTICE … already exists, skipping` lines of the schema, no warning; `pg_stat_user_tables`: all 21 tables of the public schema with a `last_analyze`; `pnpm smoke:integration` **111/111**; `pnpm stack:test:up` again: exit 0, two runs as `onedb_owner` in the log, no warning. The GUI suite was not run again for this change: it touches only the schema service's statistics step, and E ran it on the same stack files otherwise.

The preview was not changed: no `stack:preview:*`, no restart, no write. It was only read: `pnpm healthydata:check` (its HealthyData's revision label) and, once, a read-only query (`default_transaction_read_only=on`) of its PostgreSQL's catalog, which showed the objects the rehearsal's volume has as well (the public schema's 21 tables, 20 sequences and 48 indexes, no functions or types, all owned by `onedb`; no other role; W5's `pg_hba.conf`), so that the owner role file meets nothing on the preview that the rehearsal did not.

## Known limitations and follow-up

- The preview's rollout (`commit-summary-healthydata-auth-w6.md`) waits for HealthyData #45 on its `main`, this pull request's merge, and the user's approval. CI's smoke job runs against HealthyData `main` only after #45 is merged; a run before that would fail on a new volume (the guard refuses it with a message since `48fd957`).

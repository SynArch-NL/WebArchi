# Commit summary: HealthyData authentication W5a, database client certificates before the switch

## Scope

The first step of the PostgreSQL half of workset W5 `healthydata-mtls` of the [HealthyData authentication plan](../healthydata-authentication-plan.md), on branch `feat/healthydata-db-cert` from `main` at `482e0e5`. HealthyData's phase 1b.1 (its branch `feat/db-mtls`, a draft pull request) connects to PostgreSQL with `DB_SSL_MODE=verify-full` and a client certificate, and under `NODE_ENV=production`, which WebArchi's HealthyData image sets, refuses `disable` and `require`, `DB_SSL=true` alone included. Both stacks therefore give HealthyData `verify-full` with its certificate *before* HealthyData merges 1b.1, while HealthyData `main`, which ignores the new variables, keeps connecting with `DB_SSL=true` and the password. `pg_hba.conf` does not change here; the switch to `cert` without passwords is W5b, a draft that merges after HealthyData's phase 1b.1.

## Changes

- **Both compose files** (`docker-compose.test.yml`, `docker-compose.preview.yml`):
  - a new sidecar `healthydata-db-cert` in HealthyData's host group: the same volume `healthydata_api_certs`, `CERT_NAME: db-client` (so `db-client.crt` and `db-client.key` next to HealthyData's server certificate `tls.crt`), subject `onedb` (the role HealthyData logs in as until its phase 2), DNS SAN `onedb.webarchi-<stack>.test`; HealthyData waits for it (`service_healthy`);
  - HealthyData's database variables gain `DB_SSL_MODE: verify-full`, `DB_SSL_CA: /certs/root_ca.crt`, `DB_SSL_CERT: /certs/db-client.crt`, `DB_SSL_KEY: /certs/db-client.key`; `DB_SSL: 'true'` and `DB_PASSWORD` stay for HealthyData `main`. No `DB_SSL_SERVERNAME`: `DB_HOST` is PostgreSQL's certificate name;
  - the schema service presents its own sidecar's certificate (`PGSSLCERT`, `PGSSLKEY`); that sidecar's subject becomes `onedb` with the SAN `onedb.webarchi-<stack>.test` (it was `onedb_owner`, unused until W6); `PGPASSWORD` stays;
  - smoke stack only: `WEBARCHI_DB_CERT_DURATION` shortens the database client certificate alone (falling back to `WEBARCHI_CERT_DURATION`), for the renewal test of W5b's readiness run.
- **Decision on the schema service.** It connects as `onedb` from `net-db`, as HealthyData does until its phase 2; once `pg_hba.conf` asks for a certificate from that subnet (W5b), the first matching line applies to both. Its own sidecar issues it a client certificate with CN `onedb`, instead of sharing HealthyData's key (a key would leave its host group) or keeping a password line for the owner. W6 changes its subject to `onedb_owner` and HealthyData's to `onedb_api`. Recorded in the plan's W5 section, which also corrects the plan's `onedb_api` for phase 1b to `onedb`, as HealthyData's contract for 1b.1 has it.
- **`infra/docker/pki/issue-and-renew.sh` copied again from HealthyData**, byte for byte from its branch `feat/db-mtls` (pull request #37) at `5435395`: when a sidecar starts, it removes only its own leftover staging folders (`/certs/.issue.<CERT_NAME>.*`), no longer every `/certs/.issue.*`. With two sidecars in HealthyData's volume, the old cleanup of one sidecar's start could delete the other's staging folder while it was issuing (`open /certs/.issue.XXXX/crt: no such file or directory`, the sidecar failed, and `compose up` reported "dependency failed to start"). The script runs in the sidecars, not in HealthyData, so it works with HealthyData `main` too; the sidecar image is rebuilt by `pnpm stack:*` (`--build`). Until #37 is merged, the `diff` with HealthyData `main` in `infra/docker/README.md` shows exactly this change.
- **Smoke suite** (`tests/integration/smoke-suite.mjs`), two steps after HealthyData's certificate:
  - "HealthyData verifies PostgreSQL and presents its client certificate": once `/health` reports `database.ssl` (HealthyData 1b.1), `mode` must be `verify-full` and the client certificate (and PostgreSQL's, once reported) valid and at most 24 hours long; skipped before, and required from W5b (`DATABASE_CERTIFICATE_EXPECTED`);
  - "PostgreSQL sees HealthyData's connections over TLS only": after a read of HealthyData, `pg_stat_ssl` (read with `docker exec … psql` over PostgreSQL's local socket, as on the database host) shows at least one TCP connection, every one of the role `onedb` over TLS, and with `CN=onedb` once HealthyData reports `database.ssl`.
- **Scripts:** `scripts/lib/healthydata-database.mjs` (new: the two checks and the `pg_stat_ssl` query); `healthyDataEnforcement` also returns `database` (`/health` `database.ssl`); `serviceContainer` in `scripts/lib/healthydata.mjs`, which `runningRevision` now uses too; `scripts/lib/compose-text.mjs` (new: `composeValue`, moved from the clients' test, plus `composeService`, `composeBlock` and `unquote`, for the unit tests that read the compose files).
- **Tests:** `scripts/lib/healthydata-database.test.mjs` (new): the `/health` check (mode, missing report, missing client certificate, expired, too long, not a time, PostgreSQL's certificate not reported yet), the CN of a distinguished name in PostgreSQL's two forms, the `pg_stat_ssl` check (no connection, without TLS, another role, a missing or other client certificate), and per stack the compose files: HealthyData verifies by the name of PostgreSQL's certificate against its own root; its client certificate's CN equals `DB_USER`, its files match `DB_SSL_CERT`/`DB_SSL_KEY`, its volume is HealthyData's and nobody else's; the schema service's certificate CN equals `PGUSER`; the password and `DB_SSL` are still there (W5b turns this around); the lifetime variable exists in the smoke stack only.
- **Documentation:** `infra/docker/README.md` (host groups with the second sidecar, the files, the client certificate's CN and SAN, PostgreSQL, inspecting, the renewal test), `docs/testing.md` (the services, the two smoke steps), the plan (W5 split into W5a and W5b, the decision above, the policy's names), `docs/todo.md`.

No Archi source was ported.

## Validation

HealthyData `main` `b23f8a2` for all stack tests, under the machine's smoke lock, each on a clean smoke stack (`pnpm stack:test:down`, then `pnpm stack:test:up`).

- `pnpm check` (generators, typecheck, lint, formatting, architecture rules, unit and performance tests): green, 191 test files with 2,308 tests and the 10 performance tests. The new and changed unit tests: `scripts/lib/healthydata-database.test.mjs` (15) and the moved `composeValue` in `scripts/lib/healthydata-clients.test.mjs`.
- Static: `docker compose config -q` of both compose files; the resolved configuration of the new sidecar (the merged anchors, `CERT_NAME`, the volume) and of `CERT_DURATION` with `WEBARCHI_CERT_DURATION`, `WEBARCHI_DB_CERT_DURATION` or both (the database certificate takes its own, the others keep theirs).
- **Run 1** (before the re-synced sidecar script): every service healthy; the schema service exited 0 with `verify-full` and its client certificate (subject `onedb`, SAN `onedb.webarchi-smoke.test`, 24 hours); `healthydata-db-cert` issued `onedb` with the SAN `onedb.webarchi-smoke.test`, from the stack's intermediate CA, 24 hours; HealthyData's `/certs` holds `db-client.crt` (`0644`), `db-client.key` (`0600`), `tls.crt`, `tls.key`, `root_ca.crt`; HealthyData has the `DB_SSL_*` variables and connects with `DB_SSL=true`; its `/health` reports no `database.ssl` (HealthyData `main`).
  - `pnpm smoke:integration`: 103/103 steps passed, 1 of them skipped: "HealthyData verifies PostgreSQL and presents its client certificate" (not reported by HealthyData `main`, not expected yet). "PostgreSQL sees HealthyData's connections over TLS only": 3 connections of `onedb` from `10.231.11.3` over TLSv1.3, without a client certificate, as HealthyData `main` connects.
  - `pnpm test:gui`: 104 passed (20.0 minutes).
- **Run 2** (this commit, with `issue-and-renew.sh` of HealthyData `5435395` baked into the sidecar image): every service healthy; `pnpm smoke:integration` 103/103, the same step skipped, the same connections over TLSv1.3. Then five times `docker restart` of `healthydata-api-cert` and `healthydata-db-cert` together, the moment of the race: both healthy again each time, no restart of their own (`RestartCount` 0 and 0), no `error` or `no such file` in their logs; HealthyData's `/health` 200 afterwards, and its volume holds the five files. The GUI suite was not run again for this change, which touches the sidecars' staging folders only; run 1's GUI run had the same app-api, web and HealthyData.
- **Run 3, W5a alone against HealthyData's phase 1b.1** (`WEBARCHI_HEALTHYDATA_REF=feat/db-mtls`, HealthyData `5435395`, its pull request #37; a readiness run, not a smoke run of WebArchi's `main`): the state between HealthyData's merge and W5b, with `verify-full`, the client certificate *and* the password against the image's `pg_hba.conf` (`host all all all scram-sha-256`, unchanged). Every service healthy; HealthyData logs `PostgreSQL at postgres.webarchi-smoke.test:5432 over TLS (DB_SSL_MODE=verify-full), client certificate CN=onedb` and warns `DB_SSL=true is deprecated and ignored: DB_SSL_MODE=verify-full decides`; its `/health` reports `database.ssl` `{ mode: verify-full, serverCertificateNotAfter, clientCertificateNotAfter }`. `pnpm smoke:integration`: 103/103 passed, none skipped: "HealthyData verifies PostgreSQL and presents its client certificate" (`verify-full`, both certificates 24 hours) and "PostgreSQL sees HealthyData's connections over TLS only" (3 connections over TLSv1.3 with `/CN=onedb`).
- The readiness run of W5a and W5b together against HealthyData `feat/db-mtls`, with the GUI suite and the renewal under load, is recorded in W5b's commit summary (`commit-summary-healthydata-auth-w5b.md`).
- Not done: the preview (left untouched; its rollout is below).

## Preview rollout (after the user's approval)

The preview was not touched. The update is conservative and changes no data: PostgreSQL's data volume and `pg_hba.conf` stay; the new sidecar `healthydata-db-cert` starts in HealthyData's host group, the schema service's sidecar is recreated with the subject `onedb` (its `tls.crt` and `tls.key` are replaced, nothing stale is left), and HealthyData, the schema service, the installer, the app-api and the web are recreated, as on every update. HealthyData `main` ignores the new variables. From the repository root on the merged `main`, with nothing else running against the preview:

1. `git status` clean; the profile stays `demo` (`.cache/preview-install-profile`).
2. Dataset fingerprint before, over `https` with the preview's root and the scripts' credential:

   ```bash
   node --input-type=module -e "
   const { datasetFingerprint } = await import('./tests/integration/read-smoke.mjs');
   const { healthyDataAccess, trustStackRoot } = await import('./scripts/lib/healthydata-access.mjs');
   const access = healthyDataAccess('preview'); trustStackRoot(access);
   console.log(JSON.stringify(await datasetFingerprint(access.url, { authorization: access.authorization() })))"
   ```

3. `pnpm stack:preview:update`.
4. Fingerprint after (step 2 again): equal to the one before. Then `pnpm healthydata:check`, every container of `webarchi-preview` healthy, `docker logs webarchi-preview-healthydata-db-cert-1` (issued `onedb`), the schema service exited 0, and `pg_stat_ssl` shows HealthyData over TLS (`infra/docker/README.md`, "Inspecting"); the GUI on `5273` opens a model.

Way back: check out the earlier `main` and run `pnpm stack:preview:update`; `--remove-orphans` removes `healthydata-db-cert`, and the schema sidecar issues `onedb_owner` again.

## Known limitations and follow-up

- W5b: `pg_hba.conf` from HealthyData's `scripts/pki/pg-hba.sh` with `PG_HBA_API_METHOD=cert`, without `DB_PASSWORD`, `DB_SSL` and `PGPASSWORD`, after HealthyData merges its phase 1b.1; the preview's `pg_hba.conf` then needs a one-time replacement.
- `infra/docker/pki/issue-and-renew.sh` is the version of HealthyData's open pull request #37; if the script changes in its review, copy it again (`infra/docker/README.md`).
- The second half of W5 (WebArchi's clients present certificates to HealthyData) and the certificate policy on the CA follow HealthyData's later 1b steps.

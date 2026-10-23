# Commit summary: HealthyData authentication W5b, PostgreSQL takes client certificates only

## Scope

The second step of the PostgreSQL half of workset W5 `healthydata-mtls` of the [HealthyData authentication plan](../healthydata-authentication-plan.md), on branch `feat/healthydata-db-mtls` from `feat/healthydata-db-cert` (W5a, `commit-summary-healthydata-auth-w5a.md`). PostgreSQL's `pg_hba.conf` in both stacks now takes TCP connections only over TLS, only from `net-db`, and only with a client certificate whose CN is the role `onedb`; HealthyData and the schema service lose their database passwords and log in with the certificates that W5a gave them. HealthyData `main` before its phase 1b.1 presents no client certificate, so this is a draft pull request that merges the day HealthyData merges its phase 1b.1 (its branch `feat/db-mtls`), after W5a.

## Changes

- **`pg_hba.conf` from HealthyData's template:** `infra/docker/pki/pg-hba.sh` (HealthyData's `scripts/pki/pg-hba.sh`) and `infra/docker/pki/30-pg-hba.sh` (its init script `docker/postgres/initdb/30-pg-hba.sh`), both byte for byte from HealthyData `main` at `b23f8a2` (unchanged since `e4a964a`, and the same on its phase 1b.1 branch `feat/db-mtls` at `5435395`). `infra/docker/postgres.Dockerfile` bakes them into PostgreSQL's image, the init script into `/docker-entrypoint-initdb.d/` with mode `0755`, so that the image's entrypoint runs it in a shell of its own instead of sourcing it (HealthyData's stack bind-mounts it without the bit, so the entrypoint sources it there).
- **Both compose files:**
  - `healthydata-postgres` gets the template's variables: `API_HOST_CIDR` the stack's `net-db` subnet (`10.231.11.0/24`, `10.231.12.0/24`), `PG_HBA_API_USER: onedb`, `PG_HBA_API_METHOD: cert`, `PG_HBA_LOCAL_METHOD: trust` (the socket inside the container, for `docker exec … psql`). The file: `local all all trust`, `hostssl onedb onedb <net-db> cert`, `hostnossl all all 0.0.0.0/0 reject`, `hostnossl all all ::/0 reject`. `POSTGRES_PASSWORD` stays for the image's initialisation; no TCP connection can use it;
  - HealthyData loses `DB_PASSWORD` and `DB_SSL` (HealthyData's phase 1b.1 would refuse `DB_SSL=true` alone under `NODE_ENV=production`, and with `DB_SSL_MODE` set it is redundant); `DB_SSL_MODE`, `DB_SSL_CA`, `DB_SSL_CERT`, `DB_SSL_KEY` stay as W5a set them;
  - the schema service loses `PGPASSWORD` and logs in with its sidecar's certificate (CN `onedb`), as W5a's decision foresaw: the one `cert` line for `onedb` from `net-db` applies to HealthyData and the schema service alike.
- **Smoke suite:** `DATABASE_CERTIFICATE_EXPECTED` is now true: HealthyData's `/health` must report `database.ssl` with `verify-full` and its client certificate, and every connection in `pg_stat_ssl` must show `CN=onedb`. A new step "PostgreSQL takes TCP only over TLS with the client certificate" reads `pg_hba_file_rules` (every line readable; every TCP line `hostssl … onedb … cert` or `hostnossl … reject`, for IPv4 and IPv6) and tries two logins as `onedb` with the password from PostgreSQL's own container, an address of `net-db`: without TLS (refused: `pg_hba.conf rejects connection`) and with `verify-full` but no certificate (refused: `connection requires a valid client certificate`).
- **Scripts:** `scripts/lib/healthydata-database.mjs` gains `HBA_RULES_QUERY`, `checkHbaRules`, `refusal` and `refusedTcpLogin`.
- **Tests:** `scripts/lib/healthydata-database.test.mjs`: per stack, no `DB_PASSWORD`, `PGPASSWORD` or `DB_SSL` left, and PostgreSQL's variables (`API_HOST_CIDR` equal to the `net-db` subnet of the same file, the role equal to `DB_USER` and `PGUSER`, `cert`, `trust`, no owner line yet); the Dockerfile copies the template and the executable init script; the template run with each stack's variables writes exactly the four lines (skipped where no `sh` is available, as on a Windows machine without one); `checkHbaRules` on the file as PostgreSQL 16 reads it, and its refusal of the image's default file, a password line, another role, an unreadable line, a missing `cert` line or IPv6 refusal; `refusal` recognises PostgreSQL's two refusals and nothing else.
- **Documentation:** `infra/docker/README.md` (the copied scripts with their `diff` commands, `pg_hba.conf` and its lines, the existing-volume rule, the one-time replacement on an existing volume with its undo, the inspection of `pg_hba_file_rules`), `docs/testing.md` (the services, the smoke steps), the plan (W5b as built), `docs/todo.md`.

No Archi source was ported.

## Validation

HealthyData `feat/db-mtls` at `5435395` (its pull request #37, phase 1b.1) for all stack work, through `WEBARCHI_HEALTHYDATA_REF=feat/db-mtls`, under the machine's smoke lock, on a clean smoke stack with W5a and this branch. Results against a branch say nothing about WebArchi's `main` (`docs/testing.md`); against HealthyData `main` this branch cannot run, as `main` presents no client certificate. W5a's own runs against HealthyData `main` and against `feat/db-mtls` are in its commit summary.

- `pnpm check`: green, 191 test files with 2,316 tests and the 10 performance tests; `scripts/lib/healthydata-database.test.mjs` has 23 tests now.
- Static: `docker compose config -q` of both compose files; the templates byte for byte equal to HealthyData `main` `b23f8a2` and `feat/db-mtls` `5435395`.
- **Start:** every service healthy; the schema service exited 0 without a password, with its certificate. HealthyData's environment holds `DB_HOST`, `DB_NAME`, `DB_PORT`, `DB_USER`, `DB_SSL_MODE=verify-full`, `DB_SSL_CA`, `DB_SSL_CERT`, `DB_SSL_KEY`, and no `DB_PASSWORD` or `DB_SSL`. It logs `PostgreSQL at postgres.webarchi-smoke.test:5432 over TLS (DB_SSL_MODE=verify-full), client certificate CN=onedb`, and its `/health` reports `database.ssl` `{ "mode": "verify-full", "serverCertificateNotAfter": …, "clientCertificateNotAfter": … }`.
- **PostgreSQL:** `pg_hba_file_rules` shows the four lines of the template (`local all all trust`, `hostssl {onedb} {onedb} 10.231.11.0/255.255.255.0 cert`, `hostnossl {all} {all} 0.0.0.0 reject` and `:: reject`), without errors; `pg_stat_ssl` shows HealthyData's connections from `10.231.11.3` over TLSv1.3 with `client_dn` `/CN=onedb`.
- `pnpm smoke:integration`: 104/104 passed, none skipped, among them "HealthyData verifies PostgreSQL and presents its client certificate" (`verify-full`, both certificates 24 hours), "PostgreSQL sees HealthyData's connections over TLS only" (`/CN=onedb` on each), and "PostgreSQL takes TCP only over TLS with the client certificate" (the rules above; without TLS: `pg_hba.conf rejects connection for host "10.231.11.2", user "onedb", database "onedb", no encryption`; with TLS and the password only: `connection requires a valid client certificate`). The contract step passed: HealthyData's phase 1b.1 does not change its OpenAPI document (13 paths).
- `pnpm test:gui`: 104 passed (19.2 minutes).
- **Renewal of HealthyData's database certificate under load:** with `log_connections` switched on (smoke stack only), a load of three requests every 100 ms (two reads of HealthyData with the scripts' credential, one `GET /api/models` of the app-api) ran for 690 s while `WEBARCHI_DB_CERT_DURATION=10m pnpm stack:test:up` recreated `healthydata-db-cert` alone. Its new certificate of ten minutes (serial `2770…0620`) made HealthyData log `New database connections use the renewed TLS files … the previous pool ends once its 0 running operation(s) are done`; six minutes later the sidecar logged `renewed certificate for onedb`, HealthyData moved to the renewed certificate (serial `1289…1858`) in the same way, and `/health` reported its new `clientCertificateNotAfter`. `pg_stat_ssl` showed every connection with the serial of the current certificate after each move. PostgreSQL logged every new connection as `connection authenticated: identity="CN=onedb" method=cert (/var/lib/postgresql/data/pg_hba.conf:5)`. The load: 11,742 requests to HealthyData and 5,871 to the app-api, all `200`, none failed, across both moves of the pool. The schema service, started again by that `up`, exited 0 with its certificate.
- `pnpm smoke:integration` after the renewal: 104/104 passed (the client certificate with 0.1 hours left, 6 connections with `/CN=onedb`).
- `pnpm healthydata:check`: the smoke stack ran `origin/feat/db-mtls` (`5435395`), the preview `origin/main` (`b23f8a2`); the smoke stack was taken down afterwards.
- Not done: the preview (left untouched; the rollout below needs HealthyData's merge first); the one-time replacement of `pg_hba.conf` on an existing volume ran on no stack (the smoke stack starts empty); its parts did run: `pg_hba_file_rules` reading the file on disk, and the two refused logins.

## Rollout (after HealthyData merges its phase 1b.1, with the user's approval)

Order: HealthyData's phase 1b.1 on its `main`; W5a merged and rolled out to the preview (the preview's HealthyData then runs 1b.1 with `verify-full`, its client certificate *and* the password, against the old `pg_hba.conf`); then the one-time replacement of the preview's `pg_hba.conf` below; then this branch merged and `pnpm stack:preview:update`. The other way round, the update would take the passwords away while the old `pg_hba.conf` still asks for one, and HealthyData and the schema service could not log in.

**CI and the smoke stack:** CI takes the smoke stack down after every run, so its next run initialises PostgreSQL with the new file. A local smoke stack that was not taken down since before this branch needs `pnpm stack:test:down` before `pnpm stack:test:up`.

**The preview**, from the repository root on the merged `main` (with this branch), *before* `pnpm stack:preview:update`, with nothing else running against the preview:

1. Preconditions: `git status` clean; `curl --cacert .cache/pki/preview/root_ca.crt https://localhost:3010/health` reports `database.ssl.mode` `verify-full`; `pg_stat_ssl` shows `/CN=onedb` for every connection of HealthyData:

   ```bash
   docker exec webarchi-preview-healthydata-postgres-1 psql -U onedb -d onedb -c 'SELECT a.usename, a.client_addr, s.ssl, s.version, s.client_dn FROM pg_stat_activity a JOIN pg_stat_ssl s USING (pid) WHERE a.client_addr IS NOT NULL'
   ```

2. Dataset fingerprint before (the command of W5a's commit summary, step 2) and `curl -s http://localhost:3200/api/models`.
3. The replacement of `infra/docker/README.md`, "Replacing `pg_hba.conf` on an existing volume", with `PG=webarchi-preview-healthydata-postgres-1`, `API_HOST_CIDR=10.231.12.0/24` and the host `postgres.webarchi-preview.test`: keep the old file as `pg_hba.conf.before-w5`; write the new one; check `pg_hba_file_rules` (four lines, no `error`) *before* `SELECT pg_reload_conf()`; reload; the two logins with the password are refused. Connections that are open keep running; HealthyData's new ones log in with its certificate (they show `/CN=onedb` in `pg_stat_ssl`).
4. `curl -s http://localhost:3200/api/health` (HealthyData `up`) and the fingerprint again: equal to step 2.
5. `pnpm stack:preview:update`: HealthyData and the schema service without passwords, PostgreSQL's new image (the init script does not run on the existing volume; the file of step 3 stays).
6. Fingerprint after: equal to step 2. Then `pnpm healthydata:check`, every container of `webarchi-preview` healthy, the schema service exited 0, `pg_stat_ssl` as in step 1, and the GUI on `5273` opens a model.
7. Once the preview has run a day (a renewal of HealthyData's client certificate included, visible in `docker logs webarchi-preview-healthydata-db-cert-1`), remove `pg_hba.conf.before-w5` from the data directory.

Way back: put `pg_hba.conf.before-w5` back and `SELECT pg_reload_conf()`; with this branch already rolled out, also check out W5a's `main` and `pnpm stack:preview:update`, which gives the passwords back.

## Known limitations and follow-up

- An existing data volume keeps its `pg_hba.conf`: the image runs init scripts only on an empty volume. The preview gets the file once by hand (above); a later change of the template reaches it the same way.
- W6 (HealthyData's phase 2): the roles `onedb_api` and `onedb_owner`, the owner line (`ADMIN_HOST_CIDR`, `PG_HBA_OWNER_USER`), the schema service's subject `onedb_owner`, and `POSTGRES_PASSWORD` from `.env`.
- The second half of W5 (WebArchi's clients present certificates to HealthyData, the certificate policy on the CA) follows HealthyData's later 1b steps.

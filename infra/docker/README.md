# Docker stacks

The two local stacks, `webarchi-preview` (`docker-compose.preview.yml`) and `webarchi-smoke` (`docker-compose.test.yml`), are started, updated and stopped only through `pnpm stack:*` (`scripts/stack.mjs`; `AGENTS.md`, development agreements §10). Ports, services and the smoke suite are described in [docs/testing.md](../../docs/testing.md); this file describes how the stacks are built, their PKI, and HealthyData's clients.

| File | Role |
| --- | --- |
| `docker-compose.preview.yml`, `docker-compose.test.yml` | The two stacks; they differ in names, ports, subnets, secrets and restart policies only |
| `healthydata.Dockerfile` | HealthyData, built from `.cache/healthydata` (`origin/main`) |
| `semantic-install.Dockerfile` | The one-shot installation of the semantic assets |
| `postgres.Dockerfile` | `postgres:16-alpine` with `pki/wait-for-files.sh`, `pki/pg-hba.sh` and the init script `pki/30-pg-hba.sh` |
| `cert-sidecar.Dockerfile` | `smallstep/step-cli` with `pki/issue-and-renew.sh` |
| `pki/issue-and-renew.sh`, `pki/wait-for-files.sh`, `pki/pg-hba.sh`, `pki/30-pg-hba.sh` | HealthyData's PKI scripts, copied unchanged (below) |

## PKI

HealthyData's authentication plan (ADR 0001, phase 0) requires a certificate authority in every environment that runs HealthyData. The stacks follow HealthyData's pattern, documented in HealthyData's `docs/operations/pki.md`, and WebArchi's plan ([docs/healthydata-authentication-plan.md](../../docs/healthydata-authentication-plan.md), workset W0). HealthyData serves its certificate from its phase 1: since W4 every caller reaches it at `https://` and verifies it against the stack's root, its health check included.

### The scripts, copied from HealthyData

`pki/issue-and-renew.sh` (the sidecar entrypoint) and `pki/wait-for-files.sh` (PostgreSQL's entrypoint wrapper) are HealthyData's `scripts/pki/` files, byte for byte. `wait-for-files.sh` is unchanged since HealthyData's phase 0 (`e4a964a`, pull request [SynArch-NL/HealthyData#32](https://github.com/SynArch-NL/HealthyData/pull/32)). `issue-and-renew.sh` is the version of HealthyData's phase 1b.1 (pull request #37, branch `feat/db-mtls`, commit `5435395`), copied in W5: a sidecar now removes only its own leftover staging folders (`/certs/.issue.<CERT_NAME>.*`) when it starts, because two sidecars share HealthyData's volume since W5 (`healthydata-api-cert` and `healthydata-db-cert`), and the earlier version removed the other's folder while it was issuing (`open /certs/.issue.XXXX/crt: no such file or directory`, then `dependency failed to start`). It works with HealthyData `main` alike, as the sidecars run it, not HealthyData; until #37 is merged, the comparison below with `origin/main` shows exactly that change. `pki/pg-hba.sh` (the `pg_hba.conf` template) and `pki/30-pg-hba.sh` (the init script that writes it, HealthyData's `docker/postgres/initdb/30-pg-hba.sh`) are copied the same way since W5, unchanged since `e4a964a` (HealthyData `main` at `b23f8a2` and `feat/db-mtls` at `5435395` have the same files). Do not edit the scripts here: when HealthyData changes them, copy them again and compare:

```bash
git -C .cache/healthydata show origin/main:scripts/pki/issue-and-renew.sh | diff - infra/docker/pki/issue-and-renew.sh
git -C .cache/healthydata show origin/main:scripts/pki/wait-for-files.sh | diff - infra/docker/pki/wait-for-files.sh
git -C .cache/healthydata show origin/main:scripts/pki/pg-hba.sh | diff - infra/docker/pki/pg-hba.sh
git -C .cache/healthydata show origin/main:docker/postgres/initdb/30-pg-hba.sh | diff - infra/docker/pki/30-pg-hba.sh
```

The scripts are baked into two small images instead of being bind-mounted as in HealthyData's own stack: a sidecar runs its script again on every restart, and a running stack must not depend on the branch that the working copy happens to have checked out. `.gitattributes` keeps them on LF line endings on Windows as well.

### Host groups and networks

Each stack is laid out as if its processes ran on separate hosts. A host group is a process and its certificate sidecars (HealthyData has two); its `*_certs` volume is mounted by nobody else, and it reaches another host group only over a network.

| Host group | Sidecar | Certificate subject, SANs | Used for |
| --- | --- | --- | --- |
| `ca` (+ the one-shot `ca-fingerprint`) | none | | the stack's step-ca |
| `healthydata-postgres` | `healthydata-postgres-cert` | `postgres.webarchi-<stack>.test`; that name and `healthydata-postgres` | PostgreSQL's server certificate (`ssl=on`) |
| `healthydata-schema` | `healthydata-schema-cert` | `onedb`; `onedb.webarchi-<stack>.test` | the root, for `PGSSLMODE=verify-full`; the client certificate of the role `onedb` (`PGSSLCERT`, `PGSSLKEY`, since W5), which the schema service logs in as until W6 makes it `onedb_owner` (below, "PostgreSQL") |
| `healthydata-api` | `healthydata-api-cert` | `healthydata.webarchi-<stack>.test`; that name, `healthydata-api`, `localhost` | the certificate and key of HealthyData's HTTPS listener (`TLS_CERT_FILE`, `TLS_KEY_FILE`, since W4), and the root for its health check and for PostgreSQL (`DB_SSL_CA`, W5) |
| | `healthydata-db-cert` (`CERT_NAME: db-client`, the same volume) | `onedb`; `onedb.webarchi-<stack>.test` | HealthyData's client certificate towards PostgreSQL (`DB_SSL_CERT`, `DB_SSL_KEY`, W5), with the CN of the role it logs in as: `onedb` until HealthyData's phase 2, `onedb_api` then (W6) |
| `semantic-install` | `semantic-install-cert` | `webarchi-installer` | the root (`NODE_EXTRA_CA_CERTS`); the client certificate from W5 |
| `app-api` | `app-api-cert` | `webarchi-app-api` | the root (`NODE_EXTRA_CA_CERTS`); the client certificate from W5 |
| `web` | none | | |

| Network | Members | Smoke | Preview |
| --- | --- | --- | --- |
| `net-ca` (internal) | `ca` and every sidecar | `10.231.13.0/24` | `10.231.14.0/24` |
| `net-db` (internal) | `healthydata-postgres`, `healthydata-schema`, `healthydata-api` | `10.231.11.0/24` | `10.231.12.0/24` |
| `net-api` | `healthydata-api`, `semantic-install`, `app-api` | `10.231.15.0/24` | `10.231.16.0/24` |
| `net-web` | `app-api`, `web` | `10.231.17.0/24` | `10.231.18.0/24` |

WebArchi uses `10.231.10.0/24` to `10.231.19.0/24`; HealthyData's development stack uses `10.231.1.0/24` and the OneDB-Scheduler `10.231.20.0/24` to `10.231.29.0/24`. `docker network inspect` shows what else a machine uses. The network aliases `ca.`, `postgres.` and `healthydata.webarchi-<stack>.test` stand for the DNS names of production; HealthyData's `DB_HOST`, the schema service's `PGHOST` and `HEALTHYDATA_API_BASE_URL` use them. The app-api and the web are not on `net-db` and cannot reach PostgreSQL. PostgreSQL and the CA publish no port.

What the stacks cannot mimic: NTP is the machine's; the PostgreSQL sidecar's SIGHUP through a shared PID namespace stands for `systemctl reload postgresql`; the internal networks stand for firewalls.

### The CA

`smallstep/step-ca:0.30.2`, with one JWK provisioner `webarchi`, initialised on an empty `ca_data` volume. Its provisioner password reaches the CA and the sidecars as the Compose secret `ca_provisioner_password`, from the variable `WEBARCHI_CA_PROVISIONER_PASSWORD` that `scripts/stack.mjs` sets (Compose refuses to start without it; an empty value would silently give no secret file).

| | Smoke | Preview |
| --- | --- | --- |
| CA volume | `ca_data`, removed by `pnpm stack:test:down` with the other volumes | `ca_data`, persistent; part of the preview's state, as the PostgreSQL volume is; removed only by `destroy` and `reset` |
| Provisioner password | fixed and not secret: `SMOKE_CA_PROVISIONER_PASSWORD` in `scripts/lib/pki.mjs` | generated once into `.cache/preview-ca-password` |
| Root fingerprint | handed on by `ca-fingerprint` | pinned in `.cache/preview-ca-fingerprint` at the CA's first start, and also handed on by `ca-fingerprint` |

The step-ca image prints the provisioner password once, in the first log of a new CA (`Your CA administrative password is: …`). Never paste the first log of the preview's CA anywhere. Keep `.cache/preview-ca-password` and `.cache/preview-ca-fingerprint` with the preview's volumes: without the password, the sidecars get no certificates from the preview's CA.

### Trust and the fingerprint

`pnpm stack:*:up` and `stack:preview:update` start the CA alone first, read its root (`docker compose exec ca cat /home/step/certs/root_ca.crt`), and compute its fingerprint, the SHA-256 of the DER form:

- the preview compares it with `.cache/preview-ca-fingerprint`, or pins it at the first start; a different root stops the update before anything else changes (the CA's volume was replaced, or another CA answers);
- the root and its fingerprint are exported to `.cache/pki/<preview|smoke>/root_ca.crt` and `root_ca.fingerprint`, for the scripts on this machine (W3 uses them).

Every sidecar then fetches the root over `net-ca` itself (`step ca bootstrap --fingerprint`) and checks it against `CA_FINGERPRINT_FILE` (from `ca-fingerprint`, which reads the CA's volume and hands on nothing but the fingerprint) and, in the preview, against `CA_FINGERPRINT` (the pin). When both are set and differ, the sidecar stops. No volume carries a root certificate or a key between host groups.

To compute a fingerprint by hand:

```bash
openssl x509 -in .cache/pki/smoke/root_ca.crt -outform der | sha256sum
docker compose -p webarchi-smoke -f infra/docker/docker-compose.test.yml exec -T ca step certificate fingerprint certs/root_ca.crt
```

`pnpm stack:test:down`, `stack:preview:destroy` and `stack:preview:reset` forget the CA with its volume: they remove `.cache/pki/<stack>/` and, for the preview, the pin. The preview's password stays and initialises the next CA.

### The sidecars

`scripts/pki/issue-and-renew.sh` of HealthyData, on `smallstep/step-cli:0.31.0`, as `root`, with `restart: unless-stopped`. On every start it bootstraps trust, issues a new certificate with the provisioner password (an earlier one may have expired while the stack was stopped), and renews it with `step ca renew --daemon` at two thirds of its 24-hour lifetime. When the certificate has expired anyway (the CA was unreachable for more than a third of its lifetime), the sidecar exits and its restart issues a new one. Its health check (`issue-and-renew.sh health`) passes once this run has issued and while the certificate verifies against the root; the process of the host group waits for it (`depends_on: service_healthy`).

The files in each `*_certs` volume: `tls.crt` (leaf and intermediate), `tls.key` (mode `0600`) and `root_ca.crt`; HealthyData's volume also holds `db-client.crt` and `db-client.key` of its second sidecar, `healthydata-db-cert` (`CERT_NAME: db-client`), which writes the same `root_ca.crt`. `CERT_OWNER` gives them to the user of the process: `70:70` for PostgreSQL, `1000:1000` for the `node` user of the app-api and the installer; HealthyData and the schema service run as `root`.

A client certificate towards PostgreSQL carries the role it logs in as as its CN, and an explicit DNS SAN `onedb.webarchi-<stack>.test`: a role name is no DNS name (`onedb_api` has an underscore), and a certificate policy on the CA (W5, the second half) allows names, not roles.

### PostgreSQL

- `ssl=on` with the sidecar's files and `ssl_min_protocol_version=TLSv1.2`; `ssl_ca_file` is the root that verifies client certificates from W5.
- The sidecar joins PostgreSQL's PID namespace (`pid: "service:healthydata-postgres"`) to reload it with SIGHUP (`RELOAD_PROCESS: postgres`) after each renewal. Compose therefore starts PostgreSQL before its sidecar, so PostgreSQL waits for the files with `wait-for-files.sh` instead of `depends_on`.
- `init: true`: Docker's init is PID 1 of the shared namespace and reaps the processes the sidecar leaves behind. Without it, PostgreSQL as PID 1 would take their death on a sidecar stop for a crashed backend and restart every connection.
- In the preview, `restart: unless-stopped`, like every other long-running service there: after a crash or a restart of Docker, PostgreSQL comes back, and its sidecar, which dies with the PID namespace, restarts and joins the new one. Checked by killing the postmaster in a stack with the same layout: both containers came back, the sidecar issued a certificate and reloaded PostgreSQL. The smoke stack keeps no restart policy on PostgreSQL.
- `pg_hba.conf` (W5) is HealthyData's template `pki/pg-hba.sh`, written by the init script `30-pg-hba.sh` from the variables of the compose file: `API_HOST_CIDR` is the `net-db` subnet, `PG_HBA_API_USER: onedb`, `PG_HBA_API_METHOD: cert`, `PG_HBA_LOCAL_METHOD: trust`. The file then reads:

  ```text
  local     all             all                                     trust
  hostssl   onedb           onedb           10.231.11.0/24          cert
  hostnossl all             all             0.0.0.0/0               reject
  hostnossl all             all             ::/0                    reject
  ```

  Over TCP, PostgreSQL takes only the role `onedb` from `net-db`, only over TLS, and only with a client certificate that chains to `ssl_ca_file` and whose CN is `onedb`; it refuses a connection without TLS even when the client would accept one, and it never asks for a password. Inside the container, the local socket trusts, for `docker exec … psql` (the equivalent of a shell on the database host; nobody else reaches the socket). `POSTGRES_PASSWORD` stays for the image's initialisation; no TCP connection uses it.
- **An existing volume keeps its `pg_hba.conf`**: the image runs its init scripts only on an empty data directory. The smoke stack starts empty after every `pnpm stack:test:down` (CI always does); a smoke stack that was not taken down since before W5 needs `pnpm stack:test:down` first. The preview got the file once, by the conservative replacement below ("Replacing `pg_hba.conf` on an existing volume").
- HealthyData gets `DB_SSL_MODE=verify-full` with `DB_SSL_CA`, `DB_SSL_CERT` and `DB_SSL_KEY`, and no password (W5, HealthyData's phase 1b.1): it verifies PostgreSQL's certificate against its host group's root and by `DB_HOST` (node-postgres verifies against `DB_HOST`, which is why `DB_HOST` is the certificate's name; `DB_SSL_SERVERNAME` is for an IP address only), logs in with its client certificate, and moves its connections to a renewed one; its `/health` reports `database.ssl`. Under `NODE_ENV=production`, which WebArchi's image sets, HealthyData refuses `disable` and `require`, `DB_SSL=true` alone included; the stacks set neither `DB_SSL` nor `DB_PASSWORD` since W5b.
- The schema service verifies (`PGSSLMODE=verify-full`) and logs in with the client certificate of its own sidecar (`PGSSLCERT`, `PGSSLKEY`), with the CN `onedb`, the role it logs in as, and no password. It uses the role of HealthyData until HealthyData's phase 2: both connect from `net-db` as `onedb`, and the one `cert` line of `pg_hba.conf` applies to both; the schema service's own sidecar issues its certificate, so that no key leaves a host group. W6 changes its CN to `onedb_owner`, with an owner line in `pg_hba.conf` (`ADMIN_HOST_CIDR`, `PG_HBA_OWNER_USER`).

#### Replacing `pg_hba.conf` on an existing volume

For a volume that was initialised before W5 (the preview). It changes no data and can be undone; every step but the first two only reads until `pg_reload_conf()`, and a connection already open is not affected by the reload (PostgreSQL applies `pg_hba.conf` when a connection starts). It needs a HealthyData that already presents its client certificate (`/health` reports `database.ssl.mode = verify-full`, and `pg_stat_ssl` shows `CN=onedb` for each of its connections), that is HealthyData's phase 1b.1 with the variables of W5a, *before* the stack is updated to W5b, which removes the passwords. For the preview, replace `smoke` by `preview` and the subnet by `10.231.12.0/24`; the commit summary of W5b has the rollout with the dataset fingerprint.

```bash
PG=webarchi-smoke-healthydata-postgres-1
# 1. Keep the current file, next to it in the data directory.
docker exec "$PG" sh -c 'cp -p "$PGDATA/pg_hba.conf" "$PGDATA/pg_hba.conf.before-w5"'
# 2. Write the new one from the template of this checkout, with the stack's values.
API_HOST_CIDR=10.231.11.0/24 PG_HBA_API_USER=onedb PG_HBA_API_METHOD=cert PG_HBA_LOCAL_METHOD=trust \
  sh infra/docker/pki/pg-hba.sh \
  | docker exec -i "$PG" sh -c 'cat > "$PGDATA/pg_hba.conf.new" && chown postgres:postgres "$PGDATA/pg_hba.conf.new" && chmod 0600 "$PGDATA/pg_hba.conf.new" && mv "$PGDATA/pg_hba.conf.new" "$PGDATA/pg_hba.conf"'
# 3. Before the reload: PostgreSQL parses the file on disk; no line may have an error.
docker exec "$PG" psql -U onedb -d onedb -c 'SELECT line_number, type, database, user_name, address, netmask, auth_method, error FROM pg_hba_file_rules'
# 4. Activate it.
docker exec "$PG" psql -U onedb -d onedb -c 'SELECT pg_reload_conf()'
# 5. Check: a login without TLS and one with TLS and the password but no certificate are refused;
#    HealthyData keeps working, and its new connections show CN=onedb in pg_stat_ssl.
docker exec "$PG" sh -c 'PGPASSWORD="$POSTGRES_PASSWORD" psql "host=postgres.webarchi-smoke.test dbname=onedb user=onedb sslmode=disable" -c "SELECT 1"'
docker exec "$PG" sh -c 'PGPASSWORD="$POSTGRES_PASSWORD" psql "host=postgres.webarchi-smoke.test dbname=onedb user=onedb sslmode=verify-full sslrootcert=/certs/root_ca.crt" -c "SELECT 1"'
```

If step 3 shows an error, put the old file back (`mv "$PGDATA/pg_hba.conf.before-w5" "$PGDATA/pg_hba.conf"`) before any reload; nothing has changed then. To undo after step 4: the same `mv`, then `SELECT pg_reload_conf()` again.

### Inspecting

These commands only read. `docker compose` needs the variables that `scripts/stack.mjs` sets, so they address the containers directly; for the preview, replace `webarchi-smoke` by `webarchi-preview` in the container and host names.

```bash
docker ps --filter label=com.docker.compose.project=webarchi-smoke --format '{{.Names}}\t{{.Status}}'
docker exec webarchi-smoke-healthydata-api-cert-1 step certificate inspect /certs/tls.crt --short
docker exec webarchi-smoke-healthydata-postgres-cert-1 step certificate inspect /certs/tls.crt --short
docker exec webarchi-smoke-healthydata-db-cert-1 step certificate inspect /certs/db-client.crt --short
docker logs webarchi-smoke-healthydata-postgres-cert-1     # issue, renewal and reload lines
docker exec webarchi-smoke-healthydata-postgres-1 psql -U onedb -d onedb \
  -c 'SELECT a.usename, a.client_addr, s.ssl, s.version, s.client_dn FROM pg_stat_activity a JOIN pg_stat_ssl s USING (pid) WHERE a.client_addr IS NOT NULL'
docker exec webarchi-smoke-healthydata-postgres-1 psql -U onedb -d onedb \
  -c 'SELECT line_number, type, database, user_name, address, auth_method, error FROM pg_hba_file_rules'
# PostgreSQL's certificate verified by name, from inside the database host group: psql verifies it
# (verify-full), and PostgreSQL then refuses the login, "connection requires a valid client
# certificate", as this host group has none (W5); a wrong name or root fails before that.
docker exec webarchi-smoke-healthydata-postgres-1 sh -c 'PGPASSWORD="$POSTGRES_PASSWORD" psql \
  "host=postgres.webarchi-smoke.test dbname=onedb user=onedb sslmode=verify-full sslrootcert=/certs/root_ca.crt" -c "SELECT 1"'
# HealthyData's certificate against the exported root (leaf and intermediate in one file):
docker exec webarchi-smoke-healthydata-api-cert-1 cat /certs/tls.crt > /tmp/healthydata.crt
openssl verify -CAfile .cache/pki/smoke/root_ca.crt -untrusted /tmp/healthydata.crt /tmp/healthydata.crt
```

### Testing renewal (smoke stack only)

`WEBARCHI_CERT_DURATION=10m pnpm stack:test:up` gives the smoke stack's sidecars certificates of ten minutes. After about six and a half minutes each sidecar logs `renewed certificate`, and PostgreSQL logs `received SIGHUP, reloading configuration files`; new connections get the new certificate while existing ones continue. Run `pnpm stack:test:up` without the variable to return to 24 hours. The preview has no such variable.

`WEBARCHI_DB_CERT_DURATION=10m` shortens HealthyData's database client certificate alone (`healthydata-db-cert`; it takes precedence over `WEBARCHI_CERT_DURATION`). From its phase 1b.1, HealthyData notices the renewed `db-client.crt` and moves its pool to it; `pg_stat_ssl` then shows its new connections, and `/health` the new `database.ssl.clientCertificateNotAfter`.

## HealthyData's clients

HealthyData (from its phase 1) authenticates every caller by a client credential and refuses to start without clients; WebArchi's HealthyData image runs with `NODE_ENV=production`, so its development switch `AUTH_DISABLED` is not available ([ADR-0015](../../docs/adr/0015-access-to-healthydata.md), plan W2). Both stacks therefore configure the clients. There is no mutation token: neither stack configured HealthyData's `TRIPLE_MUTATION_TOKEN` since W4, and HealthyData removed it with its pull request #35 (it refuses to start when the variable is set); every caller writes with its credential.

| Client | Caller | Scopes | Variables of the caller |
| --- | --- | --- | --- |
| `webarchi-app-api` | `app-api` | `triples:read`, `triples:write`, `triples:transaction`, `validation:read` | `HEALTHYDATA_CLIENT_ID`, `HEALTHYDATA_CLIENT_SECRET` |
| `webarchi-installer` | `semantic-install` | all six | `HEALTHYDATA_INSTALL_CLIENT_ID`, `HEALTHYDATA_INSTALL_CLIENT_SECRET` |
| `webarchi-smoke` | the test scripts on the host | all six | `WEBARCHI_SMOKE_HEALTHYDATA_CLIENT_ID`, `WEBARCHI_SMOKE_HEALTHYDATA_CLIENT_SECRET` (default: the smoke stack's) |

HealthyData gets `AUTH_CLIENTS`, a JSON array of `{ "id", "scopes", "secretHashes" }` with the lowercase hex SHA-256 of each secret (`scripts/lib/healthydata-clients.mjs`), and `TLS_MODE: required` next to `TLS_CERT_FILE` and `TLS_KEY_FILE`; `required` is HealthyData's default, and `off` is refused under `NODE_ENV=production`.

| | Smoke | Preview |
| --- | --- | --- |
| Secrets | fixed and not secret: `SMOKE_CLIENT_SECRETS` in `scripts/lib/healthydata-clients.mjs`, listed in `docs/testing.md` | generated once (32 random bytes, base64url) into `.cache/preview-healthydata-clients.json`, mode `0600` |
| `AUTH_CLIENTS` | in the compose file, with the hashes | `WEBARCHI_AUTH_CLIENTS`, set by `scripts/stack.mjs` |
| The callers' secrets | in the compose file (app-api and installer) | `WEBARCHI_APP_API_CLIENT_SECRET` and `WEBARCHI_INSTALLER_CLIENT_SECRET`, set by `scripts/stack.mjs` |

A unit test (`scripts/lib/healthydata-clients.test.mjs`) keeps the smoke compose file, the fixed secrets and their hashes in step. Keep `.cache/preview-healthydata-clients.json` with the preview's volumes, outside Git; it holds secrets, not hashes. A damaged file stops the update with a message that does not show its content; removing it makes the next update generate new secrets for every client and hand them on.

**Rotation (preview):** `pnpm stack:preview:rotate-client <client-id>` adds a new secret next to the old one, runs the usual update (HealthyData accepts both hashes, the caller gets the new secret), then removes the old secret and recreates HealthyData alone with the new hash. The scripts on the host (`webarchi-smoke`) keep sending the oldest secret of the file, which HealthyData accepts at every step, and send the new one only once the rotation has retired the old: if the update fails before HealthyData is recreated, they are not refused. HealthyData takes at most four hashes per client; an interrupted rotation leaves two, and the next rotation finishes with one.

To see what HealthyData was given (hashes only, no secrets):

```bash
docker exec webarchi-smoke-healthydata-api-1 printenv AUTH_CLIENTS TLS_MODE
```

What HealthyData reports that it enforces, verified against the exported root (`/health` is public):

```bash
curl --cacert .cache/pki/smoke/root_ca.crt https://localhost:3011/health
```

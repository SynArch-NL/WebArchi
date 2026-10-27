# Docker stacks

The two local stacks, `webarchi-preview` (`docker-compose.preview.yml`) and `webarchi-smoke` (`docker-compose.test.yml`), are started, updated and stopped only through `pnpm stack:*` (`scripts/stack.mjs`; `AGENTS.md`, development agreements §10). Ports, services and the smoke suite are described in [docs/testing.md](../../docs/testing.md); this file describes how the stacks are built, their PKI, and HealthyData's clients.

| File | Role |
| --- | --- |
| `docker-compose.preview.yml`, `docker-compose.test.yml` | The two stacks; they differ in names, ports, subnets, secrets and restart policies only |
| `healthydata.Dockerfile` | HealthyData, built from `.cache/healthydata` (`origin/main`) |
| `semantic-install.Dockerfile` | The one-shot installation of the semantic assets |
| `postgres.Dockerfile` | `postgres:16-alpine` with `pki/wait-for-files.sh`, `pki/pg-hba.sh` and the init script `pki/30-pg-hba.sh` |
| `cert-sidecar.Dockerfile` | `smallstep/step-cli` with `pki/issue-and-renew.sh` |
| `ca.Dockerfile` | `smallstep/step-ca` with `pki/ca-entrypoint.sh` (W5c) |
| `pki/issue-and-renew.sh`, `pki/wait-for-files.sh`, `pki/pg-hba.sh`, `pki/30-pg-hba.sh`, `pki/ca-entrypoint.sh` | HealthyData's PKI scripts, copied unchanged (below) |

## PKI

HealthyData's authentication plan (ADR 0001, phase 0) requires a certificate authority in every environment that runs HealthyData. The stacks follow HealthyData's pattern, documented in HealthyData's `docs/operations/pki.md`, and WebArchi's plan ([docs/healthydata-authentication-plan.md](../../docs/healthydata-authentication-plan.md), workset W0). HealthyData serves its certificate from its phase 1: since W4 every caller reaches it at `https://` and verifies it against the stack's root, its health check included.

### The scripts, copied from HealthyData

`pki/issue-and-renew.sh` (the sidecar entrypoint) and `pki/wait-for-files.sh` (PostgreSQL's entrypoint wrapper) are HealthyData's `scripts/pki/` files, byte for byte. `wait-for-files.sh` is unchanged since HealthyData's phase 0 (`e4a964a`, pull request [SynArch-NL/HealthyData#32](https://github.com/SynArch-NL/HealthyData/pull/32)). `issue-and-renew.sh` is the version of HealthyData's phase 1b.1 (pull request #37, branch `feat/db-mtls`, commit `5435395`), copied in W5: a sidecar now removes only its own leftover staging folders (`/certs/.issue.<CERT_NAME>.*`) when it starts, because two sidecars share HealthyData's volume since W5 (`healthydata-api-cert` and `healthydata-db-cert`), and the earlier version removed the other's folder while it was issuing (`open /certs/.issue.XXXX/crt: no such file or directory`, then `dependency failed to start`). It works with HealthyData `main` alike, as the sidecars run it, not HealthyData; until #37 is merged, the comparison below with `origin/main` shows exactly that change. `pki/pg-hba.sh` (the `pg_hba.conf` template) and `pki/30-pg-hba.sh` (the init script that writes it, HealthyData's `docker/postgres/initdb/30-pg-hba.sh`) are copied the same way since W5, unchanged since `e4a964a` (HealthyData `main` at `b23f8a2` and `feat/db-mtls` at `5435395` have the same files). `pki/ca-entrypoint.sh` (the CA's entrypoint, which writes the certificate policy) is HealthyData's `scripts/pki/ca-entrypoint.sh` of its phase 1b.2 (pull request #39, branch `feat/client-certificates`, commit `4e19c1b`), copied in W5c; until #39 is merged, `origin/main` has no such file, and the comparison below shows it missing. It runs on the CA, not in HealthyData, so it works with HealthyData `main` alike. Do not edit the scripts here: when HealthyData changes them, copy them again and compare:

```bash
git -C .cache/healthydata show origin/main:scripts/pki/issue-and-renew.sh | diff - infra/docker/pki/issue-and-renew.sh
git -C .cache/healthydata show origin/main:scripts/pki/wait-for-files.sh | diff - infra/docker/pki/wait-for-files.sh
git -C .cache/healthydata show origin/main:scripts/pki/pg-hba.sh | diff - infra/docker/pki/pg-hba.sh
git -C .cache/healthydata show origin/main:docker/postgres/initdb/30-pg-hba.sh | diff - infra/docker/pki/30-pg-hba.sh
git -C .cache/healthydata show origin/main:scripts/pki/ca-entrypoint.sh | diff - infra/docker/pki/ca-entrypoint.sh
```

The scripts are baked into three small images instead of being bind-mounted as in HealthyData's own stack: a sidecar runs its script again on every restart, and a running stack must not depend on the branch that the working copy happens to have checked out. `.gitattributes` keeps them on LF line endings on Windows as well.

### Host groups and networks

Each stack is laid out as if its processes ran on separate hosts. A host group is a process and its certificate sidecars (HealthyData has two); its `*_certs` volume is mounted by nobody else, and it reaches another host group only over a network.

| Host group | Sidecar | Certificate subject, SANs | Used for |
| --- | --- | --- | --- |
| `ca` (+ the one-shot `ca-fingerprint`) | none | | the stack's step-ca |
| `healthydata-postgres` | `healthydata-postgres-cert` | `postgres.webarchi-<stack>.test`; that name and `healthydata-postgres` | PostgreSQL's server certificate (`ssl=on`) |
| `healthydata-schema` | `healthydata-schema-cert` | `onedb`; `onedb.webarchi-<stack>.test` | the root, for `PGSSLMODE=verify-full`; the client certificate of the role `onedb` (`PGSSLCERT`, `PGSSLKEY`, since W5), which the schema service logs in as until W6 makes it `onedb_owner` (below, "PostgreSQL") |
| `healthydata-api` | `healthydata-api-cert` | `healthydata.webarchi-<stack>.test`; that name, `healthydata-api`, `localhost` | the certificate and key of HealthyData's HTTPS listener (`TLS_CERT_FILE`, `TLS_KEY_FILE`, since W4), and the root for its health check and for PostgreSQL (`DB_SSL_CA`, W5) |
| | `healthydata-db-cert` (`CERT_NAME: db-client`, the same volume) | `onedb`; `onedb.webarchi-<stack>.test` | HealthyData's client certificate towards PostgreSQL (`DB_SSL_CERT`, `DB_SSL_KEY`, W5), with the CN of the role it logs in as: `onedb` until HealthyData's phase 2, `onedb_api` then (W6) |
| `semantic-install` | `semantic-install-cert` | `webarchi-installer`; `webarchi-installer.webarchi-<stack>.test` | the root (`NODE_EXTRA_CA_CERTS`); the installer's client certificate towards HealthyData (`HEALTHYDATA_INSTALL_CLIENT_CERT_FILE`, `HEALTHYDATA_INSTALL_CLIENT_KEY_FILE`, since W5c) |
| `app-api` | `app-api-cert` | `webarchi-app-api`; `webarchi-app-api.webarchi-<stack>.test` | the root (`NODE_EXTRA_CA_CERTS`); the app-api's client certificate towards HealthyData (`HEALTHYDATA_CLIENT_CERT_FILE`, `HEALTHYDATA_CLIENT_KEY_FILE`, since W5c) |
| the test scripts on this machine | `smoke-cert` | `webarchi-smoke`; `webarchi-smoke.webarchi-<stack>.test` | the test scripts' client certificate (W5c), which `scripts/stack.mjs` copies out to `.cache/pki/<smoke\|preview>/webarchi-smoke.crt` and `.key` |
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

`smallstep/step-ca:0.30.2` with HealthyData's `ca-entrypoint.sh` (`ca.Dockerfile`, since W5c), with one JWK provisioner `webarchi`, initialised on an empty `ca_data` volume. Its provisioner password reaches the CA and the sidecars as the Compose secret `ca_provisioner_password`, from the variable `WEBARCHI_CA_PROVISIONER_PASSWORD` that `scripts/stack.mjs` sets (Compose refuses to start without it; an empty value would silently give no secret file).

| | Smoke | Preview |
| --- | --- | --- |
| CA volume | `ca_data`, removed by `pnpm stack:test:down` with the other volumes | `ca_data`, persistent; part of the preview's state, as the PostgreSQL volume is; removed only by `destroy` and `reset` |
| Provisioner password | fixed and not secret: `SMOKE_CA_PROVISIONER_PASSWORD` in `scripts/lib/pki.mjs` | generated once into `.cache/preview-ca-password` |
| Root fingerprint | handed on by `ca-fingerprint` | pinned in `.cache/preview-ca-fingerprint` at the CA's first start, and also handed on by `ca-fingerprint` |

The step-ca image prints the provisioner password once, in the first log of a new CA (`Your CA administrative password is: …`). Never paste the first log of the preview's CA anywhere. Keep `.cache/preview-ca-password` and `.cache/preview-ca-fingerprint` with the preview's volumes: without the password, the sidecars get no certificates from the preview's CA.

### The certificate policy (W5c)

A CA without a policy issues any name to anyone who has the provisioner password, and from HealthyData's phase 1b.2 a certificate's CN is a client's identity. Each stack's CA therefore has an X.509 policy that allows exactly the names of that stack (HealthyData's `docs/operations/pki.md`, "Certificate policy"; a self-hosted step-ca has policies on the authority level only). `ca-entrypoint.sh` runs the image's own initialisation (only on an empty volume), then writes `authority.policy` into `config/ca.json` from `CA_POLICY_ALLOW_CN` and `CA_POLICY_ALLOW_DNS` of the `ca` service, then starts step-ca, on every start of the CA. The lists hold every CN and every DNS SAN that the stack's sidecars request, and nothing else:

| | Names (smoke: `webarchi-smoke.test`, preview: `webarchi-preview.test`) |
| --- | --- |
| `CA_POLICY_ALLOW_CN` | `postgres.webarchi-<stack>.test`, `onedb`, `healthydata.webarchi-<stack>.test`, `webarchi-installer`, `webarchi-app-api`, `webarchi-smoke` |
| `CA_POLICY_ALLOW_DNS` | `postgres.webarchi-<stack>.test`, `healthydata-postgres`, `onedb.webarchi-<stack>.test`, `healthydata.webarchi-<stack>.test`, `healthydata-api`, `localhost`, and `<client id>.webarchi-<stack>.test` for the three clients |

- **A missing name breaks the stack:** the CA refuses that sidecar (`The request was forbidden by the certificate authority: … not allowed`), the sidecar exits and restarts, and its process waits for it. `scripts/lib/ca-policy.test.mjs` therefore compares the lists with the sidecars' `CERT_SUBJECT` and `CERT_SANS` in both compose files (a sidecar without `CERT_SANS` gets its subject as its SAN), both ways. Add a sidecar or a name to the lists in the same change.
- **No bare client ID.** A client ID such as `webarchi-app-api` is a valid DNS name, and a certificate without `CERT_SANS` would carry it as its SAN; the policy would then have to allow a bare single label. Every client certificate (the three clients' and the database role's) carries an explicit SAN in the stack's domain instead, `<id>.webarchi-<stack>.test` (a role's underscore becomes a hyphen, as `onedb-owner` in W6), as HealthyData advises. The only single labels in the DNS list are the server certificates' service names (`healthydata-postgres`, `healthydata-api`) and `localhost`, which the scripts on this machine use.
- **What the policy does not do:** it binds no name to a host group. Every sidecar holds the stack's one provisioner password, and the policy is the CA's, not a provisioner's, so a holder of the password in one host group can still request a certificate for another client of the same stack (from the app-api's host group, one for `webarchi-installer` with its SAN), which HealthyData would take as that client's. The policy keeps out every name that is not the stack's: another stack's or environment's clients, a bare client ID, a name made up. Binding each host group to its own name needs a provisioner per client with its own password and a template that fixes the certificate's subject and SANs (a self-hosted step-ca has no policy per provisioner); that is a change of HealthyData's PKI pattern first (`docs/healthydata-authentication-plan.md`, W5), and until then the password stays the secret that protects the client identities in a stack.
- **Renewals** of allowed certificates continue; a certificate that the policy no longer allows cannot be renewed, and its sidecar must be recreated with an allowed name.
- The smoke suite asks the smoke CA, from inside `smoke-cert`, for each list on its own: a CN that names no caller (`webarchi-intruder`) with a SAN the DNS list allows, which only the CN list can refuse (`cn name "webarchi-intruder" not allowed`), and `webarchi-smoke` without a SAN (the bare label as its SAN), which only the DNS list can refuse (`dns name "webarchi-smoke" not allowed`).
- A changed list takes effect when the `ca` container is recreated, which `pnpm stack:*:up` and `stack:preview:update` do when its environment changed. **With both lists empty, the entrypoint leaves `ca.json` as it is**, policy included: removing the variables, or going back to the plain step-ca image, does not remove a policy that was written before, and a restart of a CA that still has the lists writes it again. To remove it from a persistent CA (the preview, as the rollback of W5c), edit `ca.json` in the running CA and let step-ca reload it with SIGHUP, which does not run the entrypoint again; then update to a compose file without the lists before the CA is recreated or restarted:

  ```bash
  CA=webarchi-preview-ca-1
  docker exec "$CA" sh -c 'cp -p config/ca.json config/ca.json.with-policy && jq "del(.authority.policy)" config/ca.json > config/ca.json.tmp && mv config/ca.json.tmp config/ca.json'
  docker exec "$CA" jq -c '.authority.policy // "none"' config/ca.json   # "none"
  docker kill --signal HUP "$CA"   # step-ca is PID 1 and reloads ca.json
  ```

  The policy must be gone before a sidecar asks for a name outside it: the sidecars of a WebArchi from before W5c request bare client IDs as SANs (`webarchi-app-api`), which the policy refuses. To read the policy the CA runs with: `docker exec webarchi-smoke-ca-1 jq -c .authority.policy config/ca.json`.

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

The files in each `*_certs` volume: `tls.crt` (leaf and intermediate), `tls.key` (mode `0600`) and `root_ca.crt` (for the app-api and the installer, `tls.crt` is their client certificate towards HealthyData since W5c); HealthyData's volume also holds `db-client.crt` and `db-client.key` of its second sidecar, `healthydata-db-cert` (`CERT_NAME: db-client`), which writes the same `root_ca.crt`. `CERT_OWNER` gives them to the user of the process: `70:70` for PostgreSQL, `1000:1000` for the `node` user of the app-api and the installer; HealthyData and the schema service run as `root`.

A client certificate towards PostgreSQL carries the role it logs in as as its CN, and an explicit DNS SAN `onedb.webarchi-<stack>.test`: a role name is no DNS name (`onedb_api` has an underscore), and the CA's certificate policy (above) allows names, not roles. A client certificate towards HealthyData carries the client ID as its CN, and `<id>.webarchi-<stack>.test` as its SAN.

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

HealthyData (from its phase 1) authenticates every caller and refuses to start without clients; WebArchi's HealthyData image runs with `NODE_ENV=production`, so its development switch `AUTH_DISABLED` is not available ([ADR-0015](../../docs/adr/0015-access-to-healthydata.md), plan W2). Both stacks therefore configure the clients. Since W5d a caller authenticates by its client certificate alone (`TLS_CLIENT_CERT: required`): no caller has a secret, and none sends an `Authorization` header. There is no mutation token either: HealthyData removed `TRIPLE_MUTATION_TOKEN` with its pull request #35.

| Client | Caller | Scopes | Variables of the caller |
| --- | --- | --- | --- |
| `webarchi-app-api` | `app-api` | `triples:read`, `triples:write`, `triples:transaction`, `validation:read` | `HEALTHYDATA_CLIENT_CERT_FILE`, `HEALTHYDATA_CLIENT_KEY_FILE` |
| `webarchi-installer` | `semantic-install` | all six | `HEALTHYDATA_INSTALL_CLIENT_CERT_FILE`, `HEALTHYDATA_INSTALL_CLIENT_KEY_FILE` |
| `webarchi-smoke` | the test scripts on the host | all six | `WEBARCHI_SMOKE_CLIENT_CERT_FILE`, `WEBARCHI_SMOKE_CLIENT_KEY_FILE` (default: the copy `.cache/pki/<smoke\|preview>/webarchi-smoke.crt` and `.key`, kept current) |

HealthyData gets `AUTH_CLIENTS`, a JSON array of `{ "id", "scopes", "certificateSubject" }` in which the CN of the client's certificate is its ID (`authClients()` of `scripts/lib/healthydata-clients.mjs`). It holds nothing secret since W5d, so both compose files carry it as a fixed value, which `scripts/lib/healthydata-clients.test.mjs` keeps equal to `authClients()`; until W5c it held the `secretHashes` of the bearer secrets, and the preview's came from `scripts/stack.mjs`. Next to it: `TLS_MODE: required` with `TLS_CERT_FILE` and `TLS_KEY_FILE` (`required` is HealthyData's default, and `off` is refused under `NODE_ENV=production`).

The removed variables: the app-api refuses to start while `HEALTHYDATA_CLIENT_ID` or `HEALTHYDATA_CLIENT_SECRET` is set, the installer while `HEALTHYDATA_INSTALL_CLIENT_ID` or `HEALTHYDATA_INSTALL_CLIENT_SECRET` is, naming the variable and never its value; the scripts read `WEBARCHI_SMOKE_HEALTHYDATA_CLIENT_ID` and `_SECRET` no more. `pnpm stack:preview:rotate-client` is gone; a certificate is renewed by its sidecar every 16 hours.

### Client certificates (W5c, required since W5d)

From HealthyData's phase 1b.2 (its pull request #39), a caller authenticates with a client certificate of the stack's CA whose CN is the `certificateSubject` of its client. Both stacks give HealthyData `TLS_CLIENT_CERT: required` (W5d; `optional` in W5c) and `TLS_CLIENT_CA_FILE: /certs/root_ca.crt` (the root its sidecar bootstrapped, which also verifies PostgreSQL):

- a verified, current certificate authenticates its client (`credential: certificate` in HealthyData's `Audit` line); a certificate of a CN that names no client answers `401`;
- a bearer credential sent beside the certificate must name the same client, or HealthyData answers `401` (`conflicting-credentials`); its secret is not checked;
- a call without a certificate, or with one that did not verify (another CA, expired), answers `401` whatever `Authorization` header it carries (`certificate-required`, `certificate-not-verified`, `certificate-expired` in HealthyData's `refused` warning). Under `optional` (W5c) it went on with the bearer credential instead, and since HealthyData #44 a certificate that the bearer credential stood in for gives a `certificate-ignored` warning, once per connection;
- `/health` and the OpenAPI documents stay public, and `/health` reports `tls.clientCertificates`.

Every caller presents its sidecar's certificate: `createHealthyDataApi` of `packages/healthydata-client` takes `clientCertificate: { certFile, keyFile, caFile? }` and passes Node's `fetch` an undici `Agent` with the certificate and key as its `dispatcher`; before a call, at most once a second, it compares the files' inode, size and time with the loaded ones, and on a change (the sidecar renews the certificate after 16 of its 24 hours, and issues a new one at every start) the next call gets a new `Agent`, so new connections present the new certificate, while the old `Agent` ends when its calls are done. While the new key and the new certificate do not match yet (the sidecar moves the key first), it keeps the previous one; a failure to load that persists is reported once per kind, which the app-api logs as `HealthyData client certificate not reloaded`. HealthyData closes a keep-alive connection whose certificate has expired (`Connection: close` with its `401`); a caller that follows its renewal never gets there, as the renewal comes eight hours before the expiry. The undici package has the major version of the undici inside Node 24 (Node's documentation asks for it; a unit test calls a TLS server through Node's `fetch` with it).

**The test scripts** on this machine are a caller too: `smoke-cert` issues their certificate in a host group of its own, and the scripts use a copy of it, `.cache/pki/<smoke|preview>/webarchi-smoke.crt` and `.key` (mode `0600`), checked for its CN and that the key belongs to it when it is taken (`exportClientCertificate`). The copy is taken:

- by `pnpm stack:*:up` and `stack:preview:update` after every start, as they export the root;
- by every script that calls HealthyData (`healthyDataAccess` of `scripts/lib/healthydata-access.mjs`: the smoke suite, the measurements, `pnpm healthydata:fingerprint` and `healthydata:certificates`), before it starts and then at most once a minute while it runs (`ScriptsCertificate` of `scripts/lib/scripts-certificate.mjs`), when the copy is missing or past two thirds of its lifetime: from that point the sidecar holds a renewed certificate, with at least a third of its lifetime left. Before, the copy is the sidecar's own certificate and is left alone. The scripts read the sidecar with `docker exec … cat`; when that fails (the stack is down, no Docker access), they keep the copy and say why;
- on demand by `pnpm stack:test:certificate` or `stack:preview:certificate`, for a long-running process that presents the copy, such as an app-api of `pnpm dev`, which reads the replaced files again by itself.

`pnpm stack:test:down` removes the copy with the root. In W5c the copy was that of the last start only and expired 24 hours after it, which the secrets covered; under `required` a stale copy would lock the scripts out.

**The app-api's limits** (`shapes:write` and `validation:audit` refused) are checked as the app-api: the smoke suite runs one call at a time inside the app-api's container (`docker exec -i … node -e`, `containerCaller` of `scripts/lib/healthydata-access.mjs`), with the URL, certificate and root of the app-api's own variables, so that its key never leaves its host group. Until W5c the suite sent the app-api's smoke secret from this machine.

**The switch to `required`**, in an environment that ran under `optional`, waits for HealthyData's precondition: every caller has run through a renewal of its certificate and past the expiry of the certificate it had before, with its requests authenticated by the certificate and no `certificate-ignored` warning for it. Before that expiry the old certificate still authenticates, so a caller that never picked up its renewal would pass unnoticed. `pnpm healthydata:certificates -- <preview|test>` checks it and changes nothing (`scripts/lib/certificate-switch.mjs`): per caller, the sidecar's last renewal from its log and when the certificate before the current one expired, then, after that time, the app-api's audited writes (all `certificate`), the installer's last run (succeeded), and one read of the scripts with the current certificate alone (`200`), with no `certificate-ignored` warning and no refusal of the caller's certificate. The preview's steps: `docs/commit-summaries/commit-summary-healthydata-auth-w5d.md`.

To inspect a client certificate, and what HealthyData was given:

```bash
docker exec webarchi-smoke-app-api-cert-1 step certificate inspect /certs/tls.crt --short
docker exec webarchi-smoke-semantic-install-cert-1 step certificate inspect /certs/tls.crt --short
openssl x509 -in .cache/pki/smoke/webarchi-smoke.crt -noout -subject -ext subjectAltName -enddate
docker exec webarchi-smoke-healthydata-api-1 printenv AUTH_CLIENTS TLS_MODE TLS_CLIENT_CERT TLS_CLIENT_CA_FILE
docker logs webarchi-smoke-healthydata-api-1 2>&1 | grep '\[Audit\]' | grep -o '"client":"[^"]*","credential":"[^"]*"' | sort | uniq -c
docker logs webarchi-smoke-healthydata-api-1 2>&1 | grep -E '"event":"(refused|certificate-ignored)"'
```

A call with the test scripts' certificate alone, verified against the exported root (`pnpm stack:test:certificate` first, for a current copy):

```bash
curl --cacert .cache/pki/smoke/root_ca.crt --cert .cache/pki/smoke/webarchi-smoke.crt \
  --key .cache/pki/smoke/webarchi-smoke.key 'https://localhost:3011/triples?limit=1'
```

What HealthyData reports that it enforces, verified against the exported root (`/health` is public):

```bash
curl --cacert .cache/pki/smoke/root_ca.crt https://localhost:3011/health
```

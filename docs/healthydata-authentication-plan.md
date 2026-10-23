# HealthyData authentication: impact and implementation plan for WebArchi

Status: note and plan, written on 2026-10-18 and reworked on 2026-10-19 on branch `docs/healthydata-auth-impact` (from `main` at `8dccc59`). No code changes. Source: HealthyData pull request #31 (branch `docs/auth-adr-and-implementation-plan`, `6098e25`), with `docs/architecture/adr-0001-authentication-and-authorization.md` and `docs/architecture/authentication-implementation-plan.md`. That ADR is still `proposed`; on 2026-10-19 it took the decisions on transport security: TLS mandatory and terminated by HD, mutual TLS as the service identity from HD phase 1b, one step-ca per environment with 24-hour certificates. This plan follows HealthyData's phases and is updated when the ADR or its phasing changes. When the worksets are scheduled, they move into [development-plan.md](development-plan.md) and an ADR records the decisions of section 6. **W0 is implemented** on branch `feat/healthydata-pki` (2026-10-19, merged through pull request #23), after HD's phase 0 (pull request #32, branch `feat/pki-phase-0`); building that phase corrected parts of the W0 plan, listed under "Corrections from HD's phase 0" in section 4. **W1 to W3 are implemented** on branch `feat/healthydata-auth-clients` (2026-10-20); each section ends with what was built. **W4 is prepared** on branch `feat/healthydata-auth-contract` (2026-10-21) against HD's phase 1 branch, to be merged the day HD merges its phase 1. **W5a**, the first step of W5's PostgreSQL half, is built on branch `feat/healthydata-db-cert` (2026-10-23), compatible with HD `main` and HD's phase 1b.1; W5b, the switch of `pg_hba.conf` to client certificates, follows on `feat/healthydata-db-mtls` and merges after HD's phase 1b.1.

## 0. Impact at a glance

| Area of WebArchi | What changes | Workset | Forced by HD phase |
| --- | --- | --- | --- |
| Both Docker stacks (`infra/docker/docker-compose.test.yml`, `docker-compose.preview.yml`) | Laid out as if on separate hosts: host groups (process plus sidecar), one network per hop (`net-ca`, `net-db` internal, `net-api`, `net-web`), production-like aliases as certificate SANs, trust only over the network, PostgreSQL and the CA no longer published. A `ca` service (step-ca), a certificate sidecar for HD, for PostgreSQL, for the schema service, for the app-api, for `semantic-install` and for the smoke scripts; HD on `https://`; PostgreSQL with `ssl=on` and a `pg_hba.conf` that only accepts TLS; new variables for HD (`TLS_*`, `AUTH_CLIENTS`, `DB_SSL_*`); health checks that verify the certificate | W0, W2, W5, W6 | 0, 1, 1b, 2 |
| `infra/docker/healthydata.Dockerfile` | Keeps `NODE_ENV=production` (decision 6.7); therefore every HD switch for development (`AUTH_DISABLED`, `TLS_MODE=off`, `DB_SSL_MODE=disable`) is unavailable and clients and certificates must be in place before HD phase 1 runs | W0, W2 | 1 |
| `scripts/stack.mjs`, `scripts/lib/healthydata.mjs` | Generates client secrets and hashes for the preview, exports `root_ca.crt` and the CA fingerprint to `.cache/`, waits for the CA before HD, supports a run against an HD branch for the readiness check | W0, W2 | 0, 1 |
| `packages/healthydata-client` | One place that adds `Authorization: Bearer` (phase 1) or presents the client certificate (phase 1b) and trusts the root CA; the generated client and the OpenAPI snapshot change twice | W1, W4, W5 | 1, 1b |
| `apps/app-api` | Configuration for the HD client credential and certificate; `x-on-behalf-of`; error mapping for `401`/`403`; `HEALTHYDATA_URL` on `https://`; readiness that uses the credential | W1, W5 | 1, 1b |
| `packages/semantic-install` | Its own client credential and certificate (all scopes); the CLI gets the matching options | W1, W5 | 1, 1b |
| Test scripts (`smoke-suite.mjs`, `read-smoke.mjs`, `measure-storage.mjs`) | Trust the stack's root CA, send the smoke credential, new `401`/`403` steps, `/health` fields | W3 | 1, 1b |
| CI (`.github/workflows/ci.yml`) | Ephemeral CA on every run (nothing secret); the daily run stays green only when W4 lands the day HD merges | W2, W4 | 1 |
| Documentation (`AGENTS.md`, development agreements §2, ADR-0014, `docs/testing.md`) | The token disappears, ADR-0015 "Access to HealthyData" records clients, scopes, certificates and the end-user boundary | W1, W4 | 1 |
| Production deployment (not yet defined for WebArchi) | HD, PostgreSQL and the app-api on separate hosts: DNS names in certificates, firewall per hop, renewal timers per host, CA host, NTP | section 4.9 | all |

What does **not** change: the data model, the app-api's own routes, the web, the preview's data (every step is configuration; fingerprints before and after), and the "no proxy" boundary, which WebArchi already meets.

## 1. What changes in HealthyData

HealthyData (HD) will behave towards its callers as a database does: it authenticates services, enforces coarse scopes, and keeps an audit trail. The authorisation of end users stays with the application API, for WebArchi the app-api.

| HD phase | Change | Consequence for callers |
| --- | --- | --- |
| 0 | One step-ca per environment issues 24-hour certificates that are renewed automatically by a sidecar (compose) or a systemd timer (hosts); trust is `root_ca.crt`; the root key is offline in production; NTP everywhere. HD documents the pattern in `docs/operations/pki.md`. | Every stack that runs HD runs a CA and sidecars, and every caller trusts the root. |
| 1 | HD listens on HTTPS only (`TLS_MODE=required`, `TLS_CERT_FILE`, `TLS_KEY_FILE`, live reload on renewal); `TLS_MODE=off` only outside production. `/health` reports `tls` and `authentication`. | `HEALTHYDATA_URL` becomes `https://`; health checks verify the certificate (`NODE_EXTRA_CA_CERTS` or `ca`), never `-k`. |
| 1 | Every endpoint except `/health` and the OpenAPI documents requires `Authorization: Bearer <clientId>.<secret>`. Clients are configured in `AUTH_CLIENTS` (JSON with the SHA-256 hash of the secret and the scopes). | No header gives `401`; a missing scope gives `403`. |
| 1 | The scopes:<br>`triples:read`: all `GET /triples*` and `POST /triples/subjects/search`<br>`triples:write`: `POST /triples`, `POST /triples/batch`<br>`triples:transaction`: `POST /triples/transaction`<br>`shapes:write`: additionally, for any write that creates or deletes SHACL shape triples<br>`validation:read`: `GET /validation/capabilities`, `GET /validation/subjects/:id/shapes`<br>`validation:audit`: `POST /validation/*` | Every caller gets a client with exactly the scopes it needs. |
| 1 | `TRIPLE_MUTATION_TOKEN` and the header `x-triple-mutation-token` keep working for one release on `POST /triples/transaction` only, then disappear. HD's OpenAPI gains a bearer scheme and marks the header deprecated. | `HEALTHYDATA_MUTATION_TOKEN` and the generated client's header parameter are replaced; the contract snapshot changes. |
| 1 | The optional header `x-on-behalf-of` with an opaque user identifier is logged and set as a PostgreSQL session setting. | HD's audit line can name the WebArchi actor. |
| 1 | An empty `AUTH_CLIENTS` without `AUTH_DISABLED=true` is a startup error in every environment; `AUTH_DISABLED=true` is refused when `NODE_ENV=production`. `GET /health` stays public and gains `authentication.mode` (`enforced` or `disabled`). | A stack without clients does not come up and names the cause in its log. WebArchi's HD image sets `NODE_ENV=production` (`infra/docker/healthydata.Dockerfile`), so `AUTH_DISABLED` is not available in either stack: W2 must supply clients before HD phase 1 runs. |
| 1 | Several `secretHashes` per client, for rotation without downtime. Client ids match `^[a-z0-9][a-z0-9-]{0,63}$` (no `.`). `x-on-behalf-of` is at most 256 printable characters, else `400`. | WebArchi picks ids without a dot and rotates by adding the new hash first. The actor IRI fits the header limits. |
| 1b | Mutual TLS. First HD → PostgreSQL: `DB_SSL_MODE=verify-full` with a client certificate (CN `onedb_api`), `pg_hba.conf` with `hostssl … cert` and `hostnossl … reject`, no database password. Then callers of HD: a client certificate whose CN is the client id, `TLS_CLIENT_CERT` `off` → `optional` → `required`; bearer secrets disappear at `required`. | PostgreSQL in WebArchi's stacks gets `ssl=on`, a server certificate and the new `pg_hba.conf`; every WebArchi client gets a certificate and a renewal sidecar. |
| 2 | Roles `onedb_owner` (schema, migrations) and `onedb_api` (DML only), both without passwords; the bootstrap superuser is used by `initdb` only. HD ships idempotent `sql/OneDB Owner Role.sql` and `sql/OneDB API Role.sql`. | The `healthydata-schema` service applies both files and runs as `onedb_owner` with its own certificate. |
| 3 (optional) | JWTs from a client-credentials flow in the same `Authorization` header. | Relevant once WebArchi has an OIDC provider (iteration 20). |

The ADR sets a hard requirement for every consumer: the application API authenticates and authorises its end users itself, never exposes HD to browsers or proxies its routes unchanged, and states this in its architecture documentation.

## 2. How WebArchi uses HealthyData today (verified)

| Caller | Routes | Scopes after phase 1 | Source |
| --- | --- | --- | --- |
| app-api, reads | `GET /triples` (subject or predicate filter, limit 1000), `POST /triples/subjects/search`, `GET /health`, `GET /validation/capabilities` | `triples:read`, `validation:read` | `apps/app-api/src/healthydata/client.ts` (`GET /triples` at :204-224 and :329-335; search at :257-293; health at :296-314; capabilities at :316-327). All but `probeHealth()` go through `send()` (`packages/healthydata-client/src/api.ts:89-96`); every call, the health probe included, goes through the one openapi-fetch client from `createHealthyDataApi` (`api.ts:25-32`, created once at `client.ts:192-202`) |
| app-api, writes | `POST /triples/batch` (no token) and `POST /triples/transaction` (dry run and commit with `expectedStateHash`, the only call with `x-triple-mutation-token`) | `triples:write`, `triples:transaction` | `client.ts` (batch at :345-362; transaction at :226-251, header at :240); callers in `apps/app-api/src/models/model-store.ts` (:189, :200, :249, :257, :269) and `routes/health.ts:59` |
| `semantic-install` (one-shot compose service on every stack start) | capabilities, subject search, `GET /triples`, `POST /triples/batch` (including `archimate-shapes.ttl` and `modelling-shapes.ttl`), `POST /triples/transaction` with the token, `POST /validation/dataset` | `triples:read`, `triples:write`, `triples:transaction`, `shapes:write`, `validation:read`, `validation:audit` | `packages/semantic-install/src/healthydata.ts` (:153, :178, :206, :229, :243-262, :275-280), `install.ts` (:322-391), `assets.ts:13-18`; environment in `cli.ts:6-11` and `cli-args.ts:46-58` |
| Smoke suite, direct and through the installer's client | `/health`, `/validation/capabilities`, `/docs/openapi.json` (public), subject search, `GET /triples`, `POST /validation/dataset`; and `readInstallationState(new HealthyDataClient(...))` from `semantic-install`, which reads through subject search and `GET /triples` | `triples:read`, `validation:read`, `validation:audit` | `tests/integration/smoke-suite.mjs` (`WEBARCHI_SMOKE_HEALTHYDATA_URL` at :39; calls at :98-189; installer client at :181); `measure-storage.mjs:205` uses the installer client too |
| Read smoke | `GET /triples?offset=` for the dataset fingerprint | `triples:read` | `tests/integration/read-smoke.mjs:44-55` (used at :342, :903) |
| Storage measurement | `GET /triples`, `POST /triples/transaction` with the token read from the compose file, `POST /validation/dataset`, `GET /validation/capabilities` | `triples:read`, `triples:transaction`, `validation:read`, `validation:audit` | `tests/integration/measure-storage.mjs` (:81-89, :138, :157-158, :195, :216); the documented exception of `AGENTS.md:41` and development agreements §2 (:44) |
| Contract check | `GET /docs/openapi.json` compared with the snapshot of the generated client | public | `tests/integration/smoke-suite.mjs:108-124`, `scripts/healthydata-contract.mjs:42`, `packages/healthydata-client/openapi/healthydata.openapi.json` and `src/generated/healthydata-api.ts` (both contain `x-triple-mutation-token`) |
| `healthydata-schema` (compose service) | `psql -f "OneDB Postgres.sql"` and `ANALYZE` as the owner `onedb` on every start | none in HD; owner role | `infra/docker/docker-compose.test.yml:37-60` and the preview equivalent |

Infrastructure:

- **HD source:** the stacks build HD from `.cache/healthydata`. `pnpm stack:* up` and `update` move that clone to HD `origin/main` first and refuse a stack that does not run it (`scripts/stack.mjs:6`, `:94`; `scripts/lib/healthydata.mjs:88-120`).
- **CI:** clones HD with `HEALTHYDATA_REPO_TOKEN`, runs the smoke and GUI suites, and also runs daily on a schedule (`.github/workflows/ci.yml:9-11`, `:60-122`).
- **Compose:**
  - HD runs as `DB_USER: onedb` (the owner) with the development passwords `webarchi-smoke` and `webarchi-preview`.
  - The smoke stack sets `TRIPLE_MUTATION_TOKEN` to a fixed value that is not secret.
  - The preview receives a token that `scripts/stack.mjs:51-58` generates into `.cache/preview-mutation-token`.
- **Ports and proxying:**
  - HD (`3011`, `3010`) and PostgreSQL (`5443`, `5442`) publish on `127.0.0.1` only.
  - The preview web is reachable on the local network on `5273`, at the user's request (`commit-summary-preview-on-lan.md`).
  - nginx and Vite proxy only `/api` (`apps/web/nginx.conf:10-21`, `apps/web/vite.config.ts:10-12`).
  - The app-api re-exposes no `/triples` or `/validation` route (`AGENTS.md`, architecture boundaries).
  - WebArchi therefore already meets the ADR's "no proxy" requirement.
- **End users:** WebArchi has none today. The actor is the constant IRI `${baseIri}actor/local` (`apps/app-api/src/models/operations.ts:675`, `models/import.ts:188-190`, `templates.ts:406`), following decision H: single-user first, with an actor ID for provenance. OIDC, roles per model and authorisation in the app-api are iteration 20 of the development plan.
- **Documentation that names the token and goes stale after phase 1:**
  - `AGENTS.md:41`;
  - development agreements §2, lines 44 and 50-58 ("The mutation token stays on the server" and the routes table);
  - ADR-0014 (:115-120, `MUTATION_TOKEN_MISSING` as `503 WritesDisabled`);
  - `docs/testing.md` (:134, :185, :193, :339);
  - `apps/app-api/src/config.ts:16-21`;
  - `client.ts:179-183`;
  - `packages/semantic-install/src/cli.ts:8`.

## 3. What breaks per HD phase without preparation

- **HD phase 1 on `main`:**
  - The next `pnpm stack:* up` or `update` moves HD to it. Without `AUTH_CLIENTS` the HD container refuses to start (the image runs `NODE_ENV=production`, so `AUTH_DISABLED` is no way out), `semantic-install` and the app-api never get a healthy HD, and the stack does not come up.
  - The daily CI run fails twice over: on authentication, and on the contract step, because HD's OpenAPI gains the bearer scheme and the deprecated header.
  - Updating the preview would take it down, which the agreements forbid.
- **HD phase 2:**
  - HD connects as `onedb_api` only when the compose files change `DB_USER`, and the role exists only when something creates it.
  - Existing volumes (the preview) do not run init scripts again.
- **HD phase 3:** no effect while WebArchi uses static client credentials.

## 4. Implementation plan

Principle: WebArchi trusts the CA, sends the `Authorization` header and later presents its certificate **before** HD enforces any of it. An HD without the corresponding phase ignores what it does not know, so each workset is compatible in both directions and lands on WebArchi `main` before HD merges the phase it prepares for. Each workset gets its own commit summary (`commit-summary-healthydata-auth-<workset>.md`), its unit tests, and a smoke run on a clean smoke stack; W2 onwards also a conservative preview update with equal fingerprints.

### W0 `healthydata-pki` (both stacks, `scripts/stack.mjs`): the CA as a precondition

Prepares HD phase 0 and the TLS part of phase 1. HD stays on plain HTTP until HD's phase 1 image is in use; everything here is additive. Implemented on branch `feat/healthydata-pki` (commit summary `commit-summary-healthydata-auth-w0.md`); the reference description is [infra/docker/README.md](../infra/docker/README.md), "PKI". This section describes what was built. Where it differs from the plan of 2026-10-19, "Corrections from HD's phase 0" at its end names the change and the reason.

**Layout principle: everything runs in Docker on this machine, as if on separate hosts.** HD's plan ("Stacks as if on separate hosts") is followed literally:

- **Host groups.** A process and its certificate sidecar share one `*_certs` volume and nothing else: `ca` (with the one-shot `ca-fingerprint`); `healthydata-postgres` + `healthydata-postgres-cert`; `healthydata-api` + `healthydata-api-cert` (+ `healthydata-db-cert` in W5); `healthydata-schema` + `healthydata-schema-cert` (the migration host); `semantic-install` + `semantic-install-cert`; `app-api` + `app-api-cert`; `web`. No volume is mounted by two host groups. The services keep their existing names.
- **One network per hop**, with fixed subnets from WebArchi's range `10.231.10.0/24` to `10.231.19.0/24` (smoke odd, preview even):
  - `net-ca` (`internal: true`; every sidecar ↔ `ca`, nothing else): `10.231.13.0/24`, `10.231.14.0/24`;
  - `net-db` (`internal: true`; `healthydata-api` and `healthydata-schema` ↔ `healthydata-postgres`): `10.231.11.0/24`, `10.231.12.0/24`; its subnet is the `API_HOST_CIDR` of `pg_hba.conf` in W5;
  - `net-api` (`app-api` and `semantic-install` ↔ `healthydata-api`): `10.231.15.0/24`, `10.231.16.0/24`;
  - `net-web` (`web` ↔ `app-api`): `10.231.17.0/24`, `10.231.18.0/24`.

  The app-api and the web are not on `net-db`, so they cannot reach PostgreSQL; the test scripts on the host reach only the published ports. HD's development stack uses `10.231.1.0/24` and the OneDB-Scheduler `10.231.20.0/24` to `10.231.29.0/24`.
- **Names as in production.** Network aliases `healthydata.webarchi-<stack>.test`, `postgres.webarchi-<stack>.test`, `ca.webarchi-<stack>.test` next to the service names; certificates carry the aliases as SANs; `HEALTHYDATA_API_BASE_URL`, HD's `DB_HOST` and the schema service's `PGHOST` use the aliases.
- **Trust over the network only.** Each sidecar runs `step ca bootstrap --fingerprint` against the CA. The fingerprint comes from the one-shot `ca-fingerprint` service in both stacks (it mounts the CA's volume read-only, without a network, and writes nothing but the fingerprint into the `ca_fingerprint` volume: `CA_FINGERPRINT_FILE`), and in the preview also from the pin in `.cache/preview-ca-fingerprint` (`CA_FINGERPRINT`). When both are set and differ, the sidecar stops. There is no shared trust volume. The scripts on the host get `root_ca.crt` exported by `scripts/stack.mjs` (`.cache/pki/<preview|smoke>/root_ca.crt`, with `root_ca.fingerprint`).
- **Published ports** only for the operator on the machine: HD (`127.0.0.1:3011`/`3010`), the app-api (`127.0.0.1:3201`/`3200`), the smoke web on `127.0.0.1`; the preview web stays on the LAN (`5273`, decision 6.5), proxying `/api` to the app-api over `net-web`. PostgreSQL (`5443`/`5442` before W0) and the CA are no longer published; database inspection uses `docker exec … psql` over the local socket, the equivalent of a shell on the database host. No script needed the port: `measure-storage.mjs` measures over HTTP and only reads the compose file for the token.
- **What the stack cannot mimic**, listed rather than hidden: NTP is the machine's; `pid: "service:healthydata-postgres"` plus the sidecar's SIGHUP to the postmaster (`RELOAD_PROCESS: postgres`) stands for `systemctl reload postgresql`; `internal: true` stands for a firewall. Section 4.9 covers the three for real hosts.

The services and scripts:

- **`ca`** in `docker-compose.test.yml` and `docker-compose.preview.yml`: image `smallstep/step-ca:0.30.2`, port not published, `DOCKER_STEPCA_INIT_NAME=WebArchi <stack> CA`, `DOCKER_STEPCA_INIT_DNS_NAMES=ca.webarchi-<stack>.test,ca,localhost`, `DOCKER_STEPCA_INIT_PROVISIONER_NAME=webarchi`, `DOCKER_STEPCA_INIT_PASSWORD_FILE=/run/secrets/ca_provisioner_password`, health check `step ca health --ca-url https://localhost:9000 --root …`. The provisioner password is the Compose secret `ca_provisioner_password` (`environment: WEBARCHI_CA_PROVISIONER_PASSWORD`, set by `scripts/stack.mjs`).
  - Smoke stack: volume `ca_data`, removed with the other volumes by `pnpm stack:test:down`, and a fixed provisioner password that is not secret (`SMOKE_CA_PROVISIONER_PASSWORD` in `scripts/lib/pki.mjs`).
  - Preview: persistent volume `ca_data` (`webarchi-preview_ca_data`), and a password that `scripts/stack.mjs` generates into `.cache/preview-ca-password`, like the mutation token. The volume and the two `.cache/preview-ca-*` files belong to the preview's state, with the PostgreSQL volume. There is no preview backup procedure yet; when one is made, it includes them.
- **`ca-fingerprint`**, the one-shot service above, in both stacks. The preview also pins the fingerprint: `scripts/stack.mjs` starts `ca` alone first, reads its root (`docker compose exec ca cat /home/step/certs/root_ca.crt`), compares the SHA-256 of its DER form with `.cache/preview-ca-fingerprint`, writes the pin at the CA's first start, and stops the update before anything else changes when the root differs. It then passes the pin to the sidecars as `WEBARCHI_CA_FINGERPRINT`. `destroy` and `reset`, which remove the CA's volume, also remove the pin.
- **Sidecars** on `smallstep/step-cli:0.31.0`, one per certificate, each with its own `*_certs` volume, running HD's reference entrypoint unchanged (`scripts/pki/issue-and-renew.sh`, copied into `infra/docker/pki/`; the provisioner name comes from `CA_PROVISIONER`). Each runs as `root` with `restart: unless-stopped`, issues a new certificate on every start (`step ca certificate`; a certificate from an earlier run may have expired), renews it with `step ca renew --daemon`, and exits once its certificate has expired anyway, so that the restart issues a new one. Health check: `["CMD", "/bin/sh", "/pki/issue-and-renew.sh", "health"]`; the process of the host group waits for it. The certificates:
  - `healthydata-api-cert`: subject `healthydata.webarchi-<stack>.test`, SANs that name, `healthydata-api`, `localhost`;
  - `healthydata-postgres-cert`: subject `postgres.webarchi-<stack>.test`, SANs that name and `healthydata-postgres`; `CERT_OWNER: "70:70"`, `RELOAD_PROCESS: postgres`, `pid: "service:healthydata-postgres"`;
  - `healthydata-schema-cert`: subject `onedb_owner`, SAN `onedb-owner.webarchi-<stack>.test`; only its root is used until W6 presents the certificate (W5 made the subject `onedb`, the role the schema service logs in as until W6, and presents the certificate already; see W5);
  - `semantic-install-cert` (`webarchi-installer`) and `app-api-cert` (`webarchi-app-api`), with `CERT_OWNER: "1000:1000"` for the `node` user; only their roots are used until W5 presents the certificates.
- **PostgreSQL** (`healthydata-postgres`) mounts its own `*_certs` volume (whose `root_ca.crt` is `ssl_ca_file`), runs with `init: true`, waits for its sidecar's three files with `wait-for-files.sh` as the entrypoint wrapper (`["/bin/sh", "/pki/wait-for-files.sh", "/certs/tls.crt", "/certs/tls.key", "/certs/root_ca.crt", "--", "docker-entrypoint.sh"]`), and starts with `postgres -c ssl=on -c ssl_cert_file=… -c ssl_key_file=… -c ssl_ca_file=… -c ssl_min_protocol_version=TLSv1.2`. `pg_hba.conf` stays as it is in W0 (the image's default: a password, with or without TLS); W5 tightens it. The `healthydata-schema` service verifies from W0 on: `PGSSLMODE=verify-full` and `PGSSLROOTCERT=/certs/root_ca.crt` from its own sidecar's volume. Only HD's own connection waits for HD's phase 1b image (`DB_SSL_MODE`); until then HD uses `DB_SSL=true` (encrypt, no verification) as the interim.
- **The scripts are baked into images** (`infra/docker/cert-sidecar.Dockerfile` and `infra/docker/postgres.Dockerfile`, build context `infra/docker/pki`) instead of bind-mounted as in HD's stack, so that a running stack does not depend on the branch checked out in the working copy: a sidecar runs its script again on every restart.
- **HD** mounts its host group's volume read-only at `/certs` (with its bootstrapped `root_ca.crt`). `TLS_CERT_FILE` and `TLS_KEY_FILE` are set in the compose files now; the current HD image ignores unknown variables, and HD's phase 1 image needs them from its first start (its `TLS_MODE` defaults to `required`).
- **Trust for callers** inside the stack: `NODE_EXTRA_CA_CERTS=/certs/root_ca.crt` on the app-api and `semantic-install`, pointing at the `root_ca.crt` that their own sidecar bootstrapped into their host group's volume. Node's `fetch` (undici), which `openapi-fetch` uses, honours it. On the host, `scripts/stack.mjs` exports `root_ca.crt` during `up`, and the test scripts read `WEBARCHI_SMOKE_CA_FILE` (W3).
- **Health checks** stay on plain HTTP in W0, because HD has no TLS listener before its phase 1. W4 switches HD's health check and the app-api's HD probe to a Node one-liner with `https` and the CA (not `curl -k`), together with `HEALTHYDATA_API_BASE_URL`. `checkStack` in `scripts/stack.mjs` compares the image label and makes no HTTP call.
- **Order**: `scripts/stack.mjs` starts `ca` alone and checks its root; then `ca` healthy → `ca-fingerprint` done → the sidecars have a certificate (health check) → `healthydata-schema` (once `healthydata-postgres` is healthy) → `healthydata-api` → `semantic-install` → `app-api` → `web`. `healthydata-postgres` itself starts before its sidecar and waits for the files.
- **Readiness run against an HD branch**: `scripts/lib/healthydata.mjs` reads `WEBARCHI_HEALTHYDATA_REF` (a branch, with or without `origin/`; default `main`) for the smoke stack, `pnpm healthydata:sync`, `pnpm healthydata:check` and the smoke suite's revision step, so that the smoke and GUI suites can run against HD's phase branch for the confirmation that HD asks for (section 5). The guard "HealthyData does not run origin/main" accepts the configured branch. The preview refuses the variable.
- **Tests**: unit tests of `scripts/lib/pki.mjs` (the fingerprint against `openssl`, the pin comparison, the password, the export, forgetting the CA) and of the branch selection in `scripts/lib/healthydata.mjs`. The stack-level smoke step that verifies HD's certificate chain and PostgreSQL's `verify-full` from the test scripts stays in W3; W0 verified both by hand (commit summary).
- **Documentation**: `infra/docker/README.md` (new, section "PKI"), `docs/testing.md` (the CA in the stacks, where the root and the fingerprint live, the readiness run), development agreements §10, `AGENTS.md` (PostgreSQL no longer published).

**Corrections from HD's phase 0.** Building HD's phase 0 (HD pull request #32) showed that parts of the plan of 2026-10-19 do not work as written. W0 follows HD's implementation:

1. `pid: "service:postgres"` on PostgreSQL's sidecar makes Compose start PostgreSQL *before* the sidecar, so the order "sidecars have a certificate → postgres" is impossible. PostgreSQL waits for the files with `wait-for-files.sh` instead.
2. PostgreSQL needs `init: true`. Without it PostgreSQL is PID 1 of the shared namespace and restarts every connection (crash recovery) whenever the sidecar stops. Checked in W0: recreating the sidecars left HD's connection in place, and PostgreSQL logged only the reload.
3. There is no `kill -HUP 1`: the sidecar sends SIGHUP to the process named `postgres` whose parent is the init (`RELOAD_PROCESS: postgres`). `CERT_OWNER: "70:70"` gives the files to the `postgres` user of the image.
4. Sidecars issue a new certificate on every start, exit when it has expired, need `user: root`, and use the script's own health check; `step ca renew --daemon` alone does not cover a certificate that expired while the stack was stopped.
5. The provisioner password is a Compose secret from an environment variable. Compose refuses `up` when the variable is unset, but an empty value silently gives no secret file, so `scripts/lib/pki.mjs` refuses an empty password. The step-ca image prints the password once, in the first log of a new CA; never paste the preview CA's first log.
6. The fingerprint has two sources, in both stacks (above). The preview keeps the `ca-fingerprint` service as the second source, and `scripts/stack.mjs` writes the pin from the root it reads before any sidecar starts, instead of `docker compose exec ca step ca root` "after the first start", when the sidecars would already have needed it. The fingerprint is the SHA-256 of the root in DER form (`openssl x509 -in root_ca.crt -outform der | sha256sum`).
7. A self-hosted step-ca supports X.509 policies on the authority level only and ignores provisioner-level ones (W5 corrected).
8. node-postgres verifies the server certificate against `DB_HOST` when that is a DNS name; a `servername` override works for an IP address only. HD's `DB_HOST` is therefore the certificate's name (W5).
9. The images are HD's: `smallstep/step-ca:0.30.2` and `smallstep/step-cli:0.31.0`.
10. The smoke stack's CA lives in a named volume that `pnpm stack:test:down` removes, not in an anonymous one: Compose keeps a container's anonymous volumes when it recreates the container, so "a fresh CA per run" would not have held for `pnpm stack:test:up` anyway.

WebArchi's own deviations: the existing service names stay (`healthydata-postgres`, `healthydata-api`, … instead of `postgres`, `healthydata`); the scripts are baked into two small images instead of bind-mounted; the client host groups (`healthydata-schema`, `semantic-install`, `app-api`) get their sidecar in W0 already, for their trust in the root, with the subjects of W5 and W6; the health checks switch to HTTPS in W4, not W0.

### W1 `healthydata-client-credentials` (app-api, installer, client package)

- **Configuration:** `apps/app-api/src/config.ts`: `HEALTHYDATA_CLIENT_ID`, `HEALTHYDATA_CLIENT_SECRET`; `packages/semantic-install` (`cli.ts`, `cli-args.ts`): `HEALTHYDATA_INSTALL_CLIENT_ID`, `HEALTHYDATA_INSTALL_CLIENT_SECRET`. Optional until HD phase 1 is live; without them no header is sent. `HEALTHYDATA_URL` accepts `https://`.
- **Header:** `packages/healthydata-client` adds `Authorization: Bearer <id>.<secret>` in `createHealthyDataApi` (`api.ts:25-32`), as an `openapi-fetch` middleware or on the fetch wrapper, so every route, `probeHealth()` included, carries it. The credential is a constructor option of the installer's `HealthyDataClient` as well, because the smoke suite and the storage measurement build that client themselves. `x-triple-mutation-token` keeps being sent while HD accepts it. The test fakes `apps/app-api/test/memory-healthydata.ts` and `packages/semantic-install/test/fake-healthydata.ts` check the bearer header.
- **`x-on-behalf-of`:** the app-api sends the actor IRI it writes into the provenance (decision 6.2); it fits HD's limit of 256 printable characters.
- **Errors and readiness:** a `401` or `403` from HD becomes a clear app-api error naming the missing scope, never the secret. ADR-0014's mapping of `MUTATION_TOKEN_MISSING` to `503 WritesDisabled` is extended to a missing client credential. `probeHealth()` additionally performs one credentialed call (`GET /validation/capabilities`) so the app-api reports a wrong secret as degraded instead of "up".
- **ADR-0015 "Access to HealthyData":** the clients and their scopes, the certificates of W5, the end-user boundary (the app-api authorises, HD is never exposed), and the decisions of section 6.
- **Tests:** header present or absent; secrets absent from errors and logs; the right client per caller; the error mapping; the readiness call.

**Built** on branch `feat/healthydata-auth-clients` (2026-10-20, `commit-summary-healthydata-auth-w1.md`), as above, with these choices where the plan left room:

- `ClientCredential` (`packages/healthydata-client/src/credential.ts`) holds the secret in a private field, so that `JSON.stringify`, `util.inspect` and structured logs show the client ID only; it refuses an ID that HD refuses and a secret that is no bearer token (`b64token` of RFC 6750), with a message that never contains the secret.
- `x-on-behalf-of` goes with every call of the app-api, reads included. A base IRI whose actor IRI is longer than 256 characters or not printable ASCII (a `fetch` header is a byte string) is a `ConfigError` at start. The installer sends none.
- The error mapping: a `401` or `403` on a write is `503 WritesDisabled` (with HD's message: the scope, or "the client credential is missing or not accepted"); on a read it is `503 StorageUnavailable`, which no longer says `WritesDisabled` for a refused read.
- The in-memory HD of the app-api's tests (`memory-healthydata.ts`) enforces phase 1 when given `clients`: `401`, the scope of every route, and `shapes:write` for a write or transaction that inserts or deletes a shape triple. Stricter than HD, the mutation token grants no scope there. Every operations test (`operations-app.ts`) runs with the `webarchi-app-api` client of decision 6.1, so each operation already shows in memory that the app-api needs neither `shapes:write` nor `validation:audit`.
- ADR-0015 records the decisions of section 6; ADR-0014 names it as its extension.
- After the review (`commit-summary-healthydata-auth-review-fixes.md`): with a credential, the app-api and the installer run a transaction without the deprecated token (sent while configured); an ID that fails HD's rule is never echoed; the probe's two calls share one deadline; an actor IRI beyond ASCII goes in its URI form.

### W2 `healthydata-auth-stacks` (compose, `scripts/stack.mjs`, CI)

- **Smoke stack:** `AUTH_CLIENTS` with three clients: `webarchi-app-api` (`triples:read`, `triples:write`, `triples:transaction`, `validation:read`), `webarchi-installer` (all scopes), `webarchi-smoke` (all scopes, test scripts only). Secrets are fixed values that are not secret, documented in `docs/testing.md`; the hashes stand in the compose file.
- **Preview:** `scripts/stack.mjs` generates the three secrets and their hashes into `.cache/` as it generates the mutation token now, passes `AUTH_CLIENTS` to HD and the secrets to the app-api and the installer. Nothing is written to the repository. The rotation path (add a hash, redeploy, remove the old hash) is a `scripts/stack.mjs` subcommand `rotate-client <id>`.
- **CI:** the smoke stack's values; no new repository secret. The CA is ephemeral (W0).
- **Deprecation:** `TRIPLE_MUTATION_TOKEN` and `HEALTHYDATA_MUTATION_TOKEN` stay until HD removes them.
- **Documentation:** `docs/testing.md`, `infra/docker/README.md`.

**Built** on branch `feat/healthydata-auth-clients` (2026-10-20, `commit-summary-healthydata-auth-w2.md`), as above, with these choices:

- `scripts/lib/healthydata-clients.mjs` holds the client IDs with their scopes, the fixed smoke secrets, `AUTH_CLIENTS` (the SHA-256 of each secret), and the preview's secrets. The preview's file `.cache/preview-healthydata-clients.json` (mode `0600`) holds the secrets, newest last; the hashes are computed on every update. A damaged file stops the update without showing its content.
- Both stacks also set `TLS_MODE: required` next to `TLS_CERT_FILE` and `TLS_KEY_FILE`: HD's default, written down because `off` would be refused under `NODE_ENV=production` anyway.
- The preview gets the third client, `webarchi-smoke`, as well: the operator's scripts on the host (the dataset fingerprint of a preview update) need a credential once HD enforces them.
- `rotate-client` is one command (`pnpm stack:preview:rotate-client <id>`) that takes both steps: a new secret next to the old one and the usual update (HD accepts both, the caller gets the new one), then the old one removed and HD alone recreated (`--no-deps --no-build`). HD accepts at most four hashes; a rotation that is interrupted leaves two.
- CI needs no change: the smoke stack's values are literals of its compose file, so the log step needs no new variable.
- `AGENTS.md` and development agreements §2 name the client secrets next to the mutation token: server configuration only, with the smoke stack's fixed values as the exception.

### W3 `healthydata-auth-test-scripts` (smoke suite, read smoke, storage measurement)

- `smoke-suite.mjs`, `read-smoke.mjs` and `measure-storage.mjs` read `WEBARCHI_SMOKE_CA_FILE` (set by `scripts/stack.mjs`, default `.cache/pki/smoke/root_ca.crt`) and pass it as `ca` (or set `NODE_EXTRA_CA_CERTS` before `fetch`), and send the `webarchi-smoke` header on their direct HD calls and through the installer's `HealthyDataClient`. `measure-storage.mjs` reads the credential where it now reads the token. `/health` and `/docs/openapi.json` stay without a header but are fetched over TLS with verification.
- New smoke steps, active when `/health` reports `authentication.mode = enforced`: `GET /triples` without a header answers `401`; the `webarchi-app-api` client gets `403` on a shape insert and on `POST /validation/dataset`, and nothing is written. When `/health` reports `tls.mode = required`: the certificate chains to the stack's root and expires within 24 hours (proof that the sidecar, not a hand-made certificate, issued it).
- The full smoke and GUI suites run green with an app-api client without `shapes:write`. The installer, by contrast, also deletes stale shape triples through the transaction (`install.ts:35`, `:49-50`); HD applies `shapes:write` to deletions as well, so the installer client keeps that scope.

**Built** on branch `feat/healthydata-auth-clients` (2026-10-20, `commit-summary-healthydata-auth-w3.md`), as above, with these choices:

- `scripts/lib/healthydata-access.mjs` holds the access of the scripts to a stack (`healthyDataAccess('test' | 'preview')`: the URL, the root, the `webarchi-smoke` credential, the preview's from its `.cache` file), the trust in the root, and the checks of the new steps, which have unit tests against a fake HD and a test CA made with `openssl`.
- The root is trusted with `tls.setDefaultCACertificates` (Node 22.19 and 24.5 on), which `fetch` honours: `NODE_EXTRA_CA_CERTS` is read only when a process starts, and Node's `fetch` takes no `ca` without an undici dispatcher, which is no dependency of WebArchi.
- The certificate step checks the chain against the exported root only (not the system's), the host name, and a lifetime of at most 24 hours (five minutes for the CA's backdating), rather than "expires within 24 hours", which a long-lived certificate would also meet near its end.
- The `401` step also checks that a wrong secret gets the same answer as no credential (status, code and message; the error shape's timestamp may differ).
- `pnpm healthydata:contract` trusts the smoke stack's root too, so that W4 can update the snapshot over `https`.
- The new steps pass as "skipped" until `/health` reports what HD enforces, so the suite stays green against HD `main`; they were not run against HD's phase 1 (its branch is not pushed yet).

### W4 `healthydata-auth-contract` (the day HD phase 1 merges)

- `pnpm healthydata:contract:update` and `pnpm generate:healthydata-client` against HD's phase 1 branch, prepared in advance; merged the day HD merges (decision 6.4). The check is whole-text (`scripts/lib/healthydata-openapi.mjs:109`), so `securitySchemes`, `security` and `deprecated` all fail it; the generated client's required header parameter disappears when HD removes it.
- Update the documentation listed in section 2 that names the token; switch `HEALTHYDATA_URL` in both stacks to `https://healthydata:3000`.
- **Remove `HEALTHYDATA_MUTATION_TOKEN` from the app-api in both stacks** (proposal of the review of W1 to W3, for the user to confirm), already for the readiness run: HD's phase 1 adds `triples:transaction` and `shapes:write` to a caller that sends a valid token, so only without it do the smoke and GUI suites prove decision 6.1 on the transaction path. Since W1 (review fixes), the app-api runs a transaction on its credential alone. The installer may keep the token until HD removes it; it holds `shapes:write` anyway.
- The smoke suite's enforcement steps become required by themselves: the credential steps once the snapshot has the bearer scheme, the certificate step once the URL is `https` (`expectedEnforcement` of `scripts/lib/healthydata-access.mjs`); a `/health` without the modes then fails.
- Preview: `pnpm stack:preview:update`; dataset fingerprint equal before and after.
- Repeat for HD phase 1b (the `mutualTLS` security scheme) and for the removal of the deprecated header.

**Built** on branch `feat/healthydata-auth-contract` (2026-10-21, `commit-summary-healthydata-auth-w4.md`), from `feat/healthydata-auth-clients` (pull request #25), against HD's `feat/auth-phase-1` at `06a295b` (HD pull request #34; the contract snapshot regenerated from its head `a610277`, `commit-summary-healthydata-auth-w4-contract-update.md`), as above, with these choices:

- **The mutation token is configured nowhere:** not for the app-api (the user's decision of 2026-10-21), and, as the agent's choice that the user left open for the installer, not for the installer either, whose `webarchi-installer` credential holds `triples:transaction` and `shapes:write` already; and therefore not in HD (`TRIPLE_MUTATION_TOKEN`), where an unused token would only stay a credential with `shapes:write`. `scripts/stack.mjs` no longer generates the preview's `.cache/preview-mutation-token`, and `measure-storage.mjs` renames through the scripts' credential alone. The code that sends a configured token stays until HD removes it.
- **HD's health check** is HD's own one-liner (`https.get` with `ca` from `/certs/root_ca.crt`), with the stack's alias `healthydata.webarchi-<stack>.test` as `servername`, so it verifies the chain and the name the callers use.
- **The defaults of the scripts and of the app-api** move to `https://localhost:3011` (and `3010` for the preview's scripts), so the smoke suite's certificate step is required by the default URL, and `pnpm dev` needs the smoke root in `NODE_EXTRA_CA_CERTS` (`docs/testing.md`).
- **The casts of the token header** in the app-api's and the installer's transaction go: the regenerated client lists the header as optional and deprecated.
- **Not mergeable before HD's phase 1:** against HD `main` (`988a33b`) HD's health check and every caller would speak `https` to a plain HTTP listener, so neither stack would come up. The pull request stays a draft until HD #34 merges.
- **Readiness run** (2026-10-21, `commit-summary-healthydata-auth-w4-readiness.md`): on `a605148` against HD `06a295b`, a clean smoke stack with `/health` reporting `authentication.mode: enforced` and `tls.mode: required`, the smoke suite 101/101 with the enforcement steps required and none skipped, the GUI suite 103/103, and HD's audit log showing every app-api write on its bearer credential, without the token and with no `403` but the smoke suite's deliberate one. Confirmed in HD's pull request #34, with two remarks that do not block it (three operations without a success response in HD's OpenAPI document, which HD restored in `a610277`; a deprecation warning of node-postgres in HD's log).

**The removal of the token** (2026-10-22, branch `chore/healthydata-token-removed`, `commit-summary-healthydata-token-removed.md`), prepared against HD's pull request #35 (`chore/remove-mutation-token` at `9cf9e21`), which removes `TRIPLE_MUTATION_TOKEN` and the header and refuses to start when the variable is set; merged the same day as it:

- The contract snapshot and the generated client regenerated from `9cf9e21`: `POST /triples/transaction` has no `x-triple-mutation-token` parameter any more.
- The app-api and the installer no longer read `HEALTHYDATA_MUTATION_TOKEN` or send the header. The app-api's local refusal of a transaction without token and credential (`MutationTokenMissing`) goes: without a credential, HD answers `401` to every call but `/health`, which is `WritesDisabled` on a write, `StorageUnavailable` on a read, and HD down in `GET /api/health`, as ADR-0015 maps it. The installer still refuses a replacement without its credential before calling HD.
- The tests' fakes of HD lose the token; documentation (`AGENTS.md`, development agreements §2, ADR-0014, ADR-0015, `docs/testing.md`, `infra/docker/README.md`) says that HD has no token any more.
- The preview is updated with a plain `pnpm stack:preview:update` on the merge day, with the dataset fingerprint before and after; it set no token since W4.

### W5 `healthydata-mtls` (both stacks, client package, app-api, installer, test scripts): HD phase 1b

Two halves, in HD's order.

- **PostgreSQL first**, in two steps, because WebArchi's HD image runs `NODE_ENV=production` and HD's phase 1b.1 refuses `DB_SSL_MODE` `disable` and `require` there, `DB_SSL=true` alone included (its precedence: `DB_SSL_MODE` over the deprecated `DB_SSL`, whose `true` means `require`, over the default `verify-full`). The stacks must therefore give HD `verify-full` and its certificate *before* HD merges 1b.1, while HD `main`, which ignores the `DB_SSL_*` variables, still logs in with `DB_SSL=true` and the password.
  - **W5a, compatible with both** (branch `feat/healthydata-db-cert`, built 2026-10-23; `commit-summary-healthydata-auth-w5a.md`). A sidecar `healthydata-db-cert` in HD's host group (the same `healthydata_api_certs` volume, `CERT_NAME: db-client`, so `db-client.crt` and `db-client.key` next to HD's server certificate), CN `onedb`, DNS SAN `onedb.webarchi-<stack>.test`. HD gets `DB_SSL_MODE=verify-full`, `DB_SSL_CA=/certs/root_ca.crt`, `DB_SSL_CERT=/certs/db-client.crt`, `DB_SSL_KEY=/certs/db-client.key` and waits for that sidecar; `DB_SSL=true` and `DB_PASSWORD` stay. `DB_SSL_SERVERNAME` is not set: `DB_HOST` is the certificate's DNS name. The schema service presents its own sidecar's certificate (`PGSSLCERT`, `PGSSLKEY`), whose subject becomes `onedb` with the same SAN; `PGPASSWORD` stays. `pg_hba.conf` is unchanged (a password, with or without TLS), so HD `main` keeps working; PostgreSQL verifies a presented certificate against its `ssl_ca_file` already. The smoke suite checks HD's `/health` `database.ssl` once HD reports it, and `pg_stat_ssl` (every TCP connection of `onedb` over TLS, with `CN=onedb` once HD reports `database.ssl`). `WEBARCHI_DB_CERT_DURATION` shortens the client certificate alone in the smoke stack, for the renewal test.
  - **W5b, the switch, after HD merges 1b.1** (branch `feat/healthydata-db-mtls`, built 2026-10-23 as a draft pull request; `commit-summary-healthydata-auth-w5b.md`). `pg_hba.conf` in both stacks from HD's template `scripts/pki/pg-hba.sh` and its init script `docker/postgres/initdb/30-pg-hba.sh` (both copied byte-identical into `infra/docker/pki/`, baked into the PostgreSQL image, the init script executable) with the fixed `net-db` subnet as `API_HOST_CIDR`, `PG_HBA_API_USER: onedb`, `PG_HBA_API_METHOD: cert`, `PG_HBA_LOCAL_METHOD: trust`: `local all all trust` (for `docker exec psql` inside the container only), `hostssl onedb onedb <net-db subnet> cert`, `hostnossl all all 0.0.0.0/0 reject` and `::/0 reject`. `DB_PASSWORD` and `DB_SSL` leave HD, `PGPASSWORD` leaves the schema service; `POSTGRES_PASSWORD` stays for the image's initialisation (W6 moves it to `.env`). The smoke suite requires HD's `database.ssl`, `CN=onedb` on every connection in `pg_stat_ssl`, the rules of `pg_hba_file_rules`, and two refused logins (without TLS; with TLS and the password but no certificate). An init script writes `pg_hba.conf` only on an empty volume, so the preview gets a one-time, conservative replacement of the file *before* its W5b update (place it, check `pg_hba_file_rules`, `pg_reload_conf()`, the dataset fingerprint before and after; `infra/docker/README.md` and W5b's commit summary), and a smoke stack from before W5b needs `pnpm stack:test:down` first.
  - **The role and the schema service (decided in W5a).** The plan named the client certificate `onedb_api` and a separate `hostssl onedb onedb_owner … cert` line; HD's contract for 1b.1 keeps HD on the role `onedb` until its phase 2, so the certificate's CN is `onedb` and `pg_hba.conf` has one `cert` line for `onedb` from `net-db`. The schema service also logs in as `onedb` from `net-db`, and the first matching line of `pg_hba.conf` decides, so it needs a client certificate with CN `onedb` too. Its own sidecar issues it (subject `onedb` instead of `onedb_owner` until W6), rather than sharing HD's key or keeping a password line: no key leaves a host group, and no password line stays for the owner. W6 changes the schema service's subject to `onedb_owner` and HD's to `onedb_api`, with HD's role files and the matching `pg_hba.conf` lines (`PG_HBA_API_USER`, `ADMIN_HOST_CIDR` with `PG_HBA_OWNER_USER`).
  - Every client certificate carries an explicit DNS SAN (`onedb.webarchi-<stack>.test`), because a role name is no DNS name (`onedb_api`, `onedb_owner` have an underscore) and the certificate policy below allows names.
- **Then WebArchi's clients.** The sidecars `app-api-cert` (CN `webarchi-app-api`) and `semantic-install-cert` (CN `webarchi-installer`) exist since W0; their certificates are now presented. New: `smoke-cert` (CN `webarchi-smoke`, exported to `.cache/pki/<stack>/` for the host scripts). `createHealthyDataApi` gets `clientCertificate: { certFile, keyFile }` and re-reads the files per request (or on change), since the sidecar replaces them daily; `openapi-fetch` needs a custom `fetch` with an `https.Agent`/undici `Agent` carrying `cert`, `key`, `ca`. The app-api, the installer CLI and the test scripts get the matching options (`HEALTHYDATA_CLIENT_CERT_FILE`, `HEALTHYDATA_CLIENT_KEY_FILE`, the installer and smoke equivalents). HD's `AUTH_CLIENTS` entries gain `certificateSubject` equal to the id; `TLS_CLIENT_CERT=optional` in both stacks; the audit line shows `credential: certificate`; then `required` and the `secretHashes` are removed. An X.509 policy on the authority level of each stack's CA (`authority.policy` in `config/ca.json`; a self-hosted step-ca ignores provisioner-level policies) allows exactly the CNs and DNS names of that stack: the three client ids, the server names of W0, the database roles (`onedb` until HD's phase 2, then `onedb_api` and `onedb_owner`), whose certificates carry an explicit DNS SAN such as `onedb.webarchi-<stack>.test`, because a role name is not a DNS name. HD's `DB_HOST` stays the certificate's DNS name: node-postgres verifies against it, and a `servername` override works for an IP address only.
- **Tests:** client package unit tests with a test CA generated by `openssl` (certificate presented, files re-read after replacement, server certificate verified against `ca`); smoke steps: under `optional`, a certificate-only request succeeds and a bearer-only request succeeds; under `required`, bearer-only is `401`; the installer deletes and inserts shapes with its certificate.
- **Documentation:** ADR-0015 (certificates per client, the transition), `docs/testing.md` (where the client certificates are, how to inspect them), `infra/docker/README.md`.

### W6 `healthydata-db-roles-and-secrets` (both stacks): HD phase 2

- The `healthydata-schema` service applies HD's `sql/OneDB Owner Role.sql` and `sql/OneDB API Role.sql` after the schema on every start (both idempotent), then runs the schema as `onedb_owner` with the `schema-cert` sidecar's client certificate. HD runs as `onedb_api`. The bootstrap superuser `onedb` keeps its password in `.env` (`${VAR:?}`) and loses its network `pg_hba` line.
- `POSTGRES_PASSWORD`, the CA provisioner password and, until W5 `required`, `AUTH_CLIENTS` come from `.env` with `${VAR:?}`; `scripts/stack.mjs` writes the preview `.env` from `.cache/`. The smoke stack keeps fixed values that are not secret. `webarchi-smoke` and `webarchi-preview` leave the compose files.
- The owner is no longer the superuser; HD's plan accepts the superuser owner for development stacks, so this is hygiene, done because the stacks are the only deployment WebArchi has today and should match the production layout of section 4.9.
- **Tests:** stack smoke step: `onedb_api` cannot `CREATE TABLE`; the schema service runs twice without error; fingerprints equal.

### W7 `end-user-authentication` (iteration 20)

- OIDC, roles per model and authorisation in the app-api, as planned. `x-on-behalf-of` then carries the OIDC subject instead of `actor/local`.
- Until then, the preview on the local network (`5273`) lets anyone on that network read and change models (finding D1).

### 4.9 Production layout: HD, PostgreSQL and the app-api on separate hosts

WebArchi has no production deployment yet; the stacks are built so that the same configuration moves to hosts without redesign.

- **Hosts:** app-api (with the web behind nginx), HD, PostgreSQL, and a CA host (or the CA on the HD host; never on the PostgreSQL host). Each has a DNS name; certificates carry those names, never IP addresses. `HEALTHYDATA_URL=https://healthydata.<domain>`; HD's `DB_HOST=postgres.<domain>`.
- **Firewall per hop:** app-api host → HD `:3000` only; HD host → PostgreSQL `:5432` only; all three → CA `:9000`; nothing else inbound. `pg_hba.conf` repeats the restriction with the HD host's address as `API_HOST_CIDR`. This is the `net-api`/`net-db`/`net-ca` layout of W0 with real networks; the compose networks map one to one onto firewall rules.
- **Certificates on hosts:** the `step` CLI with the `cert-renewer@.timer` systemd units from the step documentation (renew at two-thirds of 24 hours, every 15 minutes checked); PostgreSQL's unit reloads with `systemctl reload postgresql`; HD and the app-api reload their files themselves. The provisioner password is in the host's secret store.
- **CA:** root key offline after init; CA data backed up with the database; NTP on every host; an alert when a certificate has less than six hours left.
- **Migrations:** `sql/OneDB Postgres.sql` and the role files are applied from a migration host or pipeline as `onedb_owner` with its own certificate; neither HD nor the app-api holds that role.
- **The installer** (`semantic-install`) runs from the migration host or pipeline too, with its certificate (`webarchi-installer`); the app-api holds the runtime certificate only. This is the production form of decision 6.1.

## 5. Order relative to HealthyData

| Moment | HealthyData | WebArchi |
| --- | --- | --- |
| Now | Pull request #31 (ADR and plan) open | This note; the decisions of section 6 |
| Before HD phase 0 and 1 merge | Phase 0 and 1 in pull requests | W0, W1, W2 and W3 on `main`: the CA runs, the root is trusted, the header is sent and ignored. W4 prepared against the phase 1 branch. Readiness confirmed in HD's pull request after a smoke and GUI run against that branch (`WEBARCHI_HEALTHYDATA_REF`). |
| HD phase 1 merges | `main` enforces TLS and credentials | W4 merged the same day; stacks and CI stay green; the preview is updated with its data kept |
| HD removes the deprecated token | separate pull request (#35), after confirmation | The token variables and the header parameter go, merged the same day (`chore/healthydata-token-removed`) |
| HD phase 1b | `verify-full` and `cert` towards PostgreSQL; `TLS_CLIENT_CERT` `optional` → `required` | W5, in the same two halves; readiness confirmed again; W4 repeated for the `mutualTLS` scheme |
| HD phase 2 | roles without passwords, secrets | W6 |
| Iteration 20 | none | W7 |

Coordination: HD's plan commits to merging a phase only after every known consumer has confirmed readiness in the pull request: a CA in the consumer's stacks, HD's URL on `https` with the root trusted by every caller, credentials for every caller on `main`, the HD-facing suites green against the phase branch, and the contract snapshot regenerated from that branch. For WebArchi that means W0 to W3 on `main`, a run of the smoke and GUI suites against a stack whose HD is the phase branch, W4 prepared from the same branch, and the result reported in the HD pull request. HD removes `TRIPLE_MUTATION_TOKEN`, `DB_SSL`, the header and, after 1b, bearer secrets only after the consumers confirm they no longer use them. Reporting in the HD pull request needs the user's approval (`AGENTS.md`, changes to HealthyData).

## 6. Decisions

### Taken on 2026-10-19

| # | Decision | Choice | Consequence |
| --- | --- | --- | --- |
| 6.1 | Clients and scopes | One client per caller with the least scopes: `webarchi-app-api` (`triples:read`, `triples:write`, `triples:transaction`, `validation:read`), `webarchi-installer` (all), `webarchi-smoke` (all) | W1, W2, W5 as written |
| 6.2 | `x-on-behalf-of` | The app-api sends the actor IRI of the provenance now; the OIDC subject replaces it in iteration 20 | W1 |
| 6.3 | Preview secrets | Generated by `scripts/stack.mjs` into `.cache/`; fixed, documented values for the smoke stack | W2 |
| 6.4 | Contract snapshot timing | W4 prepared against HD's phase 1 branch and merged the day HD merges | W4, section 5 |
| 6.5 | Network exposure | HD, the app-api, PostgreSQL and the CA are not on the network (`127.0.0.1` or unpublished); **the preview web stays on the LAN** (`5273`) for functional testing | W0; the risk (anyone on the LAN can change models until iteration 20) is recorded in D1 and ADR-0015 |
| 6.6 | The CA in the stacks | One step-ca per stack: ephemeral in the smoke stack, persistent and backed up in the preview | W0 can start |
| 6.7 | `NODE_ENV` of the HD image | Keep `production` | W0, W2 |

### Original proposals and alternatives


1. **Clients and scopes.** Proposal:
   - `webarchi-app-api` without `shapes:write` and without `validation:audit`;
   - `webarchi-installer` with all scopes;
   - `webarchi-smoke` for the test scripts.

   A leaked app-api secret then cannot change the ArchiMate model that every write is validated against. The installer is already a separate one-shot service, the "deployment pipeline" of the ADR. Alternative: one client with all scopes; simpler, against the purpose of the ADR.
2. **`x-on-behalf-of`.** Proposal: send the actor IRI of the provenance now (`actor/local`), so HD's audit line and WebArchi's provenance name the same actor; the OIDC subject replaces it in iteration 20. Alternative: send nothing until iteration 20.
3. **Preview secrets.** Proposal: generated by `scripts/stack.mjs` into `.cache/`, as the mutation token is now. Alternative: an `.env` file kept by hand.
4. **Contract snapshot timing.** Proposal: prepare W4 against HD's phase 1 branch and merge it the day HD merges. Alternative: accept one red daily CI run and regenerate afterwards.
5. **The preview on the local network until iteration 20.** Proposal: keep it, as the user asked on 2026-10-15, and record the risk in ADR-0015. Alternative: back to `127.0.0.1` until end users authenticate.
6. **The CA in WebArchi's stacks.** Proposal: a step-ca service per stack (ephemeral in the smoke stack, persistent and backed up in the preview), with sidecars per certificate, copied from HD's reference pattern. Alternative: a single CA for both stacks on the development machine; rejected by HD's rule of one CA per environment.
7. **`NODE_ENV` of the HD image.** Proposal: keep `production` in `infra/docker/healthydata.Dockerfile`; it is the stricter setting and costs nothing once W0 and W2 are in place. Alternative: `development`, which would allow HD's switches but make the stacks differ from production.

## 7. Findings

- **D1** The preview web is reachable on the local network (`5273`) without authentication of end users. Anyone on that network can read, change and delete models through the app-api. HD's ADR requires the application to authorise its end users; WebArchi does so only from iteration 20. See decision 6.5.
- **D2** The stacks and the daily CI follow HD `main` automatically. A merge of HD phase 1 reaches WebArchi on the next stack start or the next morning, without a WebArchi change. W1 to W3 therefore have to come first.
- **D3** ADR-0014 maps a missing token to `503 WritesDisabled`. With client credentials a missing credential concerns reads as well. W1 extends the mapping, so that a misconfigured app-api reports itself instead of failing per request.
- **D4** The `healthydata-schema` service runs the schema as the owner on every start. That already matches the ADR (schema by a migrator, not by the HD process) and makes it the natural place for the runtime role of phase 2.

## 8. Risks

- **Order:** if HD phase 1 merges before W1 to W3, the next stack start and the daily CI fail, and the preview cannot be updated. See section 5.
- **Shape detection:** HD treats a triple on an existing shape subject as a shape change. If the app-api ever writes one, it gets `403`. The full suites prove that it does not, against HD's phase 1 and **with the app-api's mutation token removed**: while the token goes along, HD's phase 1 adds `shapes:write` to the caller on `POST /triples/transaction` (found in the review of W1 to W3), so the proof then covers the batch path only. W4 removes the token from the app-api.
- **Contract:** the generated client follows HD's OpenAPI. The bearer scheme and the deprecation change the snapshot, and the removal of the header later changes the generated types. Both are handled in W4.
- **Secrets:** the preview gets three more secrets in `.cache/`, plus the CA provisioner password and the CA fingerprint. They stay ignored and never appear in commits, messages or logs.
- **Clock and renewal:** 24-hour certificates renew at 16 hours. A stack that is stopped for more than a day starts with expired certificates; the sidecars request new ones at start (`step ca certificate`, not `renew`), which W0's entrypoint handles. The development machine needs NTP.
- **CA down:** HD, PostgreSQL and the app-api keep working with their current certificates until expiry; renewal retries every minute. The preview's CA volume is in the backup.
- **Interim `DB_SSL=true` without verification** (HD's own connection only, W0 until HD's phase 1b image; the schema service verifies from W0 on): encrypts, does not verify. Acceptable on the compose network for the transition, recorded here so it is not forgotten.

## 9. Review additions (2026-10-19)

The claims of sections 2 and 3 were checked against the code; the corrections are applied above (the health probe outside `send()`, the installer client in the test scripts, the HD image's `NODE_ENV`, the contract check). HD extended its plan the same day; the consequences are in sections 1, 4 and 5. Further findings:

- **D5 WebArchi's HD image sets `NODE_ENV=production`** (`infra/docker/healthydata.Dockerfile`). HD derives "production" from that variable, so HD's development-only switches (`AUTH_DISABLED`) do not apply, and HD's own `docker-compose.yml`, `Dockerfile` and `.env.example` reach WebArchi in no way: every new HD variable is WebArchi's to set in its compose files. Either keep `production` and treat the stacks as production-like (clients always configured, which W2 does), or switch the image to `development` deliberately. Proposal: keep `production`; it is the stricter setting and costs nothing once W2 is in place.
- **D6 The installer deletes shapes.** `install.ts` tracks `sh:NodeShape` and `sh:PropertyShape` and removes stale shape triples through `POST /triples/transaction`. The installer client needs `shapes:write` for that path as well; HD's check covers deletions in a transaction, so no extra HD work.
- **D7 Nothing parses HD's `/health` body.** The app-api (`client.ts:305-310`), the compose health checks and the smoke suite look at the status only. `/health` must stay unauthenticated, which HD's plan guarantees, and the new `authentication.mode` field is available to W3 without breaking anything.
- **D8 The contract check is whole-text.** See W4: any change in `securitySchemes`, `security` or `deprecated` fails the daily CI, not only path or schema changes.
- **D9 Unused HD routes.** The app-api calls six HD routes; `POST /triples`, `GET /triples/{tripleId}`, the `GET /triples/subjects/*` reads and the `/validation/subjects/*` routes are in the snapshot but unused. `POST /validation/dataset` is used only by the installer and the test scripts. The scope sets of decision 6.1 follow from this and are confirmed: the app-api client needs `triples:read`, `triples:write`, `triples:transaction` and `validation:read` only.

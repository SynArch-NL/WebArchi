# Commit summary: HealthyData authentication W0, the CA in both stacks

## Scope

Workset W0 `healthydata-pki` of [healthydata-authentication-plan.md](../healthydata-authentication-plan.md), on branch `feat/healthydata-pki` from `main` at `aa8342b`: each Docker stack gets its own step-ca, a certificate sidecar per process, PostgreSQL over TLS, and a layout as if its processes ran on separate hosts. It prepares HealthyData's phase 0 (PKI) and the TLS part of its phase 1. HealthyData stays on plain HTTP; nothing in the app-api, the web, the installer or the data changes. The pattern and the scripts are HealthyData's phase 0, pull request [SynArch-NL/HealthyData#32](https://github.com/SynArch-NL/HealthyData/pull/32) (branch `feat/pki-phase-0`, `3d6b93f`), which is still open.

## Changes

- **Scripts copied from HealthyData:** `infra/docker/pki/issue-and-renew.sh` (the sidecar entrypoint) and `infra/docker/pki/wait-for-files.sh` (PostgreSQL's entrypoint wrapper), byte for byte from HealthyData's `scripts/pki/` at `3d6b93f` (unchanged since `e4a964a`). They must be copied again if pull request #32 changes them in review; `infra/docker/README.md` gives the `diff` commands.
- **Images:** `infra/docker/cert-sidecar.Dockerfile` (`smallstep/step-cli:0.31.0` with the sidecar script) and `infra/docker/postgres.Dockerfile` (`postgres:16-alpine` with the wrapper). HealthyData's stack bind-mounts the scripts; WebArchi bakes them in, because a sidecar runs its script again on every restart and a running stack (the preview above all) must not depend on the branch that the working copy has checked out. WebArchi's long-running containers had no bind mounts before, and have none now.
- **Both compose files** (`docker-compose.test.yml`, `docker-compose.preview.yml`):
  - the services `ca` (`smallstep/step-ca:0.30.2`, provisioner `webarchi`, volume `ca_data`) and the one-shot `ca-fingerprint`;
  - the sidecars `healthydata-postgres-cert`, `healthydata-schema-cert`, `healthydata-api-cert`, `semantic-install-cert` and `app-api-cert`, each with its own `*_certs` volume, as `root`, `restart: unless-stopped`, with the script's health check;
  - PostgreSQL with `ssl=on`, `init: true`, `wait-for-files.sh`, its sidecar in its PID namespace reloading it with SIGHUP (`RELOAD_PROCESS: postgres`, `CERT_OWNER: "70:70"`), and no published port (5443 and 5442 are gone);
  - `healthydata-schema` with `PGSSLMODE=verify-full` against its own host group's root; HealthyData with `DB_SSL=true`, `TLS_CERT_FILE` and `TLS_KEY_FILE` (ignored until its phase 1); `NODE_EXTRA_CA_CERTS` on the installer and the app-api;
  - the networks `net-ca` and `net-db` (internal), `net-api` and `net-web`, with fixed subnets `10.231.11.0/24` to `10.231.18.0/24` (smoke odd, preview even; checked with `docker network inspect`: no Docker network on this machine used `10.231.0.0/16`);
  - the aliases `ca.`, `postgres.` and `healthydata.webarchi-<stack>.test`, used by `DB_HOST`, `PGHOST` and `HEALTHYDATA_API_BASE_URL`;
  - the provisioner password as the Compose secret `ca_provisioner_password` from `WEBARCHI_CA_PROVISIONER_PASSWORD`.
- **`scripts/lib/pki.mjs`** (new): the smoke stack's fixed, non-secret provisioner password; the preview's password, generated once into `.cache/preview-ca-password` (mode `0600`, an empty file refused); the root fingerprint (SHA-256 of the DER form, only for exactly one self-signed CA certificate); the preview's pin in `.cache/preview-ca-fingerprint` and its comparison; the export of the root to `.cache/pki/<preview|smoke>/root_ca.crt` with `root_ca.fingerprint`; forgetting a stack's CA when its volumes go.
- **`scripts/stack.mjs`:** `up` and `update` start the CA alone first, read its root, compare it with the preview's pin (or pin it at the first start) and stop before anything else changes when it differs, export the root, and then start the stack with the pin as `WEBARCHI_CA_FINGERPRINT`. Every compose call gets the provisioner password. `stack:test:down`, `stack:preview:destroy` and `reset` forget the CA.
- **`scripts/lib/healthydata.mjs`, `healthydata-check.mjs`, `healthydata-sync.mjs`:** `WEBARCHI_HEALTHYDATA_REF=<branch>` lets the smoke stack, the sync, the check and the smoke suite's revision step follow a HealthyData branch instead of `main`, for the readiness run that HealthyData asks of its consumers before it merges a phase. A value that is not a branch name is refused before it reaches git; the preview always follows `main` and `scripts/stack.mjs` refuses the variable for it.
- **CI:** the step that collects the container logs on a failure sets the variables that Compose needs; without them it already wrote only an interpolation error.
- **Documentation:** `infra/docker/README.md` (new: the files, the copied scripts, host groups, networks, the CA, trust and fingerprint, the sidecars, PostgreSQL, inspecting, testing renewal); `docs/testing.md` (PostgreSQL no longer published, the services and the CA of a stack, the readiness run, CI); development agreements §10; `AGENTS.md` (the two PostgreSQL lines: not published, with the `psql` command instead; a factual change of the environment description, called out in the pull request); the W0 section of the plan, rewritten as built, with "Corrections from HD's phase 0" and WebArchi's own deviations, and the W5 text on the certificate policy and `DB_HOST`; `docs/todo.md`.

## Deviations from the plan, and why

The plan's W0 text is corrected in the plan itself (section 4, "Corrections from HD's phase 0"). In short:

- PostgreSQL starts before its sidecar (`pid: "service:…"`), so it waits for the files with `wait-for-files.sh`; it needs `init: true`; the reload is `RELOAD_PROCESS: postgres`, not `kill -HUP 1`.
- The sidecars issue on every start and exit when their certificate has expired; the password is a Compose secret from the environment; the fingerprint has two sources in both stacks (`ca-fingerprint` and, in the preview, the pin that `scripts/stack.mjs` writes before any sidecar starts).
- The certificate policy lives on the authority level (self-hosted step-ca ignores provisioner-level policies), and node-postgres verifies against `DB_HOST` (both W5).
- The smoke CA's volume is a named one removed by `stack:test:down`, because Compose keeps anonymous volumes when it recreates a container.
- WebArchi's own: the service names stay; the scripts are baked into images; the client host groups get their sidecars in W0 for their trust in the root, with the subjects of W5 (`webarchi-app-api`, `webarchi-installer`) and W6 (`onedb_owner` with the SAN `onedb-owner.webarchi-<stack>.test`); the health checks stay on HTTP until HealthyData serves TLS (W4); `pg_hba.conf` stays the image's default until W5, as planned.

No Archi source was ported.

## Validation

HealthyData `main` `c4ecffd` (2026-10-19) for all stack tests; its code is that of `a7c0f3a`.

- `pnpm check` (generators, typecheck, lint, formatting, architecture rules, unit and performance tests): green (188 test files with 2,229 tests, and the 10 performance tests).
- New unit tests: `scripts/lib/pki.test.mjs` (17: the fingerprint equals `openssl x509 -outform der | sha256sum` of a test root made with `openssl`, CRLF and surrounding text, refusal of no, two, or a non-root certificate; normalisation; pin, accept and refuse with both fingerprints in the message; a damaged pin; the passwords; export and forgetting) and 7 more in `scripts/lib/healthydata.test.mjs` (the branch from the variable, refused names, the preview kept on `main`, messages naming the branch).
- Static: `docker compose config -q` of both compose files; the resolved configuration of the sidecars checked (anchors merged, volumes, secrets, `pid`).
- **The upgrade path, as the preview will take it:** the running smoke stack (HealthyData `a7c0f3a`, without W0, 24,224 triples) was brought to W0 with `pnpm stack:test:up`, keeping its PostgreSQL volume. Dataset fingerprint (`datasetFingerprint` of `tests/integration/read-smoke.mjs`) before and after: equal, 24,224 triples, highest ID 24,224, SHA-256 `205ac35f…a413d`. The installer reported 0 inserted, 0 deleted.
- On that stack:
  - the CA and the five sidecars healthy; the exported root's fingerprint (`openssl x509 -outform der | sha256sum`) equals the one `ca-fingerprint` handed on and the sidecars logged;
  - HealthyData's and PostgreSQL's certificates chain to the exported root (`openssl verify -CAfile .cache/pki/smoke/root_ca.crt -untrusted …`: OK), with the planned subjects and SANs, valid 24 hours;
  - PostgreSQL: PID 1 is `docker-init`, the postmaster its child; the files belong to `70:70`, the key `0600`; HealthyData's connection is TLSv1.3 from `10.231.11.3` (`pg_stat_ssl`); the schema service ran with `verify-full` (exit 0);
  - from HealthyData's host group with `pg` and `/certs/root_ca.crt`: `verify-full` by name succeeds (TLSv1.3); the wrong name and a missing root are refused; a connection without TLS is still accepted, as planned for W0 (W5 refuses it); from the database host group, `psql "host=postgres.webarchi-smoke.test … sslmode=verify-full"` succeeds;
  - `127.0.0.1:5443` refuses connections; the CA and PostgreSQL publish nothing; the app-api resolves `healthydata.webarchi-smoke.test` but neither `postgres.` nor `ca.webarchi-smoke.test`; the web cannot resolve HealthyData;
  - the app-api runs as `node` with `NODE_EXTRA_CA_CERTS` readable, and starts without a certificate warning.
- **Renewal:** `WEBARCHI_CERT_DURATION=10m pnpm stack:test:up` recreated the sidecars only. PostgreSQL was not restarted and logged nothing but `received SIGHUP` (the sidecar now finds the running postmaster); HealthyData's existing connection stayed. After six minutes both sidecars logged `renewed certificate`, PostgreSQL's sidecar sent SIGHUP, PostgreSQL reloaded, a new `verify-full` connection got the renewed certificate, and the connections from before stayed open.
- **Clean run:** `pnpm stack:test:down` (all volumes removed, the CA's included, and `.cache/pki/smoke/` forgotten) and `pnpm stack:test:up`: a new CA with a new root, every service healthy, HealthyData's certificate chaining to the new exported root, HealthyData over TLSv1.3, the schema service exiting 0 with `verify-full`. On that stack:
  - `pnpm smoke:integration`: 98/98 steps passed;
  - `pnpm test:gui`: 101 of 103 passed in the full run; the two that failed, both in `specs/diagram-editing.spec.ts` (a figure dragged with the mouse ended at another position than expected: "moves a figure by dragging…" and "drags a figure into another group…"), passed when the spec ran again on its own (11/11). They drive the browser's drag on the canvas, which W0 does not touch; the full run took 23.7 minutes on this machine and those two tests took 18 to 21 s against 11 to 12 s in the rerun. Recorded as a timing-sensitive pair to watch, not fixed here.
- Not done: the preview (left untouched; its rollout is below); a readiness run against HealthyData's `feat/pki-phase-0` (HealthyData's phase 0 changes no HealthyData code); an HTTPS call through `NODE_EXTRA_CA_CERTS`, which needs HealthyData's phase 1 listener (W4).

## Preview rollout (after the user's approval)

The preview was not touched by this workset. The update is conservative: PostgreSQL's data volume is kept, and PostgreSQL, HealthyData, the installer, the app-api and the web are recreated, as on every update. Steps, from the repository root on the merged `main` (or this branch), with nothing else running against the preview:

1. Note the state: `git status` clean; the profile the preview should keep (it last installed `empty`; there is no `.cache/preview-install-profile` on this machine, see `docs/todo.md`).
2. Fingerprint before:

   ```bash
   node --input-type=module -e "const { datasetFingerprint } = await import('./tests/integration/read-smoke.mjs'); console.log(JSON.stringify(await datasetFingerprint('http://localhost:3010')))"
   curl -s http://localhost:3200/api/models
   ```

3. `pnpm stack:preview:update` (add `-- --profile demo` only if the demo model is wanted). It generates `.cache/preview-ca-password`, starts the new CA (volume `webarchi-preview_ca_data`), pins `.cache/preview-ca-fingerprint`, exports `.cache/pki/preview/root_ca.crt`, builds the new images, and recreates the services with TLS. The old network `webarchi-preview_default` stays unused until a `down`.
4. Fingerprint after (step 2 again): it must equal the one before. Then `pnpm healthydata:check preview`, `docker ps --filter label=com.docker.compose.project=webarchi-preview` (all healthy), and `docker exec webarchi-preview-healthydata-postgres-1 psql -U onedb -d onedb -c 'SELECT a.client_addr, s.ssl, s.version FROM pg_stat_activity a JOIN pg_stat_ssl s USING (pid) WHERE a.client_addr IS NOT NULL'` (HealthyData over TLS); the GUI on `5273` opens a model.
5. Keep `.cache/preview-ca-password` and `.cache/preview-ca-fingerprint` with the preview's volumes, outside Git. Never paste the first log of `webarchi-preview-ca-1`: it holds the provisioner password.

Way back, should it be needed: check out the earlier `main` and run `pnpm stack:preview:update`. PostgreSQL then starts without TLS on its kept volume; the CA and the sidecars become orphans that `--remove-orphans` removes; their volumes stay, unused.

## Known limitations and follow-up

- The scripts are copies of an open HealthyData pull request; when #32 changes them in review, copy them again (W0 follow-up) and repeat the smoke checks.
- `pg_hba.conf` still accepts connections without TLS from `net-db` until W5.
- HealthyData's own connection encrypts but does not verify (`DB_SSL=true`) until its phase 1b image (W5).
- The health checks and `HEALTHYDATA_API_BASE_URL` stay on HTTP until HealthyData's phase 1 (W4, the same day).
- There is no preview backup procedure; when one is made, it includes `ca_data` and the two `.cache/preview-ca-*` files.
- The stack-level smoke steps for the certificate chain and PostgreSQL's `verify-full` from the test scripts are W3; W0 checked both by hand.

# Commit summary: the production stack

Closes #137.

## Scope

A production stack, `webarchi-production`, that a rollout can update without touching its data: its own Compose project, volumes, CA, and HealthyData, started and updated through package scripts only, with a read-only backup and a health check by exit code. The host, its reverse proxy, the public name in DNS, and running a rollout are not part of it: they are the environment's.

## Main changes

- **The stack** (`infra/docker/docker-compose.production.yml`): the preview's layout (CA, a certificate sidecar per process, PostgreSQL with W6's roles, a network per hop) without what only a development machine needs.
  - The web alone publishes a port, `127.0.0.1:5275`; the app-api and HealthyData publish none.
  - The web's certificate comes from the stack's own CA (`web-cert`, for `localhost` and `web.webarchi-production.test`) instead of an ACME sidecar. The reverse proxy on the host terminates TLS for the public name and verifies the web by the name `localhost` against the root that `up` exports to `.cache/pki/production/root_ca.crt`.
  - nginx trusts `net-web`'s gateway (`10.231.23.1`) for `X-Forwarded-For`, where every connection to the loopback port comes from, and the app-api trusts nginx's fixed address.
  - HSTS of a year for the public name, as the plan sets for production.
  - HealthyData has two clients, the app-api and the installer: no `webarchi-smoke` client for test scripts on the host (`PRODUCTION_CLIENT_IDS`).
  - The install profile is fixed to `empty` in the compose file; the session cookie is `webarchi_session_production`.
  - Subnets `10.231.20.0/24` to `10.231.23.0/24`, outside the development stacks' range, so that a test run fits beside them.
- **The commands** (`package.json`, `scripts/stack.mjs`): `stack:prod:up`, `stack:prod:update`, `stack:prod:stop`, `stack:prod:status`, and `stack:prod:backup`; no `down`, `destroy`, `reset`, or `certificate`.
  - `up` and `update` need no stack lock, refuse `WEBARCHI_HEALTHYDATA_REF` and `--profile demo`, and build only a clean checkout (`git status --porcelain` empty) of a commit on `origin/main`, an earlier one (a rollback) included; `--allow-unmerged` lets a test run of the stack build a branch. They pin the CA's root as the preview does, skip the scripts' certificate, wait for the metamodel through the web, and end with the health check against the revision they built, failing the command when it fails.
- **`scripts/lib/production.mjs`**: the checkout check; the health check (every long-running service running and healthy, every one-shot service exited 0, the web's page, and the app-api's `/api/health` answering `ok` through the web, over TLS verified against the exported root); the backup (`pg_dump --format=custom` as the bootstrap superuser over the local socket, written under a temporary name with a SHA-256, read back by `pg_restore --list` before it gets its name, mode `0600` in a folder of mode `0700`, with a JSON description that names the revisions of the running HealthyData and app-api; `WEBARCHI_PRODUCTION_BACKUP_DIR` names another folder than `.cache/production-backups`).
- **The installation's values and secrets per stack**: `scripts/lib/production-settings.mjs` reads `.cache/production-settings` (`WEB_NAME`, the public name). The mail reader takes `.cache/production-mail-credentials`, with `https://<public-name>` as the default `PUBLIC_WEB_URL`. The generated secrets (CA password and pin, PostgreSQL's bootstrap password, session key, first admin's password) go to `.cache/production-*` through `stackFile` in `scripts/lib/secret-file.mjs`, which refuses an unknown stack. The helpers now return the smoke stack's fixed values for `test` only, where they did for every stack but the preview, so that production can never get one. `forgetCa` refuses the production stack. `healthyDataBranch` follows a requested branch for the smoke stack only.
- **Tests**: the production compose file against the scripts (services and their restart policies and health checks, the one published port, the fixed profile, nothing of a development machine, the subnets, the CA's policy, `AUTH_CLIENTS`, the trusted proxy and HSTS); the refused actions of `stack.mjs`, run as a process; the checkout check; the health check's verdicts; the backup with a stand-in for `docker` on the PATH (written, refused on a failed dump or an empty listing, nothing left behind); the settings; and the per-stack files of every generated secret.
- **Documentation**: `docs/testing.md` ("Production stack": the commands, the reverse proxy's part, the files, the backup, a rollout, a test run), `infra/docker/README.md` ("The production stack", and the trusted proxy), the development agreements (§10), `AGENTS.md` ("Docker environments", "HealthyData always follows the current `main`"), and a row in the ADR index for the choices.

## Archi

Nothing ported.

## Validation

- `pnpm check` (generation, types, lint, format, dependency rules, unit and performance tests).
- A test run of the production stack on a development machine, without `STACK_LOCK_DIR`, with HealthyData `main` at `6435479`, with example values (`WEB_NAME=webarchi.example.org`, `ADMIN_EMAIL=admin@example.org`) and `--allow-unmerged`:
  - `stack:prod:up` started it with the profile `empty` (17,483 triples of the semantic assets, no demo model) and ended healthy; Docker publishes `127.0.0.1:5275` alone.
  - Through the web, the first admin signed in, changed the generated first password, and created a model.
  - `stack:prod:backup` wrote a dump (21 tables' rows); a checksum of every table was equal before and after, and the dump restored into a scratch database gave the same checksums.
  - `stack:prod:update` of a newer commit rebuilt the stack, matched the pinned root, and ended healthy with the new revision; every table's checksum was unchanged, and the admin signed in with the changed password and found the model.
  - With `X-Forwarded-For: 198.51.100.23` the app-api logged `remoteAddress` `198.51.100.23`; with `203.0.113.9, 192.0.2.44` it logged `192.0.2.44`; without the header, the gateway.
  - HSTS of a year was sent for the public name, none for `localhost`; without the root, TLS to the web failed.
  - `update` refused a checkout with a change and, without the flag, a commit that is not on `origin/main`.
  - `stack:prod:status` exited 1 with the app-api stopped (`/api/health` answers 502 through the web) and with the stack stopped; `stack:prod:backup` refused while PostgreSQL was stopped; `stop` and `up` kept every table unchanged.
  - The test run was removed by hand afterwards.
- Not run: the smoke suite and the GUI tests. This change adds a stack and moves the files of the preview's generated secrets behind one helper, under the same names; the preview and the smoke stack keep their compose files, and the preview, running throughout, was untouched. Not tested: a real reverse proxy in front of the web (the proxy's hop was taken by `curl` with the exported root), and Docker on the production host.

## Known limitations and follow-up

- A restore is a manual step that these commands do not script, and the backups are not rotated; the dump does not hold the CA's volume or the `.cache/production-*` files, which go with the host's own backup. Iteration 22 holds "backup and restore of OneDB" ([#101](https://github.com/SynArch-NL/WebArchi/issues/101)).
- Every local process on the production host that reaches `127.0.0.1:5275` can name a client's address in `X-Forwarded-For`, as the preview behind a proxy can; acceptable on a host without untrusted local processes.
- No single sign-on yet: the provider's registration comes with workset O5 ([#123](https://github.com/SynArch-NL/WebArchi/issues/123)), for the preview first.

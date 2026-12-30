# Docker stacks

The two local stacks, `webarchi-preview` (`docker-compose.preview.yml`) and `webarchi-smoke` (`docker-compose.test.yml`), the production stack, `webarchi-production` (`docker-compose.production.yml`, "The production stack" below), and the demo beside it, `webarchi-demo` (`docker-compose.demo.yml`, "The demo stack" below), are started, updated and stopped only through `pnpm stack:*` (`scripts/stack.mjs`; `AGENTS.md`, development agreements §10). Ports, services and the smoke suite are described in [docs/testing.md](../../docs/testing.md); this file describes how the stacks are built, their PKI, and Trilibre's clients.

| File | Role |
| --- | --- |
| `docker-compose.preview.yml`, `docker-compose.test.yml` | The two stacks; they differ in names, ports, subnets, secrets and restart policies only |
| `docker-compose.production.yml` | The production stack: the preview's layout without the test scripts' client, the published ports of the app-api and Trilibre, and the ACME sidecar |
| `docker-compose.demo.yml` | The demo stack: production's file with other names, port, subnets, profile and cookie, and nothing else (`scripts/lib/demo-stack.test.mjs`) |
| `semantic-install.Dockerfile` | The one-shot installation of the semantic assets |
| `postgres.Dockerfile` | PostgreSQL 16 on Alpine with `pki/wait-for-files.sh`, `pki/pg-hba.sh` and the init scripts `pki/10-onedb-schema.sh`, `pki/20-onedb-roles.sh` (W6) and `pki/30-pg-hba.sh` |
| `cert-sidecar.Dockerfile` | `smallstep/step-cli` with `pki/issue-and-renew.sh` |
| `ca.Dockerfile` | `smallstep/step-ca` with `pki/ca-entrypoint.sh` (W5c) |
| `pki/issue-and-renew.sh`, `pki/wait-for-files.sh`, `pki/pg-hba.sh`, `pki/10-onedb-schema.sh`, `pki/20-onedb-roles.sh`, `pki/30-pg-hba.sh`, `pki/ca-entrypoint.sh` | Trilibre's PKI and init scripts, copied unchanged (below) |

Trilibre has no Dockerfile here: every stack builds Trilibre's reference image with Trilibre's own `Dockerfile`, from `.cache/healthydata`, and runs it as built, as the user `node` (uid:gid `1000:1000`), to whom the sidecars `healthydata-api-cert` and `healthydata-db-cert` hand the key files (`CERT_OWNER: '1000:1000'`; #536, [docs/testing.md](../../docs/testing.md), "Trilibre follows `main`").

## PKI

Trilibre's authentication plan (ADR 0001, phase 0) requires a certificate authority in every environment that runs Trilibre. The stacks follow Trilibre's pattern, documented in Trilibre's [`docs/operations/pki.md`](https://github.com/SynArch-NL/Trilibre/blob/main/docs/operations/pki.md), and WebArchi's plan ([docs/healthydata-authentication-plan.md](../../docs/healthydata-authentication-plan.md), workset W0). Trilibre serves its certificate from its phase 1: since W4 every caller reaches it at `https://` and verifies it against the stack's root, its health check included.

### The scripts, copied from Trilibre

`pki/issue-and-renew.sh` (the sidecar entrypoint) and `pki/wait-for-files.sh` (PostgreSQL's entrypoint wrapper) are Trilibre's [`scripts/pki/`](https://github.com/SynArch-NL/Trilibre/tree/main/scripts/pki) files, byte for byte. `wait-for-files.sh` is unchanged since Trilibre's phase 0 (`e4a964a`, pull request [SynArch-NL/Trilibre#32](https://github.com/SynArch-NL/Trilibre/pull/32)). `issue-and-renew.sh` was first copied in W5 from Trilibre's phase 1b.1 (pull request #37, branch `feat/db-mtls`, commit `5435395`): a sidecar now removes only its own leftover staging folders (`/certs/.issue.<CERT_NAME>.*`) when it starts, because two sidecars share Trilibre's volume since W5 (`healthydata-api-cert` and `healthydata-db-cert`), and the earlier version removed the other's folder while it was issuing (`open /certs/.issue.XXXX/crt: no such file or directory`, then `dependency failed to start`). Trilibre's `main` had that file from #37 (2026-10-24) until its commit `0eac3ab` (pull request #209), which changed a comment only (#533); the copy here is `main`'s since its pull request #344 (2026-12-28), which makes a stop signal end the sidecar at once (#62). The sidecars run it, not Trilibre. `pki/pg-hba.sh` (the `pg_hba.conf` template) and `pki/30-pg-hba.sh` (the init script that writes it, Trilibre's `docker/postgres/initdb/30-pg-hba.sh`) are copied the same way since W5, unchanged since `e4a964a` (Trilibre `main` at `b23f8a2` and `feat/db-mtls` at `5435395` have the same files). `pki/ca-entrypoint.sh` (the CA's entrypoint, which writes the certificate policy) is Trilibre's [`scripts/pki/ca-entrypoint.sh`](https://github.com/SynArch-NL/Trilibre/blob/main/scripts/pki/ca-entrypoint.sh) of its phase 1b.2 (pull request #39, branch `feat/client-certificates`, commit `4e19c1b`), copied in W5c; `main` has the same file since #39 (2026-10-24). It runs on the CA, not in Trilibre. `pki/10-onedb-schema.sh` (Trilibre's `docker/postgres/initdb/10-onedb-schema.sh`, which applies the schema, unchanged since `e4a964a`) and `pki/20-onedb-roles.sh` (its `docker/postgres/initdb/20-onedb-roles.sh`, which runs the role files of its phase 2) are copied the same way since W6, from Trilibre's branch `feat/database-roles` at `ef94281` (pull request #45); `main` has the same files since #45 (2026-10-28). Do not edit the scripts here. Every start and update of a stack compares the seven copies, byte for byte, with the files of the Trilibre commit that it has just synced and is about to build (`scripts/lib/healthydata-copies.mjs`, which lists each copy with Trilibre's path; #320). A copy that differs, or a file that Trilibre no longer has, stops the action before any container changes, with the difference; so does the daily CI run, which starts the smoke stack against the latest Trilibre `main`. When Trilibre changes one of them, copy it again in a pull request:

```bash
git -C .cache/healthydata show origin/main:scripts/pki/issue-and-renew.sh > infra/docker/pki/issue-and-renew.sh
```

The smoke stack on a readiness run against another Trilibre branch (`WEBARCHI_HEALTHYDATA_REF`) prints the difference as a warning and goes on: such a run tests that branch, and its results say nothing about `main`. `pki/acme-issue-and-renew.sh` is WebArchi's own and is compared with nothing.

The scripts are baked into three small images instead of being bind-mounted as in Trilibre's own stack: a sidecar runs its script again on every restart, and a running stack must not depend on the branch that the working copy happens to have checked out. `.gitattributes` keeps them on LF line endings on Windows as well.

### Host groups and networks

Each stack is laid out as if its processes ran on separate hosts. A host group is a process and its certificate sidecars (Trilibre has two); its `*_certs` volume is mounted by nobody else, and it reaches another host group only over a network.

| Host group | Sidecar | Certificate subject, SANs | Used for |
| --- | --- | --- | --- |
| `ca` (+ the one-shot `ca-fingerprint`) | none | | the stack's step-ca |
| `healthydata-postgres` | `healthydata-postgres-cert` | `postgres.webarchi-<stack>.test`; that name and `healthydata-postgres` | PostgreSQL's server certificate (`ssl=on`) |
| `healthydata-schema` | `healthydata-schema-cert` | `onedb_owner`; `onedb-owner.webarchi-<stack>.test` | the root, for `PGSSLMODE=verify-full`; the client certificate of the role `onedb_owner` (`PGSSLCERT`, `PGSSLKEY`), which the schema service logs in as since W6 (`onedb` in W5; below, "PostgreSQL") |
| `healthydata-api` | `healthydata-api-cert` | `healthydata.webarchi-<stack>.test`; that name, `healthydata-api`, `localhost` | the certificate and key of Trilibre's HTTPS listener (`TLS_CERT_FILE`, `TLS_KEY_FILE`, since W4), and the root for its health check and for PostgreSQL (`DB_SSL_CA`, W5) |
| | `healthydata-db-cert` (`CERT_NAME: db-client`, the same volume) | `onedb_api`; `onedb-api.webarchi-<stack>.test` | Trilibre's client certificate towards PostgreSQL (`DB_SSL_CERT`, `DB_SSL_KEY`, W5), with the CN of the role it logs in as: `onedb_api` since W6 and Trilibre's phase 2 (`onedb` in W5) |
| `semantic-install` | `semantic-install-cert` | `webarchi-installer`; `webarchi-installer.webarchi-<stack>.test` | the root (`NODE_EXTRA_CA_CERTS`); the installer's client certificate towards Trilibre (`HEALTHYDATA_INSTALL_CLIENT_CERT_FILE`, `HEALTHYDATA_INSTALL_CLIENT_KEY_FILE`, since W5c) |
| `app-api` | `app-api-cert` | `webarchi-app-api`; `webarchi-app-api.webarchi-<stack>.test` | the root (`NODE_EXTRA_CA_CERTS`); the app-api's client certificate towards Trilibre (`HEALTHYDATA_CLIENT_CERT_FILE`, `HEALTHYDATA_CLIENT_KEY_FILE`, since W5c) |
| the test scripts on this machine | `smoke-cert` | `webarchi-smoke`; `webarchi-smoke.webarchi-<stack>.test` | the test scripts' client certificate (W5c), which `scripts/stack.mjs` copies out to `.cache/pki/<smoke\|preview>/webarchi-smoke.crt` and `.key` |
| `web` (smoke) | `web-cert` | `web.webarchi-smoke.test`; that name and `localhost` | nginx's server certificate (`ssl_certificate`, `ssl_certificate_key`; ADR-0016), reloaded with SIGHUP after a renewal |
| `web` (preview) | `web-acme` (`acme-sidecar.Dockerfile`, lego) | the preview's DNS name (`WEB_NAME` of `.cache/preview-settings`), from Let's Encrypt | nginx's publicly trusted server certificate, obtained and renewed with the DNS-01 challenge through deSEC (below, "The web") |

| Network | Members | Smoke | Preview |
| --- | --- | --- | --- |
| `net-ca` (internal) | `ca` and every sidecar | `10.231.13.0/24` | `10.231.14.0/24` |
| `net-db` (internal) | `healthydata-postgres`, `healthydata-schema`, `healthydata-api` | `10.231.11.0/24` | `10.231.12.0/24` |
| `net-api` | `healthydata-api`, `semantic-install`, `app-api` | `10.231.15.0/24` | `10.231.16.0/24` |
| `net-web` | `app-api`, `web`, and in the preview `web-acme`, which reaches Let's Encrypt and deSEC through it | `10.231.17.0/24` | `10.231.18.0/24` |
| `net-mail` (smoke only) | `app-api`, `mailpit`, the stack's mail (ADR-0017) | `10.231.19.0/24` | |
| `net-sso` (smoke only) | `app-api`, `oidc-mock`, the mock OpenID Connect provider (iteration 20b), which has no certificate: plain HTTP, for the smoke stack alone | `10.231.10.0/24` (the range's last free subnet, even though even: the odd ones had run out) | |

WebArchi uses `10.231.10.0/24` to `10.231.19.0/24`; Trilibre's development stack uses `10.231.1.0/24` and the OneDB-Scheduler `10.231.20.0/24` to `10.231.29.0/24`. `docker network inspect` shows what else a machine uses. The network aliases `ca.`, `postgres.` and `healthydata.webarchi-<stack>.test` stand for the DNS names of production; Trilibre's `DB_HOST`, the schema service's `PGHOST` and `HEALTHYDATA_API_BASE_URL` use them. The app-api and the web are not on `net-db` and cannot reach PostgreSQL. PostgreSQL and the CA publish no port.

What the stacks cannot mimic: NTP is the machine's; the PostgreSQL sidecar's SIGHUP through a shared PID namespace stands for `systemctl reload postgresql`; the internal networks stand for firewalls.

### The CA

`smallstep/step-ca:0.30.2` with Trilibre's `ca-entrypoint.sh` (`ca.Dockerfile`, since W5c), with one JWK provisioner `webarchi`, initialised on an empty `ca_data` volume. Its provisioner password reaches the CA and the sidecars as the Compose secret `ca_provisioner_password`, from the variable `WEBARCHI_CA_PROVISIONER_PASSWORD` that `scripts/stack.mjs` sets (Compose refuses to start without it; an empty value would silently give no secret file).

| | Smoke | Preview |
| --- | --- | --- |
| CA volume | `ca_data`, removed by `pnpm stack:test:down` with the other volumes | `ca_data`, persistent; part of the preview's state, as the PostgreSQL volume is; removed only by `destroy` and `reset` |
| Provisioner password | fixed and not secret: `SMOKE_CA_PROVISIONER_PASSWORD` in `scripts/lib/pki.mjs` | generated once into `.cache/preview-ca-password` |
| Root fingerprint | handed on by `ca-fingerprint` | pinned in `.cache/preview-ca-fingerprint` at the CA's first start, and also handed on by `ca-fingerprint` |

The step-ca image prints the provisioner password once, in the first log of a new CA (`Your CA administrative password is: …`). Never paste the first log of the preview's CA anywhere. Keep `.cache/preview-ca-password` and `.cache/preview-ca-fingerprint` with the preview's volumes: without the password, the sidecars get no certificates from the preview's CA. Neither is written anew while the CA's volume is there ("A lost file of a stack").

### The certificate policy (W5c)

A CA without a policy issues any name to anyone who has the provisioner password, and from Trilibre's phase 1b.2 a certificate's CN is a client's identity. Each stack's CA therefore has an X.509 policy that allows exactly the names of that stack (Trilibre's [`docs/operations/pki.md`](https://github.com/SynArch-NL/Trilibre/blob/main/docs/operations/pki.md), "Certificate policy"; a self-hosted step-ca has policies on the authority level only). `ca-entrypoint.sh` runs the image's own initialisation (only on an empty volume), then writes `authority.policy` into `config/ca.json` from `CA_POLICY_ALLOW_CN` and `CA_POLICY_ALLOW_DNS` of the `ca` service, then starts step-ca, on every start of the CA. The lists hold every CN and every DNS SAN that the stack's sidecars request, and nothing else:

| | Names (smoke: `webarchi-smoke.test`, preview: `webarchi-preview.test`) |
| --- | --- |
| `CA_POLICY_ALLOW_CN` | `postgres.webarchi-<stack>.test`, `onedb_owner`, `onedb_api`, `healthydata.webarchi-<stack>.test`, `webarchi-installer`, `webarchi-app-api`, `webarchi-smoke` |
| `CA_POLICY_ALLOW_DNS` | `postgres.webarchi-<stack>.test`, `healthydata-postgres`, `onedb-owner.webarchi-<stack>.test`, `onedb-api.webarchi-<stack>.test`, `healthydata.webarchi-<stack>.test`, `healthydata-api`, `localhost`, and `<client id>.webarchi-<stack>.test` for the three clients |

Since W6 the lists name the two database roles of Trilibre's phase 2 instead of `onedb` (W5c to W5d), so the CA issues no certificate for PostgreSQL's bootstrap superuser any more; the smoke suite asks for one (`cn name "onedb" not allowed`). A sidecar whose CN changes is recreated by the update that changes it and issues afresh, which is when step-ca checks the new lists.

- **A missing name breaks the stack:** the CA refuses that sidecar (`The request was forbidden by the certificate authority: … not allowed`), the sidecar exits and restarts, and its process waits for it. `scripts/lib/ca-policy.test.mjs` therefore compares the lists with the sidecars' `CERT_SUBJECT` and `CERT_SANS` in both compose files (a sidecar without `CERT_SANS` gets its subject as its SAN), both ways. Add a sidecar or a name to the lists in the same change.
- **No bare client ID.** A client ID such as `webarchi-app-api` is a valid DNS name, and a certificate without `CERT_SANS` would carry it as its SAN; the policy would then have to allow a bare single label. Every client certificate (the three clients' and the database role's) carries an explicit SAN in the stack's domain instead, `<id>.webarchi-<stack>.test` (a role's underscore becomes a hyphen, as `onedb-owner` in W6), as Trilibre advises. The only single labels in the DNS list are the server certificates' service names (`healthydata-postgres`, `healthydata-api`) and `localhost`, which the scripts on this machine use.
- **What the policy does not do:** it binds no name to a host group. Every sidecar holds the stack's one provisioner password, and the policy is the CA's, not a provisioner's, so a holder of the password in one host group can still request a certificate for another client of the same stack (from the app-api's host group, one for `webarchi-installer` with its SAN), which Trilibre would take as that client's. The policy keeps out every name that is not the stack's: another stack's or environment's clients, a bare client ID, a name made up. Binding each host group to its own name needs a provisioner per client with its own password and a template that fixes the certificate's subject and SANs (a self-hosted step-ca has no policy per provisioner); that is a change of Trilibre's PKI pattern first (`docs/healthydata-authentication-plan.md`, W5), and until then the password stays the secret that protects the client identities in a stack.
- **Renewals** of allowed certificates continue; a certificate that the policy no longer allows cannot be renewed, and its sidecar must be recreated with an allowed name.
- The smoke suite asks the smoke CA, from inside `smoke-cert`, for each list on its own: a CN that names no caller (`webarchi-intruder`) with a SAN the DNS list allows, which only the CN list can refuse (`cn name "webarchi-intruder" not allowed`), and `webarchi-smoke` without a SAN (the bare label as its SAN), which only the DNS list can refuse (`dns name "webarchi-smoke" not allowed`); since W6 also the bootstrap superuser `onedb` with the allowed SAN of Trilibre's database certificate (`cn name "onedb" not allowed`).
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

- the preview compares it with `.cache/preview-ca-fingerprint`, or pins it at the first start; a different root stops the update before anything else changes (the CA's volume was replaced, or another CA answers), and so does a CA without a pin whose volume was there before the start, which is no first start ("A lost file of a stack");
- the root and its fingerprint are exported to `.cache/pki/<preview|smoke>/root_ca.crt` and `root_ca.fingerprint`, for the scripts on this machine (W3 uses them).

Every sidecar then fetches the root over `net-ca` itself (`step ca bootstrap --fingerprint`) and checks it against `CA_FINGERPRINT_FILE` (from `ca-fingerprint`, which reads the CA's volume and hands on nothing but the fingerprint) and, in the preview, against `CA_FINGERPRINT` (the pin). When both are set and differ, the sidecar stops. No volume carries a root certificate or a key between host groups.

To compute a fingerprint by hand:

```bash
openssl x509 -in .cache/pki/smoke/root_ca.crt -outform der | sha256sum
docker compose -p webarchi-smoke -f infra/docker/docker-compose.test.yml exec -T ca step certificate fingerprint certs/root_ca.crt
```

`pnpm stack:test:down`, `stack:preview:destroy` and `stack:preview:reset`, which run in a session of the stack lock, forget the CA with its volume: they remove `.cache/pki/<stack>/` and, for the preview, the pin. The preview's password stays and initialises the next CA.

### A lost file of a stack

`scripts/stack.mjs` writes the generated files of the preview, the production stack, and the demo at the stack's first start, when the stack has neither the file nor the Docker volume that depends on it. While that volume is there, the file is never written anew (#321). The smoke stack's values are fixed and never generated.

- **A lost secret** (`ca-password`, `postgres-password`, `session-key`, `admin-password`; missing or empty) stops every action that starts, changes, or reads the stack (`up`, `update`, `reset`, `certificate`) before anything changes, with one message that names every lost file and its way out below. Docker is asked for a volume only when its file is missing; an answer other than "there" or "not there" stops the action too.
- **A lost pin** (`ca-fingerprint`) is checked by a start alone, once the CA's container runs: `up` and `update` ask Docker for the CA's volume at every start, start the CA, and stop there when the volume was there and nothing is pinned. The demo's `reset`, which keeps the CA's volume, refuses a lost pin before it builds or removes anything, and a pin that names another root than the CA's: the root is asked of the running CA, or, when the CA does not run, read from `ca_data` by a throwaway container without network that mounts it read-only (with the image of `ca-fingerprint`); a pin over a demo without `ca_data`, or a root that cannot be read, stops it too; the preview's `reset` removes the CA with its pin and does not ask. `certificate` does not read the pin.
- **`stop`, `down`, and `destroy -- --confirm` go on.** They stop or remove what is there and use no secret's value, so they read none of these files (and no setting, credential, or state of Trilibre's sync either) and ask Docker for no volume: a stack with a lost, empty, or damaged file can still be stopped, also after `.cache/` was removed as a whole, and a preview that is to be removed anyway needs no repair first. One exception, which never stops them (#401): the preview's `down` and `destroy` read the note of an update with `--profile` that did not finish and the kept variant, which they may write, and ask Docker for the installer ([docs/testing.md](../../docs/testing.md), "Install variants"). Compose refuses a compose file while a variable that it requires (written `${NAME:?...}`) has no value, so each of those gets a placeholder that no container takes. `status` and `backup` read none of these files either.
- **Mode `0600`.** The script writes each secret readable and writable by its owner alone, and reads it only so: a file that is restored from a copy or written by hand and that others may read is refused, with the `chmod 600` that corrects it.

| File, `.cache/<stack>-…` | The volume that depends on it | When the file is lost |
| --- | --- | --- |
| `ca-password` | `ca_data`: the CA's keys, encrypted under the password it was initialised with | Restore it from a copy, or take it again from the CA's volume, which keeps that password (below). No flag writes a new one: it would open nothing. |
| `ca-fingerprint` | `ca_data`, when it was there before the start | The start stops once the CA alone runs, and names the fingerprint that the CA serves; the demo's `reset` stops before it removes anything. Restore the file from a copy; or compare that fingerprint with the root that the installation trusts (the copy that the reverse proxy or a device holds; "To compute a fingerprint by hand" above), and write it into the file. |
| `session-key` | `healthydata_postgres_data`: the users whose sessions the key signs (no volume holds the key itself) | Restore it from a copy; or `--new-secret session-key` with the stack's update, which signs every user out, nothing more. |
| `admin-password` | `healthydata_postgres_data` | Restore it from a copy; or `--new-secret admin-password` with the stack's update. Only a stack without users and the break-glass use it. |
| `postgres-password` | `healthydata_postgres_data`: initdb set the superuser's password once | Restore it from a copy; or `--new-secret postgres-password` with the stack's update, which recreates PostgreSQL with the new value in its environment. The volume keeps the password that initdb set, which nothing takes (no `pg_hba.conf` line over TCP takes a password, and the local socket trusts); the command below sets the new one in the volume too. |

```bash
# A lost secret that may be written anew, for the preview (production: pnpm stack:prod:update,
# the demo: pnpm stack:demo:update, both without a session on their host):
pnpm stack:session pnpm stack:preview:update -- --new-secret session-key

# The CA's provisioner password, from the CA's volume, running or stopped, with the image of
# ca.Dockerfile. Run it in the repository's root; <project> is webarchi-preview,
# webarchi-production or webarchi-demo, <stack> preview, production or demo. It prints nothing.
(umask 077; docker run --rm --network none --volume <project>_ca_data:/home/step:ro \
  --entrypoint cat "$(sed -n 's/^FROM //p' infra/docker/ca.Dockerfile)" \
  /home/step/secrets/password > .cache/<stack>-ca-password)

# After --new-secret postgres-password: the new value, which PostgreSQL has in its environment,
# into the volume too, over the local socket of the running PostgreSQL.
printf '%s\n' '\getenv password POSTGRES_PASSWORD' "ALTER ROLE onedb PASSWORD :'password';" |
  docker exec -i <project>-healthydata-postgres-1 psql -X -q -v ON_ERROR_STOP=1 -U onedb -d onedb
```

- `--new-secret <name>` is taken by `up` and `update` of the three stacks alone, for `session-key`, `admin-password`, and `postgres-password`. It replaces a missing or empty file; a file with a value is refused, not overwritten. The new file is written only once every refusal that comes before the stack changes has passed (another lost file, a missing setting or credential, a changed checkout), so an update that stops there has written nothing; the check of the pin comes later, with the CA running, so an update that stops at the pin has written the file, and the next update reads it; with two files lost, name both (`--new-secret session-key --new-secret admin-password`). Rotating the session key is therefore: remove the file, then update with `--new-secret session-key`.
- A CA that was replaced deliberately (its volume removed by hand) gets its pin the same way: the update stops, names both fingerprints, and the new one is written into `.cache/<stack>-ca-fingerprint` by hand. Removing the pin no longer makes the next start pin whatever answers. The same step ends a first start that stopped between the CA's start and the pin.
- Removing a stack whose file is lost: `pnpm stack:session pnpm stack:preview:destroy -- --confirm` goes on without the file, removes the volumes, and the next start is a first start. A `reset` checks first what the start after it needs, so it refuses a lost file before it removes anything, the demo's `reset` also for `demo-admin-password`, which it writes anew itself once OneDB's volume is gone: restore the file or write it anew with the update first, or, for the preview, use `destroy` and then `up`.
- A stack that gets a new generated file with a later version of the scripts has its volumes already; the change that adds the file says how it is first written.

### The sidecars

[`scripts/pki/issue-and-renew.sh`](https://github.com/SynArch-NL/Trilibre/blob/main/scripts/pki/issue-and-renew.sh) of Trilibre, on `smallstep/step-cli:0.31.0`, as `root`, with `restart: unless-stopped`. On every start it bootstraps trust, issues a new certificate with the provisioner password (an earlier one may have expired while the stack was stopped), and renews it with `step ca renew --daemon` at two thirds of its 24-hour lifetime. When the certificate has expired anyway (the CA was unreachable for more than a third of its lifetime), the sidecar exits and its restart issues a new one. Its health check (`issue-and-renew.sh health`) passes once this run has issued and while the certificate verifies against the root; the process of the host group waits for it (`depends_on: service_healthy`). A stop signal ends a healthy sidecar at once, with nothing left behind; one that is renewing at that moment finishes that first, within the time that the runtime gives it (#62).

The files in each `*_certs` volume: `tls.crt` (leaf and intermediate), `tls.key` (mode `0600`) and `root_ca.crt` (for the app-api and the installer, `tls.crt` is their client certificate towards Trilibre since W5c); Trilibre's volume also holds `db-client.crt` and `db-client.key` of its second sidecar, `healthydata-db-cert` (`CERT_NAME: db-client`), which writes the same `root_ca.crt`. `CERT_OWNER` gives them to the user of the process: `70:70` for PostgreSQL, `1000:1000` for the `node` user of the app-api, the installer and Trilibre; the schema service runs as `root`.

A client certificate towards PostgreSQL carries the role it logs in as as its CN, and an explicit DNS SAN with the underscore as a hyphen, `onedb-api.webarchi-<stack>.test` and `onedb-owner.webarchi-<stack>.test` (W6; `onedb.webarchi-<stack>.test` in W5): a role name is no DNS name, and the CA's certificate policy (above) allows names, not roles. A client certificate towards Trilibre carries the client ID as its CN, and `<id>.webarchi-<stack>.test` as its SAN.

### The web

nginx serves TLS on port 443 with the files in its `web_certs` volume, `tls.crt` and `tls.key` (`apps/web/nginx.conf`; ADR-0016), with one configuration for both stacks: the smoke stack's `web-cert` is a sidecar of the stack's CA like the others (CN `web.webarchi-smoke.test`, SANs that name and `localhost`), the preview's `web-acme` is WebArchi's own ACME sidecar (`pki/acme-issue-and-renew.sh` on `goacme/lego`), which obtains a Let's Encrypt certificate for `WEBARCHI_PREVIEW_WEB_NAME` with the DNS-01 challenge (lego's `desec` provider; the challenge record is delegated to a deSEC zone of its own by a CNAME, so that the token on the machine can change that record only), installs it as `tls.crt` and `tls.key`, and renews it daily once 30 days are left (`docs/testing.md`, "Preview stack", for the records and the credentials file); lego's account key and certificates live in `web_acme_state`, a volume of the sidecar alone and part of the preview's state, in a folder per ACME server, so that a rehearsal against the staging CA leaves production nothing to renew. Neither sidecar signals nginx: BusyBox's `pkill`, which `issue-and-renew.sh` uses for PostgreSQL (`RELOAD_PROCESS`), matches a process's argv[0], and nginx rewrites its own to `nginx: master process …`, so `pkill -x nginx` finds nothing (found in the renewal test of iteration 20). The web reloads itself instead: its entrypoint (`web-entrypoint.sh`) starts a watcher that runs `nginx -s reload` once `tls.crt` has changed (checked every `WEBARCHI_WEB_RELOAD_INTERVAL` seconds, 30 by default), writes nginx's settings through `web-config.sh` from the `WEBARCHI_WEB_*` variables of its container (the script's header lists the variables and the files in `/run/webarchi` that it makes of them; `Strict-Transport-Security` is for the preview's DNS name only, never for `localhost`), and waits for the files before nginx starts; the web depends on its sidecar being healthy, and runs with `init: true` so that the watcher's processes are reaped. A plain-HTTP request on the TLS port is redirected to `https://` (nginx's 497); the container's health check asks a loopback listener on port 80 inside the container. The key stays root's: the master reads it, the workers never do, so no `CERT_OWNER`. The web's `X-Forwarded-For` is the client's address, overwritten, and the app-api trusts the web's fixed address for it (`WEBARCHI_APP_API_TRUST_PROXY`).

**Compression** (performance plan F6, #72): nginx gzips the scripts, the styles, the app-api's JSON, and its XML, the Open Exchange export among it (`application/xml`, #242), when the client accepts it (`gzip_types` in `apps/web/nginx.conf`, level 5, from 1 kB), for answers of 200, 403, and 404; a `201` and the other refusals go out as they are. It compresses by type: every present and future answer of these types is compressed. Two places add a type: the export of a model also gzips streams of bytes (below), and the licences are plain text. A request through a proxy, which nginx knows by its `Via` header, is answered gzipped too (`gzip_proxied any`), as behind a reverse proxy on the host. The `.archimate` export is `application/octet-stream`, as Archi's file has no media type of its own, and plain XML when the model uses no images: the export's route gzips streams of bytes too (#264). One with images is an archive of the same type, compressed already; the app-api marks it with `Content-Encoding: identity`, and gzip leaves it as it is. The CSV export, a zip, is of a type that nginx does not compress. SVG stays as it is too: the model's images and a view drawn as a download. nginx leaves out a model's event stream, whose events must reach the browser as they are written (ADR-0019), and images, which are compressed already and answer conditional reads by strong ETags; a gzipped JSON answer's ETag becomes weak. Compressing authenticated answers is safe from BREACH while the session cookie stays `SameSite=Strict`, bearer tokens travel in a header, and no compressed answer holds a secret beside input that a request reflects. The answers that render text of the request beside a model's content therefore go out uncompressed (#252). The app-api marks them with `Content-Encoding: identity`, and nginx's gzip leaves an answer that names a coding as it is. They are the label previews (`GET /api/models/:modelId/views/:viewId/label-preview` and `GET /api/models/:modelId/tree/:folderId/label-preview`), and the Open Exchange export when its query holds Dublin Core metadata or a language, which it writes into the file (`apps/app-api/src/routes/as-it-is.ts`). A new route that renders text of its request beside a model's content marks its answer as they do. A reverse proxy in front of a published web must leave an answer that names a coding as it is, as compressing proxies commonly do, or it would compress these again.

**The licences** (#666, ADR-0023). Under `/licences/` the web serves, as plain text and to anyone, `packages.txt`, `LICENSE`, and `THIRD_PARTY_NOTICES.md`. The web's build writes the first from the packages whose code it puts into the bundle (`apps/web/licences/plugin.ts`); the other two are the repository's, copied into the image. No page loads them, and a file that is not there is a `404`, not the application.

The build stops, and says why, in these cases:

- **A package ships no licence text, or declares no licence.** Read both at the package's own source, check the licence against ADR-0023, and list it with its address in `LISTED` of `apps/web/licences/listed.ts`.
- **A listed text is not needed any more,** or the package declares another licence than the one listed. Take it off the list, or read it again.
- **The compiler adds a helper that it does not know.** Add the package that the message names to the web's development dependencies, and name it in `BUILD_TOOLS` of `apps/web/licences/plugin.ts`.

It does not see code that a package copied from another project. For a new package, look in the comments of its built files for another project or a build tool (`Copyright`, `adapted from`, `#region`, `@babel/helpers`), and list a notice that the package does not ship in `COPIED` of `listed.ts`.

The web's, the app-api's, the installation's, and the mock provider's image hold `LICENSE` and `THIRD_PARTY_NOTICES.md` (`scripts/lib/image-licences.test.mjs`).

**The error log** (#352): nginx's error log, the container's standard error, names a request by its request line and the upstream's address, both with the query, which may hold a sign-in's code and state or the name of an imported file. The entrypoint therefore makes a named pipe (`/run/web-error-log`), starts `web-error-log.sh` on it, which writes every line on to the container's standard error with the query cut from those two fields, and starts nginx with its standard error on the pipe; the image's `/var/log/nginx/error.log` is a link to `/dev/stderr`, so nginx's error log goes there, also after a reload. nginx opens that file anew at every reload, an open that waits while the pipe has no reader, so the filter's shell stays the pipe's reader and starts awk anew should awk end (`docs/testing.md`, "Where a query can still reach a log"). The access log, on the standard output, has a format of its own without the query (`docs/testing.md`, "A running stack's log").

**The client's address behind a proxy** (the user's request of 2026-11-02, for a host that publishes the preview behind a reverse proxy of its own, such as Caddy, as the front door for its public names). The proxy terminates TLS for the preview's name on 443 and passes the request on to `https://127.0.0.1:5273`, verifying the preview's Let's Encrypt certificate by that name. Docker's userland proxy carries such a connection to nginx from the gateway of `net-web`, so without more every client from outside would reach the app-api with one address, and the limits on signing in would count all of them as one. nginx therefore takes the client's address from `X-Forwarded-For` with its `real_ip` module, on a connection from a proxy of `WEBARCHI_WEB_TRUSTED_PROXY` only (addresses or CIDR ranges, comma-separated), and then the rightmost address that is none of them (`real_ip_recursive on`), so that an address a client puts in front counts for nothing; its own `X-Forwarded-For` to the app-api then carries that address.

| Stack | `WEBARCHI_WEB_TRUSTED_PROXY` | Why |
| --- | --- | --- |
| Smoke | `127.0.0.1`, in its compose file | The web container's own loopback, which no client reaches: the smoke suite's probe sends through it with a forged header that counts, and from the host with one that nginx ignores. |
| Production | `10.231.23.1`, `net-web`'s gateway, in its compose file | The web publishes on the loopback interface only, so every connection comes from a process on the host, which Docker brings in from the gateway: the reverse proxy, the one client. |
| Demo | `10.231.27.1`, the gateway of its own `net-web`, in its compose file | As production, on the demo's own network. |
| Preview | the installation's own, `WEB_TRUSTED_PROXY` of `.cache/preview-settings` (outside Git); empty without a proxy | For a proxy on the host, `net-web`'s gateway, the first address of its subnet (`10.231.18.1` with this compose file), from which the proxy arrives. A client on the LAN that reaches `:5273` directly comes in through Docker's DNAT with its own address, which is not trusted, so a forged header from the LAN counts for nothing. |

Empty, nginx ignores every `X-Forwarded-For` and the client's address is the connection's. The remaining risks of trusting the gateway: every local process on the host that reaches `127.0.0.1:5273` arrives from the gateway too and could then choose the client's address, which is acceptable on a host where no untrusted local processes run; the published port on the host's IPv6 wildcard must be closed from outside by the host's firewall; a Docker network of the proxy's own would be stricter, but a proxy on the host has none. Clients on the LAN that come in through the router's hairpin NAT appear as the router's address and share one count in the login limits. A proxy that sets HSTS only when the web does not (Caddy's `?Strict-Transport-Security`) leaves the web's own header as it is.

**The security headers** (#303, ADR-0016). Every answer of the web carries them, nginx's own error pages included: a content security policy, `X-Content-Type-Options: nosniff`, and `Referrer-Policy: same-origin`, beside `Strict-Transport-Security` for the one public name. They stand once in `apps/web/nginx.conf`, for the whole server, and no location sets a header of its own, as it would then send none of the server's (`scripts/lib/web-config.test.mjs`). The policy lets a page load the web's own scripts, styles, and answers, and nothing of another host. The images of a model and of a view keep the stricter policy that the app-api gives them. An installation can set who may show WebArchi in a frame (below); the rest is fixed. The development server (`pnpm dev`) sends none of them.

A reverse proxy in front must leave these headers as they are and add no content security policy of its own. A browser holds the page to both, so one that says `frame-ancestors 'self'`, as ready-made sets of headers commonly do, would still refuse a site that `WEB_FRAME_ANCESTORS` names.

**WebArchi in a frame of another site** (#303). By default no site may show WebArchi in a frame. An installation names the sites that may in `WEB_FRAME_ANCESTORS` of its settings file (`.cache/preview-settings`, `.cache/production-settings`, or `.cache/demo-settings`), as a list of origins with commas between them:

```text
WEB_FRAME_ANCESTORS=https://portal.example.org, https://intranet.example.org:8443
```

- **Only sites of the installation's own domain are supported**, such as `portal.example.org` around `webarchi.example.org`. The session cookie is `SameSite=Strict`, so a browser sends it in a frame only when the page around it is of the same site. On a site of another domain WebArchi would show, but nobody would stay signed in. The cookie stays so, because the protection against requests from other sites, and with it the compression of answers (above), rests on it.
- **What an origin is:** `https://`, a name in lowercase, and a port when it is another than 443. Anything else stops the start of the stack before anything changes, and the web's own start after it: a wildcard, a scheme alone, `http://`, a path, or a slash at the end. No value opens WebArchi to every site.
- **The sign-in through a provider** (single sign-on) belongs in a tab of its own, as a provider commonly refuses to be shown in a frame. The session then holds in the frame too.

**The limits on signing in stand in two layers** (#303, #296). nginx bounds the calls: how often one client may call the session routes, but for the read of the session and the sign-outs. The app-api behind it bounds what comes of them: the failed attempts and the codes, per client and per e-mail address, and the starts and the returns of single sign-on, per client ([ADR-0017](../../docs/adr/0017-email-login-and-one-time-codes.md), "The limits on signing in", has the numbers).

- **A client** is the same in both: an IPv4 address, or the first 48 bits of an IPv6 address. The neighbours in such an IPv6 network share one count, as those behind one IPv4 address do.
- **What an installation can set** is the rate of nginx. The app-api's limits are the same everywhere.
- **What clears them:** `pnpm stack:<stack>:clear-limits` clears the app-api's. The count of nginx is empty again ten seconds after a client's last call.
- **Where every client shares one address**, they are one client in both layers, and what one of them spends is spent for all: calls, failed attempts, and requests for a code. That is so behind a proxy that `WEBARCHI_WEB_TRUSTED_PROXY` does not name, or that sends no `X-Forwarded-For`; on a Docker that brings every connection in from the network's gateway, as a rootless one commonly does; and for an office behind one address. The first is a setting to correct, and an installation that strangers can reach names its proxy. For the others, raise the rate with the number of people; ADR-0017 says what the app-api's limits do then.

**The rate of the session routes** (#303). nginx takes ten calls a second from one client at `/api/session` and everything below it, and a hundred at once. Beyond that it answers `429 TooManyAttempts` itself, in the app-api's error shape and with `Retry-After: 1`; `docs/testing.md`, "A running stack's log", says how to tell such an answer from the app-api's own.

- **Not counted** are the read of the session (`GET /api/session`), which the web makes at every page load and when a user returns to its window, and the sign-out, here and everywhere.
- **What a person takes:** two calls to sign in with a password, three with a code, and four through a provider, the page's load among them, and one for a page load when signed in. So the rate lets a hundred people behind one address through when they come spread over some ten seconds with a password, twenty with a code, and thirty through a provider. The app-api's limits per client hold whatever the rate, such as twenty requests for a code and a hundred starts through a provider in fifteen minutes.
- **Another rate:** `WEB_SESSION_RATE` of the same settings file, a whole number of calls per second from 1 to 1000. Ten seconds' worth may come at once. A value that is none stops the start, as above.

### PostgreSQL

- `ssl=on` with the sidecar's files and `ssl_min_protocol_version=TLSv1.2`; `ssl_ca_file` is the root that verifies client certificates from W5.
- The sidecar joins PostgreSQL's PID namespace (`pid: "service:healthydata-postgres"`) to reload it with SIGHUP (`RELOAD_PROCESS: postgres`) after each renewal. Compose therefore starts PostgreSQL before its sidecar, so PostgreSQL waits for the files with `wait-for-files.sh` instead of `depends_on`.
- `init: true`: Docker's init is PID 1 of the shared namespace and reaps the processes the sidecar leaves behind. Without it, PostgreSQL as PID 1 would take their death on a sidecar stop for a crashed backend and restart every connection.
- In the preview, `restart: unless-stopped`, like every other long-running service there: after a crash or a restart of Docker, PostgreSQL comes back, and its sidecar, which dies with the PID namespace, restarts and joins the new one. Checked by killing the postmaster in a stack with the same layout: both containers came back, the sidecar issued a certificate and reloaded PostgreSQL. The smoke stack keeps no restart policy on PostgreSQL.
- **The database roles** (W6, Trilibre's phase 2, its `sql/OneDB Owner Role.sql` and `sql/OneDB API Role.sql`):
  - `onedb_api`, the role Trilibre logs in as: `SELECT`, `INSERT`, `UPDATE`, `DELETE` on every table and the sequences, nothing else: no `CREATE`, `ALTER`, `DROP` or `TRUNCATE`, and the datatype catalog `dataTypes` read-only. Default privileges give it the same on tables that `onedb_owner` creates later.
  - `onedb_owner`, the role the schema service logs in as: the owner of the database (and so of the public schema) and of every OneDB table and sequence. It cannot create roles or databases.
  - Both `LOGIN`, without a password and without `SUPERUSER`, `CREATEDB`, `CREATEROLE`, `REPLICATION` or `BYPASSRLS`; each logs in with a client certificate whose CN is the role, from its own host group's sidecar.
  - `onedb`, the image's bootstrap superuser (`POSTGRES_USER`), owns nothing of OneDB's any more. It runs the init scripts and `docker exec … psql` over the local socket, has no `pg_hba.conf` line over TCP, and no certificate: the CA's policy no longer names it. Its password (`POSTGRES_PASSWORD`) is used by initdb only and is no longer in the compose files: `scripts/stack.mjs` passes it as `WEBARCHI_POSTGRES_PASSWORD`, fixed and not secret in the smoke stack (`SMOKE_POSTGRES_PASSWORD` in `scripts/lib/healthydata-database.mjs`), generated once into `.cache/preview-postgres-password` for the preview. Keep that file with the preview's volumes, as the CA's password.
- **The init scripts** of the image (`postgres.Dockerfile`) run on an empty data volume only, in this order: `10-onedb-schema.sh` applies the schema as the superuser, `20-onedb-roles.sh` runs Trilibre's two role files, which create the roles and hand the schema to `onedb_owner` (W6), and `30-pg-hba.sh` writes `pg_hba.conf` (W5). 10 and 20 read Trilibre's SQL files from `/workspace/sql`, which both compose files mount read-only from `.cache/healthydata/sql`, as the schema service mounts them. The roles must exist before the schema service runs, and `onedb_owner` cannot create them; the API role file needs the schema's tables, so the schema comes first. The image runs the init scripts on a temporary server that answers on the local socket only, so PostgreSQL's health check asks for `listen_addresses` besides `pg_isready`: it passes only once the final server listens on TCP, and the schema service, which connects over TCP, cannot start in the middle of the init scripts (W6 made them longer; over the socket, so that the check leaves no refused login in the log).
- `pg_hba.conf` is Trilibre's template `pki/pg-hba.sh`, written by the init script `30-pg-hba.sh` from the variables of the compose file: `API_HOST_CIDR` is the `net-db` subnet, `PG_HBA_API_USER: onedb_api`, `PG_HBA_API_METHOD: cert`; `ADMIN_HOST_CIDR` is the same subnet, since the schema service, the migration host, connects from `net-db` too, with `PG_HBA_OWNER_USER: onedb_owner` and `PG_HBA_OWNER_METHOD: cert` (W6); `PG_HBA_LOCAL_METHOD: trust`. The file then reads:

  ```text
  local     all             all                                     trust
  hostssl   onedb           onedb_api       10.231.11.0/24          cert
  hostssl   onedb           onedb_owner     10.231.11.0/24          cert
  hostnossl all             all             0.0.0.0/0               reject
  hostnossl all             all             ::/0                    reject
  ```

  Over TCP, PostgreSQL takes only the roles `onedb_api` and `onedb_owner` from `net-db`, only over TLS, and only with a client certificate that chains to `ssl_ca_file` and whose CN is the role; Trilibre's certificate cannot log in as `onedb_owner`, nor the schema service's as `onedb_api`. It refuses a connection without TLS even when the client would accept one, has no line at all for the bootstrap superuser (`no pg_hba.conf entry`), and never asks for a password. Inside the container, the local socket trusts, for `docker exec … psql` (the equivalent of a shell on the database host; nobody else reaches the socket). W5's file had one line, `hostssl onedb onedb <net-db> cert`, for Trilibre and the schema service alike.
- **An existing volume keeps its schema's owner, its roles and its `pg_hba.conf`**: the image runs its init scripts only on an empty data directory. The smoke stack starts empty after every `pnpm stack:test:down` (CI always does). The preview got W5's file once by the conservative replacement below ("Replacing `pg_hba.conf` on an existing volume"), and W6's roles and lines by a one-time step that is gone with the last volume of before W6 (#329; W6's commit summary has it). `pnpm stack:*:up` and `stack:preview:update` refuse a Trilibre whose `sql` folder has no role files (before its pull request #45), with which a new volume's initialisation would fail.
- Trilibre gets `DB_USER=onedb_api`, `DB_SSL_MODE=verify-full` with `DB_SSL_CA`, `DB_SSL_CERT` and `DB_SSL_KEY`, and no password (W5, W6; Trilibre's phases 1b.1 and 2): it verifies PostgreSQL's certificate against its host group's root and by `DB_HOST` (node-postgres verifies against `DB_HOST`, which is why `DB_HOST` is the certificate's name; `DB_SSL_SERVERNAME` is for an IP address only), logs in with its client certificate, and moves its connections to a renewed one; its `/health` reports `database.ssl`. Under `NODE_ENV=production`, which Trilibre's image sets, Trilibre refuses `disable` and `require`, `DB_SSL=true` alone included; the stacks set neither `DB_SSL` nor `DB_PASSWORD` since W5b. Trilibre only reads and writes rows; it never needed more.
- The schema service is the migration host: it verifies (`PGSSLMODE=verify-full`) and logs in as `onedb_owner` with the client certificate of its own sidecar (`PGSSLCERT`, `PGSSLKEY`), without a password, applies the schema on every start, prints `schema applied as onedb_owner with /CN=onedb_owner`, which the smoke suite reads from its log, and analyzes the public schema (`vacuumdb --analyze-only --schema=public`, W6). A database-wide `ANALYZE` as the database's owner would warn for every shared catalog, which only a superuser may analyze (Trilibre's [`docs/operations/pki.md`](https://github.com/SynArch-NL/Trilibre/blob/main/docs/operations/pki.md)). In W5 the schema service logged in as `onedb`, Trilibre's role then. Trilibre starts once it has exited 0.

#### Replacing `pg_hba.conf` on an existing volume

For a volume that was initialised before W5 (the preview, done; kept for the record, as W6's step below builds on it). It changes no data and can be undone; every step but the first two only reads until `pg_reload_conf()`, and a connection already open is not affected by the reload (PostgreSQL applies `pg_hba.conf` when a connection starts). It needs a Trilibre that already presents its client certificate (`/health` reports `database.ssl.mode = verify-full`, and `pg_stat_ssl` shows `CN=onedb` for each of its connections), that is Trilibre's phase 1b.1 with the variables of W5a, *before* the stack is updated to W5b, which removes the passwords. For the preview, replace `smoke` by `preview` and the subnet by `10.231.12.0/24`; the commit summary of W5b has the rollout with the dataset fingerprint.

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
#    Trilibre keeps working, and its new connections show CN=onedb in pg_stat_ssl.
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
# The roles of W6 and the owner of the database and its relations:
docker exec webarchi-smoke-healthydata-postgres-1 psql -U onedb -d onedb \
  -c "SELECT rolname, rolsuper, rolcreaterole, rolcreatedb, rolpassword IS NULL AS no_password FROM pg_authid WHERE rolname LIKE 'onedb%'" \
  -c "SELECT pg_get_userbyid(c.relowner) AS owner, count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' GROUP BY 1"
docker logs webarchi-smoke-healthydata-schema-1 | tail -1   # schema applied as onedb_owner with /CN=onedb_owner
# PostgreSQL's certificate verified by name, from inside the database host group: psql verifies it
# (verify-full), and PostgreSQL then refuses the login of onedb_api, "connection requires a valid
# client certificate", as this host group has none (W5); a wrong name or root fails before that.
# As onedb, the bootstrap superuser, it answers "no pg_hba.conf entry" (W6).
docker exec webarchi-smoke-healthydata-postgres-1 sh -c 'PGPASSWORD="$POSTGRES_PASSWORD" psql \
  "host=postgres.webarchi-smoke.test dbname=onedb user=onedb_api sslmode=verify-full sslrootcert=/certs/root_ca.crt" -c "SELECT 1"'
# Trilibre's certificate against the exported root (leaf and intermediate in one file):
docker exec webarchi-smoke-healthydata-api-cert-1 cat /certs/tls.crt > /tmp/healthydata.crt
openssl verify -CAfile .cache/pki/smoke/root_ca.crt -untrusted /tmp/healthydata.crt /tmp/healthydata.crt
```

### Testing renewal (smoke stack only)

`WEBARCHI_CERT_DURATION=10m pnpm stack:test:up` gives the smoke stack's sidecars certificates of ten minutes. After about six and a half minutes each sidecar logs `renewed certificate`, and PostgreSQL logs `received SIGHUP, reloading configuration files`; new connections get the new certificate while existing ones continue. Run `pnpm stack:test:up` without the variable to return to 24 hours. The preview has no such variable.

`WEBARCHI_DB_CERT_DURATION=10m` shortens Trilibre's database client certificate alone (`healthydata-db-cert`; it takes precedence over `WEBARCHI_CERT_DURATION`). From its phase 1b.1, Trilibre notices the renewed `db-client.crt` and moves its pool to it; `pg_stat_ssl` then shows its new connections, and `/health` the new `database.ssl.clientCertificateNotAfter`.

## Trilibre's clients

Trilibre (from its phase 1) authenticates every caller and refuses to start without clients; Trilibre's reference image runs with `NODE_ENV=production`, so its development switch `AUTH_DISABLED` is not available ([ADR-0015](../../docs/adr/0015-access-to-healthydata.md), plan W2). Both stacks therefore configure the clients. Since W5d a caller authenticates by its client certificate alone (`TLS_CLIENT_CERT: required`): no caller has a secret, and none sends an `Authorization` header. There is no mutation token either: Trilibre removed `TRIPLE_MUTATION_TOKEN` with its pull request #35.

| Client | Caller | Scopes | Variables of the caller |
| --- | --- | --- | --- |
| `webarchi-app-api` | `app-api` | `triples:read`, `triples:write`, `triples:transaction`, `validation:read` | `HEALTHYDATA_CLIENT_CERT_FILE`, `HEALTHYDATA_CLIENT_KEY_FILE` |
| `webarchi-installer` | `semantic-install` | all six | `HEALTHYDATA_INSTALL_CLIENT_CERT_FILE`, `HEALTHYDATA_INSTALL_CLIENT_KEY_FILE` |
| `webarchi-smoke` | the test scripts on the host | all six | `WEBARCHI_SMOKE_CLIENT_CERT_FILE`, `WEBARCHI_SMOKE_CLIENT_KEY_FILE` (default: the copy `.cache/pki/<smoke\|preview>/webarchi-smoke.crt` and `.key`, kept current) |

Trilibre gets `AUTH_CLIENTS`, a JSON array of `{ "id", "scopes", "certificateSubject" }` in which the CN of the client's certificate is its ID (`authClients()` of `scripts/lib/healthydata-clients.mjs`). It holds nothing secret since W5d, so both compose files carry it as a fixed value, which `scripts/lib/healthydata-clients.test.mjs` keeps equal to `authClients()`; until W5c it held the `secretHashes` of the bearer secrets, and the preview's came from `scripts/stack.mjs`. Next to it: `TLS_MODE: required` with `TLS_CERT_FILE` and `TLS_KEY_FILE` (`required` is Trilibre's default, and `off` is refused under `NODE_ENV=production`).

The removed variables: the app-api reads `HEALTHYDATA_CLIENT_ID` and `HEALTHYDATA_CLIENT_SECRET` no more, the installer `HEALTHYDATA_INSTALL_CLIENT_ID` and `HEALTHYDATA_INSTALL_CLIENT_SECRET`, and the scripts `WEBARCHI_SMOKE_HEALTHYDATA_CLIENT_ID` and `_SECRET`; until #329 the app-api and the installer refused to start while one was set. `pnpm stack:preview:rotate-client` is gone; a certificate is renewed by its sidecar every 16 hours.

### Client certificates (W5c, required since W5d)

From Trilibre's phase 1b.2 (its pull request #39), a caller authenticates with a client certificate of the stack's CA whose CN is the `certificateSubject` of its client. Both stacks give Trilibre `TLS_CLIENT_CERT: required` (W5d; `optional` in W5c) and `TLS_CLIENT_CA_FILE: /certs/root_ca.crt` (the root its sidecar bootstrapped, which also verifies PostgreSQL):

- a verified, current certificate authenticates its client (`credential: certificate` in Trilibre's `Audit` line); a certificate of a CN that names no client answers `401`;
- a bearer credential sent beside the certificate must name the same client, or Trilibre answers `401` (`conflicting-credentials`); its secret is not checked;
- a call without a certificate, or with one that did not verify (another CA, expired), answers `401` whatever `Authorization` header it carries (`certificate-required`, `certificate-not-verified`, `certificate-expired` in Trilibre's `refused` warning). Under `optional` (W5c) it went on with the bearer credential instead, and since Trilibre #44 a certificate that the bearer credential stood in for gives a `certificate-ignored` warning, once per connection;
- `/health` and the OpenAPI documents stay public, and `/health` reports `tls.clientCertificates`.

Every caller presents its sidecar's certificate: `createHealthyDataApi` of `packages/healthydata-client` takes `clientCertificate: { certFile, keyFile, caFile? }` and passes Node's `fetch` an undici `Agent` with the certificate and key as its `dispatcher`; before a call, at most once a second, it compares the files' inode, size and time with the loaded ones, and on a change (the sidecar renews the certificate after 16 of its 24 hours, and issues a new one at every start) the next call gets a new `Agent`, so new connections present the new certificate, while the old `Agent` ends when its calls are done. While the new key and the new certificate do not match yet (the sidecar moves the key first), it keeps the previous one; a failure to load that persists is reported once per kind, which the app-api logs as `Trilibre client certificate not reloaded`. Trilibre closes a keep-alive connection whose certificate has expired (`Connection: close` with its `401`); a caller that follows its renewal never gets there, as the renewal comes eight hours before the expiry. The undici package has the major version of the undici inside Node 24 (Node's documentation asks for it; a unit test calls a TLS server through Node's `fetch` with it).

**The test scripts** on this machine are a caller too: `smoke-cert` issues their certificate in a host group of its own, and the scripts use a copy of it, `.cache/pki/<smoke|preview>/webarchi-smoke.crt` and `.key` (mode `0600`), checked for its CN and that the key belongs to it when it is taken (`exportClientCertificate`). The copy is taken:

- by `pnpm stack:*:up` and `stack:preview:update` after every start, as they export the root;
- by every script that calls Trilibre (`healthyDataAccess` of `scripts/lib/healthydata-access.mjs`: the smoke suite, the measurements, and `pnpm healthydata:fingerprint`), before it starts and then at most once a minute while it runs (`ScriptsCertificate` of `scripts/lib/scripts-certificate.mjs`), when the copy is missing or past two thirds of its lifetime: from that point the sidecar holds a renewed certificate, with at least a third of its lifetime left. Before, the copy is the sidecar's own certificate and is left alone. The scripts read the sidecar with `docker exec … cat`; when that fails (the stack is down, no Docker access), they keep the copy and say why;
- on demand by `pnpm stack:test:certificate` or `stack:preview:certificate`, for a long-running process that presents the copy, such as an app-api of `pnpm dev`, which reads the replaced files again by itself.

`pnpm stack:test:down` removes the copy with the root. In W5c the copy was that of the last start only and expired 24 hours after it, which the secrets covered; under `required` a stale copy would lock the scripts out.

**The app-api's limits** (`shapes:write` and `validation:audit` refused) are checked as the app-api: the smoke suite runs one call at a time inside the app-api's container (`docker exec -i … node -e`, `containerCaller` of `scripts/lib/healthydata-access.mjs`), with the URL, certificate and root of the app-api's own variables, so that its key never leaves its host group. Until W5c the suite sent the app-api's smoke secret from this machine.

**The switch to `required`** of an environment that ran under `optional` waited for Trilibre's precondition: every caller through a renewal of its certificate and past the expiry of the one it had before, authenticated by the certificate alone. Every compose file has made the switch; its checker went with #329, and the preview's steps are in `docs/commit-summaries/commit-summary-healthydata-auth-w5d.md`.

To inspect a client certificate, and what Trilibre was given:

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

What Trilibre reports that it enforces, verified against the exported root (`/health` is public):

```bash
curl --cacert .cache/pki/smoke/root_ca.crt https://localhost:3011/health
```

## The app-api's secrets (ADR-0016)

The app-api gets two Compose secrets, `session_key` (`WEBARCHI_SESSION_KEY_FILE=/run/secrets/session_key`) and `bootstrap_admin_password` (`WEBARCHI_BOOTSTRAP_ADMIN_PASSWORD_FILE=/run/secrets/bootstrap_admin_password`), from the variables `WEBARCHI_SESSION_KEY` and `WEBARCHI_BOOTSTRAP_ADMIN_PASSWORD` that `scripts/stack.mjs` sets (`scripts/lib/app-api-secrets.mjs`): fixed and not secret for the smoke stack (the key marked `not-secret:`, which the app-api takes only with `WEBARCHI_ALLOW_NOT_SECRET_KEYS=true`), generated once into `.cache/preview-session-key` and `.cache/preview-admin-password` for the preview, and never anew while OneDB's volume is there ("A lost file of a stack"). The cookie's name differs per stack (`WEBARCHI_SESSION_COOKIE_NAME`), and the smoke stack sets `WEBARCHI_BOOTSTRAP_ADMIN_MUST_CHANGE=false` for its suites. `WEBARCHI_BOOTSTRAP_ADMIN_RESET=true` in the environment of `pnpm stack:<stack>:update` passes through to the app-api for that start: the break-glass of `docs/testing.md`, "The app-api's end users".

## What a container may take

Every service of every stack has a limit on its log, its memory, and its processes (#319, [ADR-0018](../../docs/adr/0018-production-stack.md)). The compose files hold the defaults: in the block `x-container`, and for the four services with a memory of their own at the service. [The measurement](../../docs/measurements/container-limits.md) is behind the numbers.

An installation gives other values as lines of the settings file of its stack: `.cache/preview-settings`, `.cache/production-settings`, or `.cache/demo-settings`. A setting that is not there, or empty, leaves the default. The next `up` or `update` applies the change, by making the containers anew that it concerns; no volume is touched. A size is a whole number with `m` or `g`.

| Setting | Default | Holds for | Takes |
| --- | --- | --- | --- |
| `LOG_MAX_SIZE` | `20m` | the size at which a log goes on in a new file, for each container | `1m` to `1g` |
| `LOG_MAX_FILES` | `5` | the number of files that are kept, for each container | 1 to 100 |
| `MAX_PROCESSES` | `512` | the processes and threads of each container | 100 to 100000 |
| `MEMORY_APP_API` | `5g` | `app-api`, and the heap of its main process | `1g` to `128g` |
| `MEMORY_HEALTHYDATA_API` | `6g` | `healthydata-api`, which is Trilibre, and the heap of its main process | `1g` to `128g` |
| `MEMORY_HEALTHYDATA_POSTGRES` | `2g` | `healthydata-postgres` | `256m` to `128g` |
| `MEMORY_SEMANTIC_INSTALL` | `1g` | `semantic-install` | `512m` to `128g` |
| `MEMORY_OTHER` | `512m` | each of the others: the CA, the certificate sidecars, the schema service, the web, and the stand-ins of the smoke stack | `256m` to `128g` |

```text
MEMORY_APP_API=7g
LOG_MAX_FILES=10
```

- **A value outside the table is refused:** 0, a text, another unit, or a slip of the unit such as `5000g`. `up`, `update`, and `reset` then stop before they change a container, and name the setting, the value, and what it takes (`scripts/lib/container-limits.mjs`). The least memory is for starting, installing, and small models.
- **The smoke stack has no settings.** It runs with the defaults, whatever the environment holds, so its suites also prove that the defaults are enough.
- **A limit reserves nothing.** The memory limits of production's running services add up to 17.5 GiB, while the most measured of each adds up to some 5 GiB. On a host with less memory than the limits, or one that runs production and the demo together, set lower ones for the stack that may fail first.
- **A rootless Docker** takes the limits of memory and processes only with cgroup v2 and systemd: `docker info` then shows `Cgroup Driver: systemd`, and `none` when it ignores them. `docker stats` shows the limit of memory that holds.

**The logs.** Each container writes to Docker's driver `json-file`, 20 MB a file and five files, so at most 100 MB. `docker logs` shows what those files still hold, and the oldest lines are gone. The health checks alone write some 10 MB a day to the app-api's log and 7 MB to the CA's, so without use the app-api's reaches back about ten days. A new container starts a new log, as it did before. Trilibre's audit lines are in its log too: an installation that has to keep them longer raises the two settings, or has a tool on the host collect the files (`docker inspect -f '{{.LogPath}}' <container>` names the current one).

The compose files name the driver and its two options, so they take the place of the host's own defaults: a host whose Docker sends its logs to another driver, such as the system's journal, or keeps smaller files, does not do so for these containers. No setting changes the driver.

**The memory.** A limit is firm: no swap comes beside it (`memswap_limit` has the same value), so a container never uses the host's swap, and the host needs the memory that its stacks take. The page cache counts too, but the kernel gives that back before anything ends, so PostgreSQL may come close to its limit without harm.

- **The app-api and Trilibre get the heap of their main process from the memory**, so more memory gives more heap and there is no second number to set. The scripts give it (`--max-old-space-size`): what the heaps of the container's other processes and 1 GiB for the memory outside the heaps leave of the limit, and at least half of it.

  | | Heaps of the other processes | Heap of the main process at the default | With `8g` |
  | --- | --- | --- | --- |
  | `app-api` | the reading of files 1 GiB, the layout of views 512 MiB | 2.5 GiB | 5.5 GiB |
  | `healthydata-api` | the validation 2 GiB | 3 GiB | 5 GiB |

- **Before the containers had limits**, Node chose this heap by the memory of the host: 4 GiB on a host with 15 GiB or more, and 2 GiB on a smaller one with at least 4 GiB. `7g` for both services gives each main process 4 GiB or more again. With the largest model that a dataset holds they took at most 1.3 and 1.7 GiB.
- **From the default up, a process that needs too much ends at its own heap first**, and the log says so. With less memory than the default, less than 1 GiB is left beside the heaps, and the kernel may end a process before that: a main process then without a line in the log.

What the log says of a process that met its heap:

| Process | In the log of its container |
| --- | --- |
| The main process of the app-api or of Trilibre | `JavaScript heap out of memory` |
| The reading of a file, or the layout of a view | `request failed`, with the code `FileReadOutOfMemory` or `LayoutOutOfMemory` |
| Trilibre's validation | `SHACL validation worker ran out of its heap of 2048 MiB` |

**What happens at a limit:**

| What ends | What follows |
| --- | --- |
| The main process of the app-api, Trilibre, the web, the CA, or a sidecar | The container stops and Docker starts it again (`restart: unless-stopped`), at once the first time, and after a wait that doubles up to a minute when it keeps happening. Users see errors for some seconds: `502` without the app-api, `503` without Trilibre. Nobody is signed out. The app-api forgets the one-time codes that it mailed, so a user who has not entered one asks for another, and the counts of the limits on signing in. |
| The main process of PostgreSQL | The container stops and starts again in the same way, and its certificate sidecar with it, which shares its processes. Users see `503` until PostgreSQL has recovered. |
| Another process of a container: the reading of a file, a layout, a validation, or one session of PostgreSQL | The container goes on. That request fails, and the next one starts a new process. PostgreSQL ends its other sessions as well, recovers, and takes new ones. |
| A service that runs once, such as the installer | The update stops with an error and can be run again. |
| At the limit on processes | Nothing ends, but no new process starts: a health check may fail, and so does what needed one. |

In the smoke stack Docker starts only the certificate sidecars again; any other service that stops there fails the suite. To see whether a container met its limit of memory since it started, and how often it was started again (`OOMKilled` is also true when the kernel ended another process than the main one):

```bash
docker exec webarchi-production-app-api-1 cat /sys/fs/cgroup/memory.events   # oom_kill: processes ended
docker inspect -f '{{.RestartCount}} {{.State.OOMKilled}}' webarchi-production-app-api-1
```

## What a container may do

A service of any stack starts without the rights that Docker gives by default (#319, [ADR-0018](../../docs/adr/0018-production-stack.md)). The block `x-container` of each compose file takes them from all services alike:

- **No new privileges** (`no-new-privileges`): no process gets more rights than the one that started it.
- **No capability** (`cap_drop: ALL`): root in the container owns root's files and has no other power of root. It cannot read what another user keeps to itself, give a file away, or become another user.
- **A read-only root file system** (`read_only`): the container writes in its volumes, and in a tmpfs where the table says so, which is empty at every start.

What a service gets back stands at its own lines with the reason, and `scripts/lib/container-rights.test.mjs` lists it: one that is not listed fails there, and so does a service without the block, a mount of the host that is not listed, or a key of Compose that the test does not know.

| Service | User | Capabilities | Where it writes besides its volumes |
| --- | --- | --- | --- |
| `healthydata-api` (Trilibre), `semantic-install`, and `oidc-mock` of the smoke stack | `node`, 1000 | none | nowhere |
| `app-api` | `node`, 1000 | none | its root file system |
| `healthydata-postgres` | `postgres`, 70 | none | a tmpfs for its local socket |
| `healthydata-schema` | root, whose key its sidecar writes | none | nowhere |
| `web` | root, so that nginx's master alone reads the file of the certificate's key; its workers are `nginx` | `CHOWN`, `SETGID`, `SETUID`: the master gives its workers their folders and their user. For 443 it needs none, as Docker opens every port within a container that has a network of its own | a tmpfs, `/run`: nginx's settings, its PID file, and the pipe of its error log |
| `ca` | `step`, 1000 | `NET_BIND_SERVICE`, which the image's program asks for at its start and, not being root's, does not get | its root file system |
| `ca-fingerprint` | root, which owns the volume it writes | `DAC_OVERRIDE`: the CA's files are open to the CA's own user alone | nowhere |
| A certificate sidecar with `CERT_OWNER` | root, which owns the certificate volumes | `CHOWN`, `DAC_OVERRIDE`, `FOWNER`: it gives the files to that user, and renews them when they are root's no longer; PostgreSQL's also `KILL`, for the signal after a renewal (without it the sidecar's log says that it sent the signal, and PostgreSQL gets none) | its root file system |
| The other sidecars, `web-acme` of the preview among them | root, as above | none | its root file system |
| `mailpit` of the smoke stack | 1000 | none | a tmpfs, `/tmp`: its mail |

- **A root file system stays writable for one reason:** the service gets a secret. The scripts hand a secret to Compose in a variable, Compose copies it into the container when it makes it, and refuses to do that for a read-only one. The app-api, the one of these services that people reach, runs as a user that does not own its program, so it cannot change it.
- **nginx puts aside** the body of an upload and an answer that a client reads slowly, in the volume `web_cache`. It is on the disk, as a tmpfs would count them to the memory of the container. Nothing in it outlives its request, so it needs no backup.
- **`docker exec` gives the same rights** as the container has. In PostgreSQL's it is the user `postgres`, which `psql`, `pg_dump`, and the commands of this file work as; `psql` cannot save its history there.
- **The SQL files of Trilibre's clone** (`.cache/healthydata/sql`) have to be readable to every user of the host's checkout, as they are with the usual umask of 022: under a Docker whose daemon is root, the schema service is another user than the owner of the checkout. A new PostgreSQL volume asked for the same before.

To see what a container has:

```bash
docker inspect -f '{{.Config.User}} +{{.HostConfig.CapAdd}} -{{.HostConfig.CapDrop}} {{.HostConfig.SecurityOpt}} read-only={{.HostConfig.ReadonlyRootfs}}' webarchi-production-app-api-1
```

## The base images

Every image that a Dockerfile or a compose file of the stacks names is a full version with the digest of its index over all architectures, `nginx:1.x.y-alpine@sha256:…` (#319, [ADR-0018](../../docs/adr/0018-production-stack.md)). So every stack, and CI, builds one commit on the same images. `scripts/lib/base-images.test.mjs` fails for one without a version or a digest, and for one image in two versions.

| Image | Used by | Its pin follows |
| --- | --- | --- |
| `node` | the app-api, the build of the web, the semantic installation, the mock provider | Node 24, on Debian bookworm |
| `nginx` | the web | the stable releases, those with an even second number |
| `postgres` | PostgreSQL and the schema service | PostgreSQL 16. A next major version needs a migration of the data |
| `smallstep/step-ca`, `smallstep/step-cli` | the CA; its sidecars, `ca-fingerprint`, and the script that reads a CA's volume | held at the versions of Trilibre's own stack, whose scripts they run |
| `goacme/lego` | the ACME sidecar of the preview | held: version 5 has another command line |
| `axllent/mailpit` | the smoke stack | held |

**`pnpm images:check`** asks Docker Hub what it has, without a login and without Docker, and says which pins are behind. Of an image that is held at a version, only the digest follows; the check names a newer version without failing for it. The daily run of CI runs the check, and is red when a pin is behind and the last update of the pins was four weeks ago or longer ([docs/testing.md](../../docs/testing.md#ci), "CI").

**To update the images,** on the branch of an issue:

1. `pnpm images:update` writes the newest pin of every image in every place that names it, and the day in `infra/docker/base-images.json`. When Docker Hub gives no answer for one of them, it writes nothing.
2. Read the release notes of every PostgreSQL version from the old pin to the new one. A minor one needs no migration, but can ask for a `REINDEX` of some kinds of indexes. OneDB has btree and hash indexes, and those of its TOAST tables. When the notes ask for one of these, write it in the pull request and the commit summary, for whoever updates the preview, the demo, and production: after the update, `docker exec <project>-healthydata-postgres-1 psql -X -U onedb -d onedb -c 'REINDEX DATABASE onedb'`, during which nobody can store anything.
3. Run `pnpm check` and the smoke suite, which builds on the new images. No suite reaches the renewal of a certificate, so try it by hand after a change of step-cli ("Testing renewal" above, on the smoke stack) and of lego, which only the preview has: a rehearsal with `ACME_SERVER=staging` ([docs/testing.md](../../docs/testing.md), "Preview stack").
4. Open the pull request. A stack gets the images with its next `up` or `update`, which downloads them.

**To move an image to another line or version,** such as a next major version or a newer lego, change it in `LINES` of `scripts/lib/base-images.mjs` and run `pnpm images:update`.

What the check does not see: **a line that its publisher ends.** The newest version of it then stays the newest, and nothing fails. Node 24 gets fixes until April 2028 and PostgreSQL 16 until November 2028; a distribution can end before its Node.js does. Move the line before that.

What the pins do not hold:

- **Trilibre's image.** Its Dockerfile belongs to Trilibre, and names its base image by a tag until [SynArch-NL/Trilibre#352](https://github.com/SynArch-NL/Trilibre/issues/352) is done.
- **Packages of a distribution** (`apk`, `apt`). No Dockerfile of a stack installs any: what an image has of its distribution comes with the image, so its fixes arrive with a newer build of the same version, which is why the digests follow too.
- **The drawing of Archi's reference images** (`scripts/archi-images/Dockerfile`), which runs by hand and in no stack. It draws with packages that it installs from Ubuntu on that day, which a digest would not hold, and it checks Archi by its checksum.

## The production stack

`webarchi-production` (issue #137, [ADR-0018](../../docs/adr/0018-production-stack.md)) is the installation that goes public, separate from the preview: its own data, `main` only, on a host of its own behind a reverse proxy there, which serves the public name over HTTPS on 443. Its commands, the files of the installation, the backup, and a rollout are in [docs/testing.md](../../docs/testing.md), "Production stack". It keeps the preview's layout, with its CA, its certificate sidecars, its database roles and its networks per hop, and differs where a development machine's needs end:

| | Preview | Production | Demo ("The demo stack" below) |
| --- | --- | --- | --- |
| The web's certificate | Let's Encrypt for the preview's name, through `web-acme` (DNS-01) | the stack's CA through `web-cert`, for `localhost` and `web.webarchi-production.test`; the public certificate is the reverse proxy's | as production, for `localhost` and `web.webarchi-demo.test`, from a CA of its own |
| Published | the web on every interface, the app-api and Trilibre on `127.0.0.1` | the web alone, on `127.0.0.1:5275` | the web alone, on `127.0.0.1:5276` |
| Trilibre's clients | the app-api, the installer, and the test scripts (`smoke-cert`) | the app-api and the installer (`PRODUCTION_CLIENT_IDS`) | as production |
| Install profile | `empty` or `demo`, kept | `empty`, fixed in the compose file | `demo`, fixed in the compose file |
| Trusted proxy | the installation's `WEB_TRUSTED_PROXY` | `net-web`'s gateway, fixed | its own `net-web`'s gateway, fixed |
| Sites that may show it in a frame, and the rate of the session routes ("The web") | the installation's `WEB_FRAME_ANCESTORS` and `WEB_SESSION_RATE` of `.cache/preview-settings`; none, and 10 a second | the same of `.cache/production-settings` | the same of `.cache/demo-settings` |
| HSTS | a day | a year, as the plan sets for production (`docs/end-user-authentication-plan.md`, section 2.7) | a year, for its own public name |
| Lock, removal | the repository's stack lock, for `down`, `destroy` and `reset` as well | no lock on its host (the lock where `STACK_LOCK_DIR` is set); no `down`, `destroy` or `reset` | as production for the lock; `reset` without a confirmation, which removes OneDB's volume, writes a new first admin password, and keeps the CA's volume; no `down`, `destroy` or backup |
| Subnets | `10.231.12.0/24` to `10.231.18.0/24` | `10.231.20.0/24` to `10.231.23.0/24`, so that a test run fits beside the development stacks | `10.231.24.0/24` to `10.231.27.0/24`, beside production's on its host and beside the development stacks |
| Settings and generated files | `.cache/preview-*` | `.cache/production-*`, root in `.cache/pki/production/` | `.cache/demo-*`, root in `.cache/pki/demo/` |

- **The hop from the proxy to the web.** The reverse proxy terminates TLS for the public name, as it does for the preview behind a proxy ("The web"), and opens TLS again to `https://127.0.0.1:5275`. The web's certificate comes from the stack's own CA (the plan's "or the organisation's CA" for production, section 2.7), so the stack needs no DNS credentials and no second public certificate; the proxy trusts `.cache/pki/production/root_ca.crt`, which `pnpm stack:prod:up` exports, for this hop alone, and verifies the name `localhost`. That root is pinned (`.cache/production-ca-fingerprint`) and stays while `ca_data` stays; its leaf is renewed every day by `web-cert`, and nginx reloads it itself. nginx keeps the one configuration of every stack (`apps/web/nginx.conf`): the proxy keeps the browser's `Host`, so the HSTS header names the public name and the app-api compares a cookie mutation's `Origin` with it.
- **The event streams** (ADR-0019). `GET /api/models/:modelId/events` stays open while a model is open and sends a comment line every 25 s. The app-api answers it with `X-Accel-Buffering: no`, so the web's nginx passes it on unbuffered within its `proxy_read_timeout` of 180 s. The reverse proxy in front of a published web must pass `text/event-stream` on as it comes, uncompressed, and keep an idle connection open for longer than 25 s. A proxy that buffers it holds the changes of other users back until the stream ends.
- **The client's address.** As the web publishes on the loopback interface only, a connection reaches nginx from `net-web`'s gateway, whoever made it on the host: the reverse proxy, or a local process. nginx trusts the gateway for `X-Forwarded-For` (above), which takes the address the proxy names, and the app-api trusts nginx's fixed address, `10.231.23.10`. Every local process on the host could therefore name a client's address, which is acceptable on a host where no untrusted local processes run, as for the preview behind a proxy. A request without the header counts as the gateway's.
- **No test client on the host.** No script runs a suite or a measurement against production, so its Trilibre has no `webarchi-smoke` client, whose key on the host's disk would hold `shapes:write` and `validation:audit`, and the CA's policy names no such certificate. `pnpm stack:prod:status` reaches the app-api through the web; `pnpm stack:prod:backup` reads the database over PostgreSQL's local socket in its container. `pnpm healthydata:check production` reads the revision from the image's label.
- **Nothing removes its data.** `scripts/stack.mjs` has no `down`, `destroy` or `reset` for it, and `forgetCa` refuses it; `stop` keeps every container and volume. An update keeps `ca_data` and `healthydata_postgres_data` as the preview's does: the schema service applies Trilibre's idempotent schema, and the installer replaces only the semantic assets.

## The demo stack

`webarchi-demo` (issue #286) is a public demo beside production, on the same host and behind the same reverse proxy, on a public name of its own, with the profile `demo` and synthetic data only. Its commands, its files, its reset, and the first admin after a reset are in [docs/testing.md](../../docs/testing.md), "Demo stack". It is the production stack's layout, built from a compose file that is production's with these differences and no other, which `scripts/lib/demo-stack.test.mjs` checks, so that a change to production's file fails that test until the demo's has it too:

| | Production | Demo |
| --- | --- | --- |
| Compose project and the stack's domain | `webarchi-production`, `*.webarchi-production.test` | `webarchi-demo`, `*.webarchi-demo.test` |
| The CA's name | `WebArchi production CA` | `WebArchi demo CA` |
| Published | `127.0.0.1:5275` | `127.0.0.1:5276` |
| `net-db`, `net-ca`, `net-api`, `net-web` | `10.231.20.0/24`, `.21`, `.22`, `.23` | `10.231.24.0/24`, `.25`, `.26`, `.27`; nginx at `10.231.27.10`, trusting the gateway `10.231.27.1` |
| Install profile | `empty` | `demo` |
| Session cookie | `webarchi_session_production` | `webarchi_session_demo` |
| Its public name | `WEBARCHI_PRODUCTION_WEB_NAME`, from `.cache/production-settings` | `WEBARCHI_DEMO_WEB_NAME`, from `.cache/demo-settings` |

- **The reset.** `pnpm stack:demo:reset` removes the containers and the volume `healthydata_postgres_data`, so PostgreSQL's init scripts give the new volume the schema, the database roles of W6, and their `pg_hba.conf` lines, as at the first start; the installer installs the profile `demo`, and the app-api creates the first admin again, with the new first password that the reset writes into `.cache/demo-admin-password`. It builds every image before it removes anything. It keeps `ca_data` and the pinned root (`forgetCa` refuses the demo, as it refuses production), so the root that the reverse proxy trusts stays the same, and the certificate volumes, whose sidecars issue new certificates at the start anyway.
- **No backup.** The demo's data may be lost; `scripts/stack.mjs` has no `backup`, `down`, or `destroy` for it.
- **The rest is production's** ("The production stack" above): the hop from the proxy to the web over TLS with the stack's root, the event streams, the client's address through `real_ip`, and no test client on the host.

# Testing approach and local prerequisites

This document describes how WebArchi is tested and what is needed locally to do so. The principles are in [development-agreements.md](development-agreements.md) §9 and §10.

## Principle

All tests, fixtures, and scripts live in the repository. Local prerequisites (Docker volumes, `node_modules`, `.cache/`, `.env` files, secrets) stay outside the repository, but can be set up reproducibly with the commands below.

## Requirements

- Node.js 24.15 or later (`engines` in `package.json`, since the web's tests run `jsdom` 31, which needs it; `.nvmrc` names the version CI uses), with pnpm through corepack: run `corepack enable pnpm` once. The test scripts trust a stack's root at run time with `tls.setDefaultCACertificates`, which Node 24.5 introduced.
- Docker Desktop or a compatible runtime, with Docker Compose.
- Git with read access to `git@github.com:SynArch-NL/HealthyData.git`. Set a different source with `HEALTHYDATA_REPO_URL`.
- The Archi reference source: `git submodule update --init`. The unit tests of `packages/core` and the generator compare their output with the Archi source files, and those of `packages/archimate-io` read the test models of `archi-master/tests`, so `pnpm test` needs it.

## Test layers

| Layer | Where | Command | Requires |
| --- | --- | --- | --- |
| Generated code | `packages/core/src/generated/`, `packages/semantic-install/assets/generated/`, `packages/healthydata-client/src/generated/`, `packages/app-api-client/src/generated/`, `apps/web/src/generated/`, `apps/web/public/icons/` | `pnpm generate:check` | the Archi submodule |
| Unit | `apps/*/test`, `packages/*/test`, `scripts/**/*.test.mjs` | `pnpm test` | the Archi submodule |
| Typecheck | all TypeScript workspaces | `pnpm typecheck` | nothing beyond Node |
| Lint and formatting | whole repository | `pnpm lint`, `pnpm format:check` | nothing beyond Node |
| Architecture rules | `.dependency-cruiser.cjs` | `pnpm depcruise` | nothing beyond Node |
| Performance budgets | `apps/*/test/**/*.performance.ts`, `packages/*/test/**/*.performance.ts` | `pnpm test:performance` | nothing beyond Node |
| Smoke / integration | `tests/integration` | `pnpm smoke:integration` | a running `webarchi-smoke` stack |
| GUI | `tests/gui` (Playwright, Chromium: a desktop, and a phone, a tablet, and a PC with touch for the touch shell) | `pnpm test:gui` | a running `webarchi-smoke` stack with the demo model, and a Chromium (see below) |

`pnpm check` runs all layers except the smoke tests, in sequence. The performance budgets run after the unit tests, alone and one file at a time (`vitest.performance.config.mjs`): measured next to the parallel unit tests, the import of the large model took up to 5.3 s instead of about 1 s. The unit tests themselves run on half the processors (`--maxWorkers=50%` in the `test` script of `package.json`; a `maxWorkers` in `vitest.config.mjs` reaches only its inline project, not the projects of `apps/*` and `packages/*`, and vitest 5.1 stops a run whose projects differ in it). With one worker per processor, on a machine with 22 of them, the run took 69 s instead of 22 s, and tests that read all of Archisurance hit their timeouts.

The architecture rules guard, among others, these boundaries:

- the web app imports nothing from the app-api, and not the HealthyData client;
- the app-api uses no database drivers;
- browser code uses no Node built-ins;
- nothing imports from `archi-master/`;
- the isomorphic packages (`core`, `archimate-io`, `model-rdf`, `notation`) use no Node built-ins, and no package imports from `scripts/`;
- production code imports no devDependencies.

The generated metamodel in `packages/core/src/generated/` and the generated Turtle in `packages/semantic-install/assets/generated/` are committed. After changing the generator or moving the Archi submodule to another commit, run `pnpm generate:metamodel` and review the diff of the generated module like any other change. Four checks catch generated output that is not current: `pnpm generate:check`, the generator test in `scripts/lib/archi-metamodel.test.mjs`, the `packages/core` tests that compare the tables with the Archi XML files, and the `packages/semantic-install` tests that compare the Turtle with the tables.

The icons of the web app in `apps/web/public/icons/` are copies of the images that Archi shows for each class, chosen from its UI providers by `pnpm generate:icons` (`scripts/generate-icons.mjs`), with the module `apps/web/src/generated/icons.ts` that names them. They are committed, because the web image is built without the Archi submodule. `pnpm generate:check` compares them byte for byte with the submodule. The hints of the web app (`apps/web/src/generated/hints.ts`) are generated in the same way by `pnpm generate:hints` (`scripts/generate-hints.mjs`) from the hint pages of Archi's help plugin: their titles, and their bodies, which may hold only text and simple tags without attributes; the generator refuses a page with anything else.

The HealthyData client in `packages/healthydata-client/src/generated/` (its types, one function per operation, and the fetch client, by `@hey-api/openapi-ts` through `scripts/lib/openapi-client.mjs`) is generated from `packages/healthydata-client/openapi/healthydata.openapi.json`, a committed snapshot of HealthyData's OpenAPI document without its prose (descriptions, summaries, and examples, which are in Dutch) and without the tags that group its operations in the Swagger UI, which shape no request, answer, or type. When HealthyData `main` changes its contract, the smoke step "HealthyData contract" fails, also in the daily CI run. Then:

1. update the snapshot from the running smoke stack (`pnpm healthydata:contract:update`, or `pnpm healthydata:contract` to only compare);
2. regenerate the client (`pnpm generate:healthydata-client`);
3. adapt the callers to what changed, and review the diff of the snapshot and of `types.gen.ts` and `sdk.gen.ts`.

Some HealthyData responses have no schema in its OpenAPI (the validation capabilities, the triple transaction, and the dataset audit). Their types are written by hand in `packages/healthydata-client/src/untyped.ts`, and the contract check does not cover them.

The tests of `packages/semantic-install` validate the shapes the way HealthyData does: `shacl-engine` 1.1.3 with `@rdfjs/data-model` 2.1.2 and `@rdfjs/dataset` 2.0.3, the versions of HealthyData `main`, shapes and data in one graph. A hand-made stored model (`test/model-data.ts`) has every predicate with a shape, and the tests break one thing at a time. Models mapped by `packages/model-rdf` must conform as well: Archisurance, the kitchen sink, two Archi 5.5 fixtures, and generated models (`test/mapped-models.test.ts`). The generator tests in `scripts/lib/rdf-mapping.test.mjs` check that the RDF mapping fails on clashing predicates and on features it cannot store. They also check the assets against HealthyData's storage contract: no language tags, only the supported literal datatypes, and blank nodes only in RDF lists.

The `.archimate` round trips run on three kinds of models:
- the test models of `archi-master/tests`, compared byte for byte with what Archi saved;
- the frozen fixtures that Archi 5.5 saved (`packages/archimate-io/test/fixtures/archi-5.5/`, with a README on how they were made), and the kitchen sink model that the user checked and saved in Archi 5.5 desktop (`packages/archimate-io/test/fixtures/kitchen-sink/`);
- generated models.

The exchange formats of `packages/exchange` are tested with Archi's own tests of them, translated with their fixtures from the submodule (`test/archi-tests.test.ts`), and with WebArchi's tests: the form of an export of a small model with something of every kind, frozen in `test/fixtures/small-model.xml` after a check line by line against Archi's exporter; the import of what the format holds; the validation against the XSDs; and the round trips of Archisurance and the kitchen sink, of which a second round trip changes nothing.

CSV (`packages/exchange/src/csv/`, iteration 17) is tested with Archi's `CSVExporterTests` and `CSVImporterTests`, translated with the 13 files of their test data from the submodule (`test/csv-exporter.test.ts`, `test/csv-importer.test.ts`), and with WebArchi's tests of the whole files of an export, the encodings, the import of Archisurance's files into an empty model, Archi's messages of a refused file, and the reading of quoted fields and comments (`test/csv.test.ts`).

The import of a model into another (`importModel` of `packages/core`, iteration 17) is tested with Archi's `ModelImporterTests` on its `test.archimate` (`packages/archimate-io/test/import-model.test.ts`), and with WebArchi's tests of what Archi leaves untested (`packages/core/test/import-model.test.ts`): the status log, specializations and their images, the rebuild of an updated view, the reconnection and removal of connections, the class mismatch, and a model imported into itself.

The same models make round trips through the stored form in `packages/model-rdf`: mapped to triples and read back, they are canonically equal, and storing the model read back gives the same triples in the same order. `test/triple-counts.test.ts` holds the number of triples per reference model; a change of the mapping changes them deliberately. Generated models get their access and junction types from the value lists first, because storage refuses other values (ADR-0007).

`@webarchi/core/testing` exports fast-check arbitraries of complete, valid models (`archimateModel`), which pass the model checker and have random values for every attribute, with text that XML has to escape. Property tests compare models with `compareModels`, which names the path of every difference. They get an explicit timeout of 30 s, because a loaded machine can exceed the default 5 s.

`apps/app-api/test/operations.property.test.ts` applies random sequences of operations to Archisurance in memory (renames, documentation, properties, moves, creates, relationships, deletes, duplicates of views, and compounds), and then their inverses in reverse order: the stored triples of the mapping are the original ones, the model's last change aside. Operations that a rule refuses are left out, as a client would not send them. It runs 20 sequences of up to six operations in about 40 s.

The additional iteration 9 review regressions cover undo and redo of moves that reverse folder nesting, restores whose relationship endpoints or diagram concepts disappeared, and missing references in connections, view references, and specializations. Compound restores follow the same checks. The operations smoke checks the nested move and the refused restore against real HealthyData, then checks that export still works. The read-check tests also interrupt a relation read with a deletion: reconstruction errors trigger the same bounded consistency retry, while genuinely invalid stored data still reports its error.

Route tests for the app-api build the Fastify instance once per file in `beforeAll` (with an explicit hook timeout), not inside each test: a cold start of Fastify with swagger can exceed the 5 s test timeout on a loaded machine. `afterAll` closes the instance only if it was built (`app?.close()`), so a failing `beforeAll` is reported on its own instead of being masked by a teardown error.

### Large model and import performance budget

`buildLargeModel` in `@webarchi/core/testing` builds a deterministic large model with a fixed seed:
- 10,000 elements of every type in nested folders and 20,000 valid relationships;
- 400 views with 40 related elements each, their connections, nesting, notes, groups, and bendpoints.

That is about 63,000 identifiable objects and 10.4 MB of XML. The model is frozen through its fingerprint, the SHA-256 of its XML, in `packages/archimate-io/test/large-model.performance.ts`; a change of the generator or the serialiser has to update that fingerprint deliberately.

The test holds the import budget of iteration 3:

| Step | Budget | Measured on the development machine |
| --- | --- | --- |
| Import (`loadArchimateFile`: read, compatibility, default folders, model checker) | 5 s | 0.7 s alone, 1.1 s under the load of `pnpm check` |
| Write (`writeArchimateFile`) | 3 s | 0.25 s |
| Model checker (`checkModel`) | 2 s | 0.1 s |

The budgets leave room for slower CI runners. They catch costs that grow faster than the model, not a few per cent. Import and writing grow linearly: twice and five times the model (21 MB and 53 MB) took 1.4 s and 3.9 s to import.

`packages/model-rdf/test/large-model.performance.ts` holds the mapping budget of iteration 4 on the same model, which maps to 593,472 triples:

| Step | Budget | Measured on the development machine |
| --- | --- | --- |
| Map to triples (`modelToTriples`) | 2 s | 0.25 s alone, 0.3 s under the load of `pnpm check` |
| Read back (`triplesToModel`) | 3 s | 0.5 s |

`packages/core/test/validator.performance.ts` holds the validator's budget of iteration 16 on the same model: all eight checks of `validateModel` within 2 s; measured 0.3 s on the development machine. The validation read of the app-api reads a whole model as the export does, so the checks have to stay well within the hard limit of 10 s of a read.

`packages/exchange/test/large-model.performance.ts` holds the budgets of the Open Group Exchange Format of iteration 17 on the same model, a file of 19 MB:

| Step | Budget | Measured on the development machine |
| --- | --- | --- |
| Write (`writeExchangeXml`, with folders and a language) | 3 s | 1.0 s |
| Validate against the XSDs (`validateExchangeXml`, libxml2 through `libxml2-wasm`, the schema compiled once) | 10 s | 2.8 s |
| Read (`parseExchangeXml`) | 5 s | 2.2 s |

## Docker stacks

Starting a stack and running a suite or measurement against the smoke stack need this repository's stack lock, so the commands below run in a session (`pnpm stack:session`; see "CI"). A session around `up` alone frees the lock at once, so a run goes in one session from start to teardown.

| Stack | Web | App-api | HealthyData | PostgreSQL |
| --- | --- | --- | --- | --- |
| `webarchi-preview` | 5273 | 3200 | 3010 | not published |
| `webarchi-smoke` | 5274 | 3201 | 3011 | not published |
| `webarchi-production` | 5275, on `127.0.0.1` only | not published | not published | not published |

`webarchi-production` is no development stack: it runs on the production host, behind a reverse proxy there, needs no stack lock on that host, and is described in "Production stack" below.

The smoke stack also publishes, on `127.0.0.1` alone, Mailpit's API and SMTP ports `8026` and `1026` and the mock provider's `3012` (the services below). All published ports listen on `127.0.0.1` only, except the web of `webarchi-preview`: it listens on all interfaces, so the preview is reachable on the local network at `https://<preview-name>:5273`, where `<preview-name>` is the preview's DNS name, `WEB_NAME` of the installation's own `.cache/preview-settings` (outside Git, like every value of the installation; `scripts/lib/preview-settings.mjs`) (development agreements §10). A host that publishes the preview behind a reverse proxy of its own, such as Caddy on 443, points the name's A record at its public address; devices on the LAN then reach `https://<preview-name>` on 443 through the proxy and the router's hairpin NAT, instead of `:5273`. Between the move of the A record and the proxy's site for the name, `:5273` answers nobody by name. The preview's own ACME sidecar (DNS-01 through deSEC) stays: nginx on `:5273` keeps its certificate, which the proxy verifies by the name. With such a proxy, `WEB_TRUSTED_PROXY` in `.cache/preview-settings` names `net-web`'s gateway (`infra/docker/README.md`, "The web"), and `PUBLIC_WEB_URL=https://<preview-name>` in `.cache/preview-mail-credentials` makes the code mails name the address on 443 instead of `:5273`; both take effect with `pnpm stack:preview:update`. Both webs serve TLS ([ADR-0016](adr/0016-end-user-authentication-and-https.md)): the smoke web with a certificate of the stack's CA for `localhost`, which the scripts on this machine verify against `.cache/pki/smoke/root_ca.crt`, the preview web with a publicly trusted certificate for its DNS name (see "Preview stack"), so that `https://localhost:5273` warns in a browser. PostgreSQL and the CA publish no port (HealthyData authentication plan, W0): inspect the database over its local socket, the equivalent of a shell on the database host:

```bash
docker exec -it webarchi-smoke-healthydata-postgres-1 psql -U onedb -d onedb
```

Each stack runs seven services (the smoke stack two more: Mailpit and the mock provider), and a certificate sidecar for each process that holds a certificate or trusts the stack's root, the web included since iteration 20 (W0, ADR-0016, [infra/docker/README.md](../infra/docker/README.md)):

- `ca`: the stack's certificate authority (step-ca), with the one-shot `ca-fingerprint`, which hands its root's fingerprint on to the sidecars;
- `healthydata-postgres`: PostgreSQL 16 with TLS (`ssl=on`), with the database roles of HealthyData's phase 2 (W6): `onedb_api` (rows only) and `onedb_owner` (the owner of the database and of every OneDB object), both without a password; its `pg_hba.conf` takes TCP connections only over TLS, only from `net-db`, and only for those two roles, each with a client certificate whose CN is the role (W5, W6). Its bootstrap superuser `onedb` has no TCP line and is used over the local socket only. The init scripts create the schema, the roles and the file on an empty volume, so a smoke stack from before W6 needs `pnpm stack:test:down` first (`pnpm stack:test:up` refuses otherwise);
- `healthydata-schema`: applies the OneDB schema of HealthyData `main` on every start, and then `ANALYZE`, so that the planner statistics are current (until HealthyData#30 the schema cleared those of the value columns); it connects with `sslmode=verify-full` and logs in as `onedb_owner` with its sidecar's client certificate (CN `onedb_owner`), without a password, and prints `schema applied as onedb_owner with /CN=onedb_owner` last (W6);
- `healthydata-api`, which connects to PostgreSQL with `DB_SSL_MODE=verify-full` and logs in as `onedb_api` with the client certificate of its second sidecar, `healthydata-db-cert` (CN `onedb_api`), without a password (HealthyData's phases 1b.1 and 2);
- `semantic-install`: installs the install variant of the stack on every start, before the app-api starts (see below): the profile `empty` (the semantic assets of `packages/semantic-install`) or `demo` (also the demo model Archisurance); it authenticates to HealthyData by its sidecar's client certificate alone (CN `webarchi-installer`; W5c, without a secret since W5d);
- `app-api`: healthy as soon as it runs; it then loads the installed metamodel in the background (see "Readiness" below); it authenticates to HealthyData by its sidecar's client certificate alone (CN `webarchi-app-api`; W5c, without a secret since W5d);
- `web`: nginx with the production build and an `/api` proxy, over TLS on port 443 with the certificate its sidecar writes: `web-cert` from the stack's CA in the smoke stack (`web.webarchi-smoke.test` and `localhost`), `web-acme` from Let's Encrypt in the preview; a plain-HTTP request on the port is redirected to `https://`; `Strict-Transport-Security` only for the preview's DNS name (`WEBARCHI_WEB_HSTS_HOST`), never for `localhost`. After a renewal the web reloads nginx itself: a watcher in its entrypoint (`infra/docker/web-entrypoint.sh`) runs `nginx -s reload` once `tls.crt` has changed, within 30 seconds; the sidecars signal nothing. The container's health check asks nginx's loopback listener on port 80 inside the container, which is not published.
- `mailpit` (smoke stack only, iteration 20c, ADR-0017): Mailpit takes the app-api's mail over SMTP and keeps it in memory; the suites read it through its API at `http://127.0.0.1:8026/api/v1/` (its web interface at the same address), and the development app-api may send to its SMTP port `127.0.0.1:1026`. The preview has no Mailpit: it sends through the relay of `.cache/preview-mail-credentials`, when there is one;
- `oidc-mock` (smoke stack only, iteration 20b, decision 10.10 of the authentication plan): the mock OpenID Connect provider of `packages/oidc-mock` (`infra/docker/oidc-mock/Dockerfile`), which asserts whatever subject and claims an authorization request names, for the suites and the GUI tests. Its issuer is `http://127.0.0.1:3012`, published on the loopback interface, where the browser and the suites reach its authorization endpoint (a small form when the request names no `sub`; the claims `sub`, `email`, `name`, `email_verified`, `preferred_username`, and `nonce_override` for a refusal), while the app-api reaches its discovery document, token endpoint, and keys under the service's name on `net-sso` (`http://oidc-mock:3012`; decision 10.7), over plain HTTP, which `WEBARCHI_OIDC_ALLOW_HTTP=true` allows the smoke stack alone. The web is `localhost` and the provider `127.0.0.1`, so the callback is cross-site as it is in life. Its client, `webarchi-smoke-sso` with the fixed secret `SMOKE_OIDC_CLIENT_SECRET`, and its name on the sign-in screen, `Mock provider`, are in `scripts/lib/app-api-secrets.mjs`, kept equal to the compose file by its unit test. A test double, never for an installation; the preview's provider comes with its credentials file (workset O5);

A sidecar without a process, `smoke-cert`, holds the client certificate of the test scripts on this machine (CN `webarchi-smoke`, W5c). The stacks are laid out as if on separate hosts, with one network per hop (`net-ca`, `net-db`, `net-api`, `net-web`) and production-like names (`postgres.`, `healthydata.` and `ca.webarchi-<stack>.test`): the app-api and the web cannot reach PostgreSQL, and only the sidecars reach the CA.

### The CA of a stack

- `pnpm stack:*:up` and `stack:preview:update` start the CA first and export its root certificate to `.cache/pki/smoke/root_ca.crt` (or `.cache/pki/preview/`), with its fingerprint in `root_ca.fingerprint` next to it. Scripts on this machine that call into a stack over TLS trust that file (W3). Once the stack runs, they copy the test scripts' client certificate and key out of `smoke-cert` next to it, `webarchi-smoke.crt` and `webarchi-smoke.key` (W5c). The sidecar renews its certificate after two thirds of its lifetime, so a copy lives at least a third of it (8 of 24 hours): every script that calls HealthyData takes the copy again from the running sidecar first once it is past that point, and every minute while it runs (`scripts/lib/scripts-certificate.mjs`, W5d); `pnpm stack:test:certificate` (or `stack:preview:certificate`) takes it on demand, as for an app-api of `pnpm dev` that presents it.
- The CA issues only the names of its stack: an X.509 policy (`CA_POLICY_ALLOW_CN`, `CA_POLICY_ALLOW_DNS` of the `ca` service, written into its `ca.json` by HealthyData's `ca-entrypoint.sh`) lists exactly the CNs and DNS SANs of the stack's sidecars, kept in step by `scripts/lib/ca-policy.test.mjs` (W5c). A sidecar with a name outside the lists is refused, and the stack does not come up.
- The smoke stack's CA is a new one after every `pnpm stack:test:down`; its provisioner password is fixed and not secret (`scripts/lib/pki.mjs`).
- The preview's CA is persistent. `scripts/stack.mjs` generates its provisioner password into `.cache/preview-ca-password` and pins its root's fingerprint in `.cache/preview-ca-fingerprint` at its first start; an update whose CA presents another root stops before anything else changes. Keep both files with the preview's volumes.
- Every certificate lives 24 hours and is renewed by its sidecar after 16; a stack that was stopped longer gets new certificates at its next start.
- How to inspect a certificate, verify PostgreSQL by name, and test a renewal: [infra/docker/README.md](../infra/docker/README.md), "PKI".

### HealthyData's clients

HealthyData (from its phase 1) listens on HTTPS only and answers every call but `/health` and its OpenAPI documents only for a client it authenticates; it does not start without clients ([ADR-0015](adr/0015-access-to-healthydata.md)). Since W5d (HealthyData's phase 1b.2, `TLS_CLIENT_CERT: required` in both stacks) a client authenticates by its client certificate alone: a certificate of the stack's CA whose CN is the `certificateSubject` of a client in `AUTH_CLIENTS`. Anything else answers `401`, a bearer credential (`Authorization: Bearer <id>.<secret>`) included, and no caller sends one. Both stacks configure the clients (`AUTH_CLIENTS`, with `TLS_MODE: required` and `TLS_CLIENT_CA_FILE`), and every caller reaches HealthyData at `https://` and trusts the stack's root. HealthyData has no mutation token any more (its pull request #35; it refuses to start when `TRIPLE_MUTATION_TOKEN` is set).

| Client | Caller | Scopes | Certificate (CN = the client ID) |
| --- | --- | --- | --- |
| `webarchi-app-api` | the app-api | `triples:read`, `triples:write`, `triples:transaction`, `validation:read` | `app-api-cert` |
| `webarchi-installer` | `semantic-install` | all six | `semantic-install-cert` |
| `webarchi-smoke` | the test scripts on the host | all six | `smoke-cert`, copied to `.cache/pki/<smoke\|preview>/` |

- `AUTH_CLIENTS` holds no secret since W5d: the same fixed value in both compose files, kept equal to `authClients()` of `scripts/lib/healthydata-clients.mjs` by its unit test. CI needs no repository secret for it.
- The bearer secrets of W1 to W5c are gone: the smoke stack's fixed ones, the preview's `.cache/preview-healthydata-clients.json` (no longer read; kept only for the way back to W5c, see `commit-summaries/commit-summary-healthydata-auth-w5d.md`), and `pnpm stack:preview:rotate-client`. A certificate is renewed by its sidecar every 16 hours instead. The app-api and the installer refuse to start while one of their former variables (`HEALTHYDATA_CLIENT_ID`, `HEALTHYDATA_CLIENT_SECRET`, `HEALTHYDATA_INSTALL_CLIENT_ID`, `HEALTHYDATA_INSTALL_CLIENT_SECRET`) is set.
- How the stacks pass the certificates on and how to inspect them: [infra/docker/README.md](../infra/docker/README.md), "HealthyData's clients" and "Client certificates".
- **The switch to `required`** of an environment that ran under `optional` (W5c) has a precondition: every caller has run through a renewal of its certificate and past the expiry of the one it had before, with its requests authenticated by the certificate and no `certificate-ignored` warning for it in HealthyData's log (HealthyData #44). `pnpm healthydata:certificates -- <preview|test>` checks it in a running stack and changes nothing.

### The app-api's end users

Since iteration 20 ([ADR-0016](adr/0016-end-user-authentication-and-https.md)) the app-api has users of its own, stored as triples in OneDB (the `acc:` vocabulary), sessions as signed tokens, and a first admin created at start. Its two secrets reach it as Compose secrets from variables that `scripts/stack.mjs` sets (`scripts/lib/app-api-secrets.mjs`, with its unit test):

| | Smoke | Preview |
| --- | --- | --- |
| Session key (`WEBARCHI_SESSION_KEY_FILE`) | fixed and not secret: `SMOKE_SESSION_KEY`, marked `not-secret:`, which the app-api takes only with `WEBARCHI_ALLOW_NOT_SECRET_KEYS=true` | generated once into `.cache/preview-session-key` (mode `0600`); a new file and an update sign everyone out |
| First admin (`WEBARCHI_BOOTSTRAP_ADMIN_PASSWORD_FILE`) | the first admin (signing in as `admin@webarchi-smoke.test`) with the fixed password `SMOKE_ADMIN_PASSWORD` (`webarchi-smoke-admin-not-secret`), without a forced change | the first admin with the password generated once into `.cache/preview-admin-password` (mode `0600`), to be changed at the first login |
| First admin's address (`WEBARCHI_BOOTSTRAP_ADMIN_EMAIL`, iteration 20c) | `admin@webarchi-smoke.test` (`SMOKE_ADMIN_EMAIL`), verified by configuration | `ADMIN_EMAIL` of `.cache/preview-mail-credentials` (mode `0600`, the user's), verified by configuration; `pnpm stack:preview:update` refuses to start without it |
| Single sign-on (`WEBARCHI_OIDC_ISSUER` and the rest, iteration 20b) | the stack's mock provider (`oidc-mock`, above): issuer `http://127.0.0.1:3012`, discovery under `http://oidc-mock:3012`, client `webarchi-smoke-sso` with the fixed secret `SMOKE_OIDC_CLIENT_SECRET` (a Compose secret from `WEBARCHI_OIDC_CLIENT_SECRET`, which `scripts/stack.mjs` sets for the smoke stack), name `Mock provider`, provisioning `none`, `WEBARCHI_OIDC_ALLOW_HTTP=true`; the local login stays on | none yet: the provider's registration from `.cache/preview-oidc-credentials` (workset O5) |
| Mail (`WEBARCHI_SMTP_URL`, `WEBARCHI_MAIL_GRAPH_TENANT_ID`, and the rest, iteration 20c) | Mailpit (`smtp://mailpit:1025`), sender `webarchi@webarchi-smoke.test`, the web `https://localhost:5274` | Microsoft 365 through Microsoft Graph (decision 9.8: `GRAPH_TENANT_ID`, `GRAPH_CLIENT_ID`, `GRAPH_CLIENT_SECRET` as a Compose secret, and `MAIL_FROM`, the mailbox that sends; "The mail through Microsoft 365" below), or an SMTP relay (`SMTP_URL`, `SMTP_USER`, `SMTP_PASSWORD` as a Compose secret, `MAIL_FROM`), from `.cache/preview-mail-credentials`; optional: without a transport the sign-in by code answers `503 MailUnavailable` |

- The first admin is created when the dataset holds no user; once a user exists the file is ignored, and the log says so. Without the file and without users the app-api starts and answers `503 NoUsers` on the login, so a misconfigured stack says what it lacks.
- **Break-glass:** `WEBARCHI_BOOTSTRAP_ADMIN_RESET=true` in the environment of `pnpm stack:<stack>:update` passes through to the app-api for that start: it sets the first admin's password from the file again, enables the account, requires a change, and ends its sessions, logged loudly. Put a new password in the file first, update with the variable, and update once more without it.
- **Grants** (ADR-0016, section 2.2): a model's content is reached through a grant only (`reader`, `editor`, `owner`); the creator of a model or template is its owner; admins and model admins see every model in the list and administer the grants, giving themselves access visibly. At every start the app-api gives `admin` an owner grant on every model without one (decision 5.10), the demo model included: the app-api starts after the installer, so the models it installed are adopted at once.
- The host-side scripts and the suites sign in by e-mail address with the bearer form (`POST /api/session` with `email`, `password`, and `bearer: true`, then `Authorization: Bearer …`; `scripts/lib/app-api-session.mjs`) as the smoke stack's admin (`SMOKE_ADMIN_EMAIL`), whose address the configuration verifies, who owns every model the suites import or create; the web uses the cookie `webarchi_session_<stack>`. The smoke suite also keeps five role users with the fixed password `SMOKE_ROLE_PASSWORD` and the addresses `<name>@webarchi-smoke.test` (`smokeRoleEmail` of `scripts/lib/app-api-secrets.mjs`), created at its first run and found again by every later one; a user an admin made answers its first password sign-in with `403 EmailNotVerified` and a mailed code, which the suites read from Mailpit (`scripts/lib/mailpit.mjs`; `tests/gui/mailpit.ts` for the GUI tests) and enter at `POST /api/session/code/verify`, which verifies the address (ADR-0017); the read smoke runs as the reader and the operations smoke as the editor (`useToken` of the session helper). Every route but `GET /api/health`, the sign-in routes (`POST /api/session`, `POST /api/session/code`, `POST /api/session/code/verify`, `GET /api/session/methods`, and `GET /api/session/oidc/start` and `/callback` since iteration 20b), and the OpenAPI document refuses a caller without a session (`401 Unauthenticated`, `WWW-Authenticate: Bearer`); `<base>actor/system` acts outside requests only, for the registry and the first admin at start.

### Semantic installation

The one-off service `semantic-install` runs `node packages/semantic-install/src/cli.ts install`. It compares the asset triples in HealthyData with the assets of the profile (the generated metamodel, rules, viewpoints, and shapes, and the hand-written access vocabulary `access.ttl` with `access-shapes.ttl`, ADR-0016):

- nothing to do: no writes (about 3 seconds; the 3,841 rule resources are read without RDF metadata, because their shape is fixed);
- missing triples: one all-or-nothing `POST /triples/batch`, then a check that the installed triples equal the assets and `POST /validation/dataset`;
- stale triples of older assets or of an older demo model: one `POST /triples/transaction` that deletes them and adds the missing ones, as the installer's client (its `triples:transaction` and `shapes:write`). Under `empty`, a stored demo model is stale too, so switching from `demo` to `empty` removes it; imported models are never part of a profile and stay.

### Install variants

| Stack | Variant | How to choose it |
| --- | --- | --- |
| `webarchi-preview` | `empty` until another is chosen | `pnpm stack:session pnpm stack:preview:update -- --profile demo` or `-- --profile empty`. The preview keeps the chosen variant in `.cache/preview-install-profile`, so a plain `pnpm stack:preview:update` installs it again. |
| `webarchi-smoke` | always `demo` | The smoke suite relies on the demo model; `--profile empty` is refused. |

The demo model belongs to the installation (its fixed ID `demo-archisurance`), but its content is kept as stored: under `demo`, an installation adds it from its file only when it is missing, and keeps a stored one as it is, edits included (decided by the user on 2026-10-11, ADR-0014). Switching to `empty` removes it, and switching back to `demo` installs it again from its file. A stored demo model is therefore not migrated by an installation: when a new mapping needs other triples, it is migrated as an imported model would be, as an explicit step. Imported models are never part of a profile.

The same command checks or installs against any HealthyData from the host. Pass the profile of that stack: under another profile, the check reports the demo model as stale, and an installation removes it. Give a client certificate of the stack (from the host, the scripts' copy, which `pnpm stack:test:certificate` takes current) and trust the stack's root:

```bash
pnpm stack:test:certificate
HEALTHYDATA_API_BASE_URL=https://localhost:3011 \
HEALTHYDATA_INSTALL_CLIENT_CERT_FILE=.cache/pki/smoke/webarchi-smoke.crt \
HEALTHYDATA_INSTALL_CLIENT_KEY_FILE=.cache/pki/smoke/webarchi-smoke.key \
NODE_EXTRA_CA_CERTS=.cache/pki/smoke/root_ca.crt \
node packages/semantic-install/src/cli.ts check --profile demo
```

Asset triples are found by their `rdf:type` under `https://synarch.nl/ns/` (`VOCABULARY_BASE` of `@webarchi/core`), plus the skolemized list nodes under `https://synarch.nl/.well-known/genid/`. Model data lives under `SEMANTIC_BASE_IRI`. Imported models are never touched; the demo model (`demo-archisurance`) belongs to the installation, which installs, restores, or removes it according to the profile.

### Readiness

The app-api loads the installed metamodel in the background after start and retries every 5 seconds until it succeeds. `GET /api/health` reports it under `dependencies.metamodel` (`idle`, `loading`, `loaded`, or `failed` with a code) and answers `degraded` until it is loaded; `GET /api/metamodel` answers `503` (`MetamodelLoading` or the failure code) in the meantime and never loads it itself.

The Docker healthcheck only checks that the app-api runs, so a metamodel problem degrades the app-api but does not keep the web service from starting. `pnpm stack:*:up` and `stack:preview:update` then wait up to 2 minutes for the metamodel and report the result (a warning, not a failure), and the smoke suite waits for it in its own step.

### Smoke stack

```bash
pnpm stack:session bash -c 'trap "pnpm stack:test:down" EXIT; pnpm stack:test:up && pnpm smoke:integration'
```

`stack:test:down` also removes the volumes, the CA's included. The smoke stack may be polluted and rebuilt. Do not use it for manual preview or demos.

### Preview stack

```bash
pnpm stack:session pnpm stack:preview:update
```

This command starts the preview or updates it:

- HealthyData is moved to `origin/main` and rebuilt;
- the schema is applied idempotently;
- the install variant is installed or updated: the profile that `--profile` chose, or the one the preview kept (stale triples are replaced as the installer's client, with its certificate);
- the app-api and web are rebuilt;
- the PostgreSQL volume and the CA's volume are kept.

Further:

- `pnpm stack:preview:stop` and `pnpm stack:preview:down` stop the stack without deleting data.
- `pnpm stack:preview:destroy -- --confirm` and `pnpm stack:session pnpm stack:preview:reset -- --confirm` delete the preview data, and its CA with the pinned fingerprint. Only use them on explicit request; without `--confirm` the script refuses.
- **The installation's own values** stay outside Git (`AGENTS.md`, "The installation's own values stay out of Git"), in files under `.cache/` that the user keeps: `preview-settings` (mode `0600`, `KEY=VALUE` lines, each key once; `scripts/lib/preview-settings.mjs`) with `WEB_NAME`, the preview's DNS name, which `pnpm stack:preview:update` requires, and `WEB_TRUSTED_PROXY`, the proxies in front of the web (empty: none; for a reverse proxy on the host, `net-web`'s gateway); `preview-dns-credentials` and `preview-mail-credentials` for the secrets (below); and `preview-notes.md` for the installation's own notes. In the environment, `WEBARCHI_PREVIEW_WEB_NAME`, when not empty, and `WEBARCHI_WEB_TRUSTED_PROXY`, when set at all (empty turns the file's proxies off), win over the settings file. Every proxy is checked as the web checks it, an address or a CIDR range of at least /8 or /16, before anything is rebuilt; `pnpm stack:preview:update` names the proxies it hands on, or warns that it trusts none. A broken settings file stops a start, never `stop` or `down`; `reset` checks what a start needs before it deletes anything.

  ```bash
  install -m 600 /dev/null .cache/preview-settings
  printf 'WEB_NAME=%s\nWEB_TRUSTED_PROXY=\n' '<preview-name>' > .cache/preview-settings
  ```

- **The web's certificate** (ADR-0016): the ACME sidecar `web-acme` obtains a Let's Encrypt certificate for the preview's DNS name (`WEB_NAME` of `.cache/preview-settings`, or `WEBARCHI_PREVIEW_WEB_NAME`) with the DNS-01 challenge and renews it daily once 30 days are left. The challenge record is delegated to a zone of its own, so that the token on this machine can change nothing but that record: in the name's own zone, an `A` record for the name points at the host's address on the local network (a DHCP reservation on the router should keep that address, as a new lease breaks the record), an `NS` record delegates a subzone, for example `acme.<zone>`, to deSEC's nameservers, and a `CNAME` for `_acme-challenge.<name>` points into that subzone; lego follows the CNAME and writes the TXT record at deSEC, and waits up to ten minutes until every nameserver of the zone serves it (`ACME_PROPAGATION_TIMEOUT`; deSEC's second nameserver follows the first a minute or two behind). A first certificate that still fails, because a lagging node answered Let's Encrypt from another vantage point, is tried again after five minutes (`ACME_RETRY_DELAY`), in the sidecar's own process, so that no loop uses up Let's Encrypt's five failed validations per name and hour; meanwhile the web waits for the sidecar, and when `pnpm stack:preview:update` gave up before the certificate came, running it again once `docker logs webarchi-preview-web-acme-1` shows the certificate starts the web. The user keeps the credentials in `.cache/preview-dns-credentials` (mode `0600`, outside Git), lines `DESEC_TOKEN=<the token of the deSEC zone>` and `ACME_EMAIL=<the account's e-mail>`, optionally `ACME_SERVER=staging` for a rehearsal against Let's Encrypt's staging CA, whose certificate nobody trusts; `pnpm stack:preview:update` refuses to start without the file and says what it needs. lego's account key and certificates persist in the sidecar's own volume `web_acme_state` (part of the preview's state; a folder per ACME server, so a staging rehearsal leaves production nothing to renew); `docker logs webarchi-preview-web-acme-1` shows the issuance. The way back, should the delegation fail: the smoke stack's variant, a `web-cert` sidecar from the preview's CA with the stack's root installed on every device (the plan, decision 5.4).
- On its first start, the preview generates its CA's provisioner password in `.cache/preview-ca-password`. Keep it with the preview's volumes, outside Git. The `.cache/preview-mutation-token` of earlier updates is no longer used since W4, and `.cache/preview-healthydata-clients.json` (the client secrets of W2 to W5c) since W5d; both may be deleted, the latter once the way back to W5c is no longer needed (`commit-summaries/commit-summary-healthydata-auth-w5d.md`).
- On its first start with the app-api of iteration 20, the preview also generates `.cache/preview-session-key` and `.cache/preview-admin-password` (mode `0600`); `scripts/stack.mjs` names the password's file in its output, never the password, which is the first admin's first one only ("The app-api's end users"). Keep both with the preview's volumes, outside Git: a lost key signs everyone out at the next update, nothing more.
- **The mail through Microsoft 365** (iteration 20c, decision 9.8, the user's choice of 2026-11-02): Exchange Online no longer takes SMTP with a password, so the app-api sends through Microsoft Graph (`apps/app-api/src/mail/graph.ts`) with the client credentials of an app registration, and Exchange Online's RBAC for Applications lets it send as one mailbox only. Once, by the tenant's admin, in the portals or in PowerShell 7 (`pwsh`), which also runs on a headless Linux host in the user's own folder, with the modules ExchangeOnlineManagement, Microsoft.Graph.Authentication, and Microsoft.Graph.Applications (`Install-PSResource -Scope CurrentUser`); both sign in with a device code, which the admin enters at `microsoft.com/devicelogin` on another device. Run Exchange Online and Microsoft Graph in separate `pwsh` sessions: their libraries conflict in one.
  1. The sender: a shared mailbox, which needs no licence, for example `webarchi@<domain>` (Exchange admin center, Recipients, Mailboxes, Add a shared mailbox; or `New-Mailbox -Shared -Name "WebArchi" -DisplayName "WebArchi" -Alias webarchi -PrimarySmtpAddress <sender>` after `Connect-ExchangeOnline -Device`).
  2. The app registration (Microsoft Entra admin center, App registrations, New registration, single tenant, for example "WebArchi preview mail"): note its Directory (tenant) ID and Application (client) ID; under Certificates & secrets add a client secret and note its Value (not its Secret ID), which shows once only. Give it no API permission in Entra: a `Mail.Send` granted there would reach every mailbox. The secret can also go straight into the file of step 4 without being shown, in a Microsoft Graph session in the repository's root on the preview's Linux host (`Add-MgApplicationPassword` takes the registration's own Object ID). The snippet replaces a `GRAPH_CLIENT_SECRET` line the file has, as at a renewal, keeps every other line, and leaves the file at mode `0600`; it stops at the first error, and then `$secret` still holds the new secret, so that the write can be repeated, or the secret deleted in Entra:

     ```powershell
     $ErrorActionPreference = 'Stop'
     Connect-MgGraph -Scopes "Application.ReadWrite.All" -UseDeviceCode -NoWelcome
     $app = Get-MgApplication -Filter "appId eq '<client-id>'"
     $secret = Add-MgApplicationPassword -ApplicationId $app.Id -PasswordCredential @{ displayName = 'WebArchi preview'; endDateTime = (Get-Date).AddMonths(24) }
     $file = '.cache/preview-mail-credentials'
     $kept = @(if (Test-Path $file) { Get-Content $file | Where-Object { $_ -notmatch '^\s*GRAPH_CLIENT_SECRET=' } })
     Set-Content $file ($kept + "GRAPH_CLIENT_SECRET=$($secret.SecretText)")
     chmod 600 $file
     Remove-Variable secret; Disconnect-MgGraph
     ```

  3. The scope, in Exchange Online PowerShell, with the Object ID of the app's Enterprise application (its service principal), not the one of the registration: with the registration's, `New-ServicePrincipal` answers `AADServicePrincipalNotFound`. Entra shows it under Enterprise applications; in a Microsoft Graph session `Get-MgServicePrincipal -Filter "appId eq '<client-id>'" | Select-Object Id` answers it, and `New-MgServicePrincipal -AppId '<client-id>'` creates the service principal when there is none.

     ```powershell
     Connect-ExchangeOnline -Device
     New-ServicePrincipal -AppId <client-id> -ObjectId <enterprise-app-object-id> -DisplayName "WebArchi preview mail"
     New-ManagementScope -Name "WebArchi sender" -RecipientRestrictionFilter "PrimarySmtpAddress -eq '<sender>'"
     New-ManagementRoleAssignment -App <client-id> -Role "Application Mail.Send" -CustomResourceScope "WebArchi sender"
     Test-ServicePrincipalAuthorization -Identity <client-id> -Resource <sender>
     ```

     The test answers `InScope: True` for the sender and `False` for any other mailbox; the assignment can take up to two hours to apply. The access token that Entra issues carries no role for it (Exchange Online checks the scope at the send), so the proof is a send: Graph accepts one as the sender (`202`) and refuses one as any other mailbox of the tenant (`403 ErrorAccessDenied`).
  4. `.cache/preview-mail-credentials` (mode `0600`, outside Git; nothing of it is printed), each key once: the update refuses a file that others may read and a key given twice, so that a placeholder never replaces the secret of step 2's snippet. With that snippet, write the other lines only:

     ```bash
     ADMIN_EMAIL=<the first admin's address>
     GRAPH_TENANT_ID=<tenant-id>
     GRAPH_CLIENT_ID=<client-id>
     # GRAPH_CLIENT_SECRET=<the secret's Value>, by step 2's snippet or by hand, once
     MAIL_FROM=<sender>
     # Optional: the web the mail names; https://<preview-name>:5273 by default.
     # PUBLIC_WEB_URL=https://<preview-name>
     ```

  The sender's domain needs SPF (`include:spf.protection.outlook.com`), DKIM (the two `selector*._domainkey` records of Microsoft 365), and DMARC, as for any mail of the tenant. A client secret expires (at most after 24 months): add a new one before, by step 2's snippet, which replaces the line, or by replacing the line's value by hand, and run `pnpm stack:preview:update`, which hands the app-api its new secret file; then delete the old secret in Entra. A refusal by Entra or Graph is in the app-api's log with its code (`invalid_client`, `ErrorAccessDenied`), never with the secret or the token.

### Production stack

The production installation (issue #137) runs `webarchi-production` (`infra/docker/docker-compose.production.yml`) on a host of its own, behind a reverse proxy on that host that terminates TLS for the public name on 443. Its layout, and why it differs from the preview, is in [infra/docker/README.md](../infra/docker/README.md), "The production stack".

| Command | What it does |
| --- | --- |
| `pnpm stack:prod:up`, `pnpm stack:prod:update` | Starts or updates the stack from the current checkout and keeps every volume: as with the preview's update, HealthyData moves to `origin/main` and is rebuilt, the schema is applied, the profile `empty` is installed, and the app-api and the web are rebuilt. Ends with the health check of `status`, with the revision it built, and exits non-zero when that fails. |
| `pnpm stack:prod:status` | The health check, for a rollout to decide by: every long-running service runs and is healthy, the one-shot services (`ca-fingerprint`, `healthydata-schema`, `semantic-install`) exited 0, the web answers its page at `https://127.0.0.1:5275/`, and the app-api answers `ok` (HealthyData up, the metamodel loaded) through the web's `/api/health`, over TLS verified against the stack's root by the name `localhost`, as the reverse proxy reaches it. Prints a line per check; exits 0 when all pass, 1 otherwise. |
| `pnpm stack:prod:backup` | Writes a dump of OneDB, read only, to `.cache/production-backups/` (or the folder `WEBARCHI_PRODUCTION_BACKUP_DIR` names): `pg_dump --format=custom` as the bootstrap superuser over PostgreSQL's local socket, in one snapshot, under a temporary name; read back in full by `pg_restore --verbose --file=/dev/null` in the same container, which decodes every table's rows and restores nothing, and named `webarchi-production-onedb-<UTC time>.dump` only when that succeeds and has read rows; mode `0600` in a folder of mode `0700`, with a `.json` beside it that records its size, SHA-256, table count, time, and the revisions of the running HealthyData and app-api. Exits non-zero, leaving neither file, when PostgreSQL does not run or any step fails. The name is reserved for the run (`<name>.lock`), so that a second backup of the same second is refused instead of sharing its files. |
| `pnpm stack:prod:stop` | Stops the containers; every volume stays. `pnpm stack:prod:up` starts them again. |

- **Nothing removes production data.** There is no `down`, `destroy`, or `reset` for production, and `--profile demo` is refused: the stack starts with the semantic assets only and never installs the demo model. No script removes its volumes (`ca_data` and `healthydata_postgres_data` hold its state).
- **No stack lock on the production host.** That host runs neither the smoke stack nor the preview, so `up` and `update` run without `STACK_LOCK_DIR` and without `pnpm stack:session`. Where `STACK_LOCK_DIR` is set, on a development machine, they take the lock like the development stacks (`pnpm stack:session`), as they sync the same clone `.cache/healthydata`. Its ports and subnets differ from those of the development stacks.
- **The checkout it builds.** The images are built from the working tree, so `up` and `update` refuse a checkout with changes or with files Git does not ignore (`git status`), and a commit that is not on `origin/main` (`git merge-base --is-ancestor HEAD origin/main`); an earlier commit of `main`, a rollback, is taken. `--allow-unmerged` (`pnpm stack:prod:update -- --allow-unmerged`) builds a commit of a branch, for a test run of the stack itself only. After the build they check the checkout again, and fail when it changed meanwhile: the images may then hold other code than the revision they report, and the update is run again from the restored checkout. HealthyData follows `origin/main` as in the preview, and `WEBARCHI_HEALTHYDATA_REF` is refused.
- **The reverse proxy** forwards to `https://127.0.0.1:5275`, the one published port, keeps the request's `Host`, sets `X-Forwarded-For`, and verifies the web's certificate by the name `localhost` against `.cache/pki/production/root_ca.crt`, the root of the stack's own CA, which `up` exports and which does not change while `ca_data` is kept; it trusts no other root for this hop (Caddy: `tls_trust_pool file` and `tls_server_name` in the `transport http` of its `reverse_proxy`). The web's certificate is renewed by its sidecar and reloaded by nginx; the proxy needs nothing for it. nginx sends `Strict-Transport-Security` for a year for the public name.
- **The client's address.** nginx trusts `net-web`'s gateway (`10.231.23.1`) for `X-Forwarded-For`, where every connection to the loopback port comes from, and passes the client's address on to the app-api, which logs it as the request's `remoteAddress` and counts its login limits by it.
- **The installation's own values** stay outside Git, in files under `.cache/` of the production checkout (mode `0600`):
  - `production-settings`, the user's: `WEB_NAME=<public-name>`, the name the reverse proxy serves, which the HSTS header and the mail take; `up` and `update` refuse to start without it.
  - `production-mail-credentials`, the user's: the form of the preview's `preview-mail-credentials` ("The mail through Microsoft 365" above), with `ADMIN_EMAIL`, the first admin's address, required, and optionally one mail transport; `PUBLIC_WEB_URL` defaults to `https://<public-name>`.
  - generated at the first start: `production-ca-password`, `production-ca-fingerprint` (the pinned root), `production-postgres-password`, `production-session-key`, and `production-admin-password`, the first admin's first password, changed at the first login. `WEBARCHI_BOOTSTRAP_ADMIN_RESET=true pnpm stack:prod:update` is the break-glass, as for the preview ("The app-api's end users").

  ```bash
  install -m 600 /dev/null .cache/production-settings
  printf 'WEB_NAME=%s\n' '<public-name>' > .cache/production-settings
  install -m 600 /dev/null .cache/production-mail-credentials
  printf 'ADMIN_EMAIL=%s\n' '<admin-address>' > .cache/production-mail-credentials
  ```

- **A backup holds OneDB**: the semantic assets, the models, and the users and their grants under `acc:`. It does not hold the CA's volume or the `.cache/production-*` files; keep those with the host's own backup, as a new CA means a new pinned root for the reverse proxy. The backups are not rotated: older dumps stay until they are removed. A restore is not part of these commands (iteration 22, [#101](https://github.com/SynArch-NL/WebArchi/issues/101)).
- **A rollout** takes these steps on the production host: check out the commit of `main` to roll out, `pnpm stack:prod:backup`, `pnpm stack:prod:update`; a non-zero exit of either stops it. `pnpm stack:prod:status` answers the same question at any later time.
- **A test run** of the stack on a development machine uses example values (`WEB_NAME=webarchi.example.org`, `ADMIN_EMAIL=admin@example.org`) and `--allow-unmerged`, in a session where the machine has the lock (`pnpm stack:session pnpm stack:prod:up -- --allow-unmerged`). No script removes it afterwards: its containers, networks, and volumes, `.cache/production-*`, and `.cache/pki/production` are removed by hand.

## HealthyData follows `main`

The stacks build HealthyData from `.cache/healthydata`, a clone managed only by scripts. What happens:

1. `pnpm healthydata:sync` (automatically before every `up`/`update`) fetches `origin/main`, checks the clone out there detached, and removes local changes.
2. The HealthyData image is built with `infra/docker/healthydata.Dockerfile`. It uses the Node base image from the Dockerfile of HealthyData `main` and gets the commit as the label `org.opencontainers.image.revision`.
3. `pnpm healthydata:check` compares the label of every running stack with `git ls-remote origin refs/heads/main`. The smoke suite stops on a difference.

PostgreSQL does not follow automatically: a PostgreSQL major upgrade requires an explicit data migration.

**A readiness run against a HealthyData branch.** Before HealthyData merges a phase of its authentication plan, it asks its consumers to confirm that their suites pass against the phase branch (HealthyData authentication plan, section 5). `WEBARCHI_HEALTHYDATA_REF=<branch>` (with or without `origin/`) makes the smoke stack, `pnpm healthydata:sync`, `pnpm healthydata:check` and the smoke suite's revision step follow that branch instead of `main`:

```bash
pnpm stack:session bash -c 'WEBARCHI_HEALTHYDATA_REF=feat/auth-phase-1 pnpm stack:test:up && WEBARCHI_HEALTHYDATA_REF=feat/auth-phase-1 pnpm smoke:integration && pnpm test:gui'
pnpm stack:session pnpm stack:test:up    # back to main
```

Its results say nothing about WebArchi's `main`, and commit summaries do not count them as smoke runs. The preview refuses the variable: it always follows `main`.

## Smoke suite

Every route of the app-api but `GET /api/health`, the sign-in routes (`POST /api/session` and the two code routes of ADR-0017), and `GET /api/docs/openapi.json` needs a session ([ADR-0016](adr/0016-end-user-authentication-and-https.md)): the suite signs in as the smoke stack's first admin with the bearer form through `scripts/lib/app-api-session.mjs`, whose `installSession` wraps the process's `fetch`, so that every call to the app-api, through the web's `/api` included, carries the token unless the step sends its own `authorization` or `cookie` header or marks the call `anonymous`. The read smoke, the operations smoke, and the measurements share it; the step that ends every session of the admin renews it.

`tests/integration/smoke-suite.mjs` checks:

| Step | Check |
| --- | --- |
| HealthyData runs origin/main | revision label of the running container = `origin/main` |
| HealthyData is healthy | `GET /health`, reporting what HealthyData says it enforces (`authentication.mode`, `tls.mode`; from its phase 1) |
| HealthyData's certificate | once `/health` reports `tls.mode = required`: the certificate that HealthyData serves chains to the stack's exported root, names the host, and lives at most 24 hours, as the sidecar issues it. Required since the HealthyData URL is `https` (W4) |
| only certificates | `/health` reports `authentication.mode = enforced` and `tls.clientCertificates = required` (anything else fails since W5d): `GET /triples` answers the same `401` with `WWW-Authenticate: Bearer` without anything, with a bearer credential alone, with a certificate of another CA with the CN `webarchi-smoke` (made by `openssl` for the step) alone and with a bearer credential, and `200` with the scripts' certificate (ADR-0015) |
| the app-api's scopes | with the same: as `webarchi-app-api`, from inside the app-api's container with its own certificate (`docker exec … node`, so that its key stays in its host group), a shape insert answers `403` naming `shapes:write` and writes nothing, `POST /validation/dataset` `403` naming `validation:audit`, and the capabilities `200` |
| client certificates | with the same: with the test scripts' certificate alone, `GET /triples` answers `200` and a dry run of `POST /triples/transaction` `200`; with the certificate and a bearer credential of another client `401` (`conflicting-credentials`) (W5c, W5d) |
| the CA's policy | the stack's CA, asked from inside `smoke-cert`, refuses each list's probe for that list: CN `webarchi-intruder` with the allowed SAN `webarchi-smoke.webarchi-smoke.test` (`cn name "webarchi-intruder" not allowed`), and `webarchi-smoke` without a SAN, the bare label (`dns name "webarchi-smoke" not allowed`) (W5c); and the bootstrap superuser `onedb` with the allowed SAN `onedb-api.webarchi-smoke.test` (`cn name "onedb" not allowed`, W6) |
| HealthyData's database TLS | `/health` reports `database.ssl` (HealthyData's phase 1b.1) with `mode = verify-full`, and the client certificate (and PostgreSQL's, once reported) valid and at most 24 hours long. Required since `pg_hba.conf` asks for the client certificate (W5) |
| PostgreSQL sees TLS | after a read of HealthyData, PostgreSQL's `pg_stat_ssl` (read with `docker exec … psql` over its local socket) shows at least one TCP connection, every one of the role `onedb_api`, over TLS, with a client certificate whose CN is `onedb_api` (W6) |
| `pg_hba.conf` | `pg_hba_file_rules`: every line readable, every TCP line either `hostssl … onedb_api … cert`, `hostssl … onedb_owner … cert` or `hostnossl … reject` (IPv4 and IPv6), and both role lines there; and from PostgreSQL's own container, with the superuser's password, a login as `onedb_api` is refused without TLS (`pg_hba.conf rejects connection`) and with TLS but no certificate (`connection requires a valid client certificate`), and one as `onedb_owner` with TLS but no certificate likewise |
| the bootstrap superuser | a login as `onedb` over TLS with its password is refused for want of any line (`no pg_hba.conf entry`, W6) |
| the database roles | `onedb_api` and `onedb_owner` log in, have no password, and are neither superuser nor allowed to create roles or databases, replicate or bypass row-level security; the database and every relation of its public schema belong to `onedb_owner` (W6) |
| HealthyData's role | as `onedb_api` (`SET ROLE` over the local socket, in a transaction that is never committed), `CREATE TABLE`, `TRUNCATE "Triples"`, `DROP TABLE "Triples"` and `DELETE FROM "dataTypes"` are refused with `42501`, and a read and a row write of `Triples` succeed (W6) |
| the schema service | its container exited 0, and its last run printed `schema applied as onedb_owner with /CN=onedb_owner` (W6) |
| SHACL Core 1.0 | `GET /validation/capabilities` reports the profile `SHACL Core 1.0` |
| HealthyData contract | the OpenAPI document of the running HealthyData, without its prose and operation tags, equals the snapshot that `packages/healthydata-client` is generated from |
| semantic assets | the viewpoints, a relationship rule, the `mdl:` vocabulary, and the model shapes are installed |
| installation profile | the installer's read-only comparison (`readInstallationState`) finds the assets and the demo model of the profile `demo` current |
| dataset audit | `POST /validation/dataset` is valid before the imports, after the imports and edits, and after the deletes of the cleanup |
| app-api | `GET /api/health`: `status: ok`, HealthyData `up`, `Server-Timing` header present |
| OpenAPI | `GET /api/docs/openapi.json` contains `/api/health`, the model routes, and the read routes of ADR-0011 |
| metamodel | `GET /api/metamodel`: 72 concept types, 25 viewpoints, a relationship rule |
| demo model | `GET /api/models` lists `demo-archisurance` with the source `Archisurance.archimate` and no import time; its export is canonically equal to Archisurance |
| import | `POST /api/models/import` of Archisurance (296 concepts, 17 views) and the kitchen sink (4 images): `201` with a `location`, whose `GET` answers the model's summary |
| list | `GET /api/models` lists both, with their file names |
| export | `GET /api/models/:id/export` gives a file that is canonically equal to the imported one (`loadArchimateFile` and `compareModels`), with byte-equal images and the imported file name |
| reference models | every other reference model of `packages/model-rdf/test/reference-models.ts` that Archi's model checker accepts (eleven) imports, and its export is canonically equal to its file, with byte-equal images; one that the checker refuses is refused with `400` `ModelCheckFailed`. A file without a default folder gets one with a new ID at every opening, as in Archi, so the comparison takes the IDs of the stored copy for those folders |
| round trip | the export of the kitchen sink imports again, and its export is byte for byte the first |
| exchange export | `GET /api/models/demo-archisurance/export?format=exchange&language=en`: an Open Exchange file, validated by the app-api against the XSDs of the format, within 10 seconds |
| exchange round trip | that file imports (`201`, 17 views); the exchange export of the imported model imports again, and its export is the same text as the second |
| CSV export | `GET /api/models/demo-archisurance/export?format=csv&prefix=demo-`: a zip with Archi's three files under the prefix |
| exchange refusal | Archi's `Sample1.xml` with an unknown type is refused with `400` `InvalidFile` and a `SchemaViolation` |
| refusal | the Archi 5.5 edge cases are refused with `400` `ModelCheckFailed` and the checker report |
| unknown model | an export of an unknown ID answers `404` `ModelNotFound` |
| the ways to sign in | `GET /api/session/methods` without a session answers the password and the code on, the provider `Mock provider`, and no break-glass; the admin links an identity of the provider to the reader (`201`), which the editor cannot take (`409 IdentityTaken`), lists it, unlinks it (`204`, then `404 IdentityNotFound`), and is refused another issuer than the provider's (`400 UnknownIssuer`) |
| single sign-on | **through the smoke stack's mock provider, as the browser does it** (`signInThroughProvider`: the start through the web with `redirect: 'manual'`, the mock's authorization endpoint at `127.0.0.1:3012` with the subject and claims, and the callback through the web with the state cookie): the reader, with a linked identity, lands on the route it asked for (`#/models`) with a session cookie that `GET /api/session` reads as the reader's; an identity no user holds lands on `#/?sso=unlinked` without a cookie and is listed under `GET /api/session/oidc/attempts` with its address, name, and verification, leaves the list when the admin links it to the editor, and then signs the editor in; a wrong state, a wrong nonce (`nonce_override`), and a callback without its cookie land on `#/?sso=failed`, after which the flow untouched still signs in; a user the admin disabled, with a linked identity, lands on `#/?sso=disabled`; every identity is unlinked and the disabled user deleted again |
| the roles | the five role users of the suite (`SMOKE_ROLE_USERS` in `scripts/lib/app-api-secrets.mjs`: a user without a grant, a reader, an editor, an owner, and a model admin, with the fixed password `SMOKE_ROLE_PASSWORD`) are created once with their addresses (`201`, or `409 EmailTaken` on a later run) and signed in with the bearer form, the first time with the code from Mailpit that verifies the address; the admin gives the reader `reader` on the demo model and the imported kitchen sink |
| read smoke | `tests/integration/read-smoke.mjs`, **as the reader**, on the demo model and on the imported kitchen sink, each against the in-memory model of its file (ADR-0011):<br>- the tree and every folder: its nodes, their order, labels, relationship texts, the texts of folders' label expressions, `usedInViews`, `hasChildren`, and specializations;<br>- every concept, with its relations, whether a view shows each relation, and the views that use it with their labels;<br>- the tree path of every folder, concept, and view;<br>- every view: its components, bounds, connections, and bendpoints, the concepts it shows with the images of their specializations, and the labels of its components with a label expression;<br>- every image, byte for byte as in the file, in at most one call, and `404` `ImageNotFound` for a missing one;<br>- every view as an SVG image (`GET /api/models/:modelId/views/:viewId/image`): a well-formed document from the XML declaration to `</svg>`, with every image it shows as a data URL, within the read budget;<br>- the specializations in the model's order, with their names, concept types, images, and usage as in the file, and their versions equal to those of the versions route;<br>- the keys of the user properties with their usage, as in the file (`propertyKeyUsage` of `core`);<br>- the validation: the issues of all eight checks, equal to those of `validateModel` of `core` on the file, in at most the model's own triples twice and one call per page of its subjects;<br>- a search on names, with the folder path of every match, and the matches and folders in the order of the model tree;<br>- a regular expression, with every folder;<br>- the find of Find/Replace: its matches and their count in the order of the tree, with and without folders and relations, the next match after an object, none before the first, and no more HealthyData calls than the search;<br>- the property keys, against every property in the file;<br>- the values of every property key, against the file;<br>- the versions of every folder, concept, and view, in reads of 100, equal to those of their read models;<br>- the model's event stream (ADR-0019): its `hello` carries the model's last change, as the model's read answers it.<br>The HealthyData calls in `Server-Timing` stay within the bounds of ADR-0011, and every read within 10 seconds. |
| reading writes nothing | a dataset fingerprint before and after the read smoke: the number of triples, the highest triple ID, and a SHA-256 of all triple IDs, paged through `GET /triples` |
| operations smoke | `tests/integration/operations-smoke.mjs`, **as the editor**, whom the admin makes an editor of the imported Archisurance first, never on the demo model, after the read smoke (ADR-0014):<br>- a rename answers the new version and the inverse, and the model its last change;<br>- an edit with an outdated version answers `409` `ConflictingChange` and writes nothing;<br>- a dry run writes nothing;<br>- the inverse undoes the rename and gives the earlier version back;<br>- a top-level folder keeps its name (`400` `FixedFolder`), and an unknown object answers `404` `ObjectNotFound`;<br>- the edited model exports with the edit;<br>- a dry run of a delete reports its impact and writes nothing; a delete and its restore give the earlier versions back;<br>- a created element is at the end of its folder, and its inverse deletes it;<br>- a property is added and removed through its inverse;<br>- a concept moves to a new folder and back through its inverse;<br>- the relationship rules installed in OneDB refuse a composition from an actor to a role; an association between them is created, made directed, and undone;<br>- a specialization is given and taken away, and an element of it is created, named after it, on Archisurance imported with one profile; a profile of another class answers `400` `NotApplicable`;<br>- the viewpoint of a view is set to an installed one and back, and one that is not installed answers `400` `UnknownViewpoint`;<br>- the versions of a selection equal those of the read models, with a missing ID as missing; the values of a key are each value once, sorted ignoring case;<br>- a view is duplicated with its contents, and its inverse deletes the copy;<br>- the components of a view are copied (the snapshot read, in no more HealthyData calls than the view's read and one) and pasted into a new view of the model as references, undone, and into another imported model as copies with new IDs;<br>- a view is generated for an element with every connection, laid out without two objects overlapping, and its inverse deletes it;<br>- property keys: properties added to two actors and a role, their keys renamed and deleted across the model as one edit, set back by the inverse, and the properties taken away again;<br>- specializations: one is created, renamed, and given to a concept; a name taken without case (`400` `InvalidName`) and a new concept type while it is in use (`400` `ProfileInUse`) are refused; its delete takes it from the concept, and the inverse gives it back at the concept's version; everything is undone;<br>- images: a PNG is added and the same bytes under another name keep its path; an SVG image is added and shown on a group in one compound, served as SVG, refused to `deleteImage` while in use (`400` `ImageInUse`), and exported in an archive that Archi's checker accepts; the inverses take both images away again, and the undo of a delete puts the image back under its path, which the image route serves with an ETag (`304` when asked again with it);<br>- a compound of three renames is one edit, with the compound as the last change, and its inverse gives every version back;<br>- two renames of the same version at the same moment answer `200` and `409` `ConflictingChange`; two renames of different concepts at the same moment both answer `200`;<br>- a CSV import into the model: Archi's three `test1` files with the operation `importCsv`, its status log, and its inverse;<br>- an import into the model: Archi's importer test model, a dry run with its status log of seven lines, the import, an export that Archi's checker accepts, and its inverse `replaceModel`, after which the model exports as before;<br>- the other types: a view and a sketch, an influence with a strength, a junction of type or, an access type, and changed, moved, and sorted properties; the model with all of them exports, and their inverses undo them.<br>The dataset audit after it covers the edits. `apps/app-api/test/round-trip.test.ts` applies one operation of every type of the contract in memory and compares the export with the stored model. |
| models | a new model has the nine top-level folders and "Default View", exports as a file that Archi's checker accepts, and is deleted (`204`, then `404`) |
| session | `POST /api/session` as the smoke stack's first admin by its address `admin@webarchi-smoke.test` with `bearer: true` (retried while the start's bootstrap still answers `503 NoUsers`): `200` with a `v1.` token and no cookie, the user with that address, verified, of level `admin` without a forced change, and `GET /api/session` with the token names the same user |
| actor | a model created with the token has the user's IRI as `lastChange.by`, and HealthyData's audit line of that write names it as `onBehalfOf`; a create without a session answers `401 Unauthenticated`; the model is deleted again |
| session refusals | a forged token answers `401 Unauthenticated` with `WWW-Authenticate: Bearer`, on the session route and on a model route; without a session the session route, the models, and the metamodel answer `401` with the same header, while `GET /api/health` and the OpenAPI document answer `200`; a wrong password `401 InvalidCredentials`; a cookie login through the web, whose `DELETE /api/session` with the cookie and a foreign `Origin` answers `403 CrossOrigin`, and with the web's own origin `204` |
| sign out everywhere | `POST /api/session/end-all` with the token answers `204`, after which the token answers `401`; the suite signs in again |
| users | the admin creates a user with an address and a given password and no forced change (`201`, no password in the answer); the user's first password sign-in answers `403 EmailNotVerified` and mails a code, with which the user signs in (ADR-0017); the user sees the directory with names and addresses but without levels or states, is refused `POST /api/users` (`403 Forbidden`), and creates and deletes a model of their own, last changed by them (decision 5.3) |
| one-time code | `POST /api/session/code` for an unknown address and for the user's address in capitals answers `202` alike; one mail reaches the user's address in Mailpit and none the unknown one; a wrong code answers `401 InvalidCode`, the code (with spaces around it) signs in with `200` and a token that `GET /api/session` accepts, and its second use answers `401 InvalidCode` (ADR-0017) |
| the code limit | four `POST /api/session/code` for one throw-away address, in changing case, answer `202` three times and then `429 TooManyAttempts` with `Retry-After`; no mail goes to the address, which no user has |
| model access | a user creates a model and holds its owner grant, given by and to themselves; the admin lists the model with `role: null` and `manage`, is refused its content (`403 Forbidden` with `required.role`), cannot lower the last owner (`400 LastOwner`), gives themselves `reader` visibly and reads the model, and is refused to delete it (`403`, `required.role: owner`); the owner deletes it and its grants go with it; `POST /api/access/cleanup` answers its count |
| the matrix model | the owner creates the matrix model, gives the reader and the editor their roles, and saves a template of it (`access.owner`) |
| the 401/403 matrix | `tests/integration/access-matrix.mjs`: every operation of the OpenAPI document (`GET /api/docs/openapi.json`), with its `x-access`, called as anonymous, the user without a grant, the reader, the editor, the owner, the model admin, and the admin; the answer must be what the declaration and the role say (`scripts/lib/access-expectations.mjs`, unit-tested against the plan's matrix): `401` without a session, `403` for an insufficient role, anything else for a sufficient one; a mutation is called only as the roles that must be refused, without a body, as the app-api authorizes before it validates; of a model's event stream (`text/event-stream`), which does not end by itself, the status is the answer |
| the list per role | `GET /api/models` hides the matrix model from the user without a grant, shows the reader, the editor, and the owner their role, and the model admin and the admin `role: null` with `manage`; `GET /api/templates` shows a user the owner's template without `owner` or `manage` |
| the editor's provenance | after the editor's rename, the model's `lastChange.by` and HealthyData's audit line (`onBehalfOf`) name the editor's IRI |
| event streams | `tests/integration/model-events-smoke.mjs`, **through the web's address**, so that nginx is part of it (ADR-0019): the owner creates a model and gives the reader and the editor their roles; its stream answers `401` without a session and `403` without a grant; the reader's stream (`text/event-stream; charset=utf-8`) hears the editor's rename within 2 s, while the editor's own stream, named on the write with `x-webarchi-stream`, first hears the owner's rename after it; the reader's grant changed tells `access`, the editor's stream nothing; the grant taken away tells `access` and ends the stream, which then answers `403`; the model's deletion tells the editor's stream `deleted` and ends it |
| the owner's import | a model the owner imports has one grant, the owner's, given by and to the importer; the owner deletes it |
| a concurrent create | two `POST /api/users` with one address at once answer `201` and `409 EmailTaken`, one each; the user is deleted |
| the login limit | five wrong passwords for a throw-away address answer `401 InvalidCredentials`, the sixth `429 TooManyAttempts` with `Retry-After` (the seconds left of the minute), also behind a forged `X-Forwarded-For` (the app-api trusts the web's address only) |
| the takeover | a throw-away user creates a model, which `GET /api/users/:userId` lists under `ownedModels`; the admin deletes the user and holds the only grant on the model, `owner`, given by themselves; the admin deletes the model |
| the matrix model's end | the owner deletes the template and the matrix model; `GET …/access` answers no grants; the cleanup answers its count |
| user management | the admin disables the user (its login `401 InvalidCredentials`), enables it again, sets a generated password (the login then answers `mustChangePassword`, and a read `403 PasswordChangeRequired`), deletes the user (`204`: its login `401`; the tombstone with `deletedAt` for admins, hidden from the directory unless `includeDeleted`), and is refused to delete their own account (`400 OwnAccount`) |
| web | the application shell is served |
| web workbench | the main script names the chunk of the workbench, and it is served |
| web icons | Archi's icons of the model tree are served as PNG, with their @2x images |
| proxy | `GET /api/health` through the web container reaches the app-api |
| trusted proxy | with a forged `X-Forwarded-For` from the host, whose connections come from `net-web`'s gateway, the app-api's log shows another address than the forged one; from inside the web container, the smoke stack's trusted proxy (`WEBARCHI_WEB_TRUSTED_PROXY=127.0.0.1`), with `198.51.100.7, 203.0.113.10` it shows `203.0.113.10`, the rightmost untrusted (nginx's `real_ip`; the preview trusts its gateway, behind Caddy; `infra/docker/README.md`, "The web") |
| proxy image | an image of the kitchen sink through the web container: its bytes, its media type, and its sandbox |
| proxy body limit | an import body of 2 MiB through the web container reaches the app-api, which refuses it with `400` `InvalidFile` (nginx allows up to 32 MiB and 180 s for `/api/`, above the app-api's import limit and write timeout) |
| templates | `POST /api/templates` saves the demo model as a template with one thumbnail; `GET /api/templates` lists it and `GET /api/models` does not; its thumbnail is served; its `.architemplate` download has its manifest and a model that Archi's checker accepts; the file is added again (`POST /api/templates/import`) and renamed (`PATCH`); `POST /api/models` with `templateId` and `POST /api/models/import` with the file each create "(new) Archisurance", which exports through Archi's checker; both templates are deleted and no longer listed |
| cleanup | `DELETE /api/models/:id` of every model that the suite stored; for a model the editor imported during the operations smoke the admin first gives themselves `owner`, visibly, as a grant administrator does; the list no longer has them and still has the demo model, and the dataset audit is valid after the deletes |
| audit log | with the same: HealthyData's `Audit` lines (`docker logs` of its container) show every request of `webarchi-app-api` and `webarchi-smoke` since the suite started (`docker logs --timestamps`) and every one of `webarchi-installer` with `credential: certificate`, at least one of the app-api and of the scripts; no `certificate-ignored` warning names one of the three, and no refusal names one of their certificates (`certificate-not-verified`, `certificate-expired`) but the suite's own certificate of another CA, recognised by its fingerprint. The installer writes only when an installation changes something, as on a new stack; without a line of it, the step says so (W5c, W5d) |

The smoke stack installs the profile `demo` (`WEBARCHI_INSTALL_PROFILE` in `infra/docker/docker-compose.test.yml`); the preview installs the variant chosen for it (see "Install variants"). The model steps write, and the last steps delete every model that the suite stored, so a run leaves the stack with the demo model only. A run that stops halfway leaves its models; the suite also passes on a stack that has them (`AGENTS.md`). A run before a merge starts from a clean stack (`pnpm stack:test:down` and `pnpm stack:test:up`). An import has 30 seconds, including HealthyData's validation of the dataset; every read request has a hard limit of 10 seconds. The result is written to `test-results/smoke/stack-smoke.json`. Set other base URLs with `WEBARCHI_SMOKE_WEB_URL` (`https://localhost:5274` by default, verified against the stack's root), `WEBARCHI_SMOKE_APP_API_URL`, and `WEBARCHI_SMOKE_HEALTHYDATA_URL`.

The suite reaches HealthyData as the test scripts' client `webarchi-smoke` (`scripts/lib/healthydata-access.mjs`): every direct call and the installer's client it reads with present its client certificate, except `/health` and `/docs/openapi.json`, which are public, and the checks that need a call without it. It trusts the stack's root, `.cache/pki/smoke/root_ca.crt` as `pnpm stack:test:up` exports it, for every `fetch` (`tls.setDefaultCACertificates`, as `NODE_EXTRA_CA_CERTS` would at start), and requires it over `https`, the default since W4 (`https://localhost:3011`). The certificate is `.cache/pki/smoke/webarchi-smoke.crt` and `.key`, the copy of `smoke-cert`'s, which the suite takes again from the sidecar before it starts and while it runs once it is due (W5d); other files with `WEBARCHI_SMOKE_CLIENT_CERT_FILE` and `WEBARCHI_SMOKE_CLIENT_KEY_FILE` (both or neither, kept current by whoever gives them), another root with `WEBARCHI_SMOKE_CA_FILE`. The steps of the client certificates require `tls.clientCertificates = required` (`CLIENT_CERTIFICATES_EXPECTED = true` since W5d). The checks of the app-api's limits run as the app-api, from inside its container: the scripts have only their own certificate, and the app-api's key does not leave its host group. A skipped step prints `SKIP` with its reason and counts as passed, with `skipped: true` in `stack-smoke.json`. Since W4 the steps of what HealthyData enforces no longer skip: the snapshot has the bearer scheme and the URL is `https`, so a HealthyData that does not report what it enforces fails them. `read-smoke.mjs` (the dataset fingerprint) and `measure-storage.mjs` use the same access, and `pnpm healthydata:contract` trusts the root as well (another stack's with `--url <url> --ca <root>`). WebArchi requires Node 24.15 or later (`engines` in `package.json`, `.nvmrc`). The scripts trust a root at run time with `tls.setDefaultCACertificates`, which Node 24.5 introduced, and over `https`, the default since W4, they stop on a Node without it.

## Storage measurements

`tests/integration/measure-storage.mjs` (`pnpm measure:storage fill` or `large`) measures the storage of models on the smoke stack. It is not part of the smoke suite or CI: the scenario `fill` fills the dataset up to HealthyData's triple limit. Each scenario requires a clean smoke stack (the profile `demo` and no other model) and leaves it full, so rebuild the stack before and after:

```bash
pnpm stack:session bash -c 'trap "pnpm stack:test:down" EXIT; pnpm stack:test:down && pnpm stack:test:up && pnpm measure:storage fill'
```

- `fill`: at the installed profile and at about 50,000, 150,000, and 250,000 triples, the import of Archisurance, a rename of that model through `POST /triples/transaction` (a dry run and a commit, authorised by the scripts' client certificate, `webarchi-smoke` with `triples:transaction`), its export, the list of models, and the dataset audit. Generated models of about 20,000 triples (`buildLargeModel` of `packages/core/testing`) fill the dataset between the levels, and every import is measured. At the limit it records how the next import is refused.
- `large`: one large generated model, tried from about 197,000 triples (the most that fits next to the profile) down to about 69,000 until one imports; that model is exported, renamed, listed, and audited. Then the large model of iteration 3 (about 593,000 triples) is refused. A refused import writes nothing, so each attempt starts from the same dataset.

The results are written to `test-results/measurements/storage-<scenario>.json`. The report of iteration 4 is [measurements/iteration04-storage.md](measurements/iteration04-storage.md).

## Read measurements

`tests/integration/measure-reads.mjs` (`pnpm measure:reads`) measures the read routes of ADR-0011 on the smoke stack. It covers the demo model (Archisurance) and the largest generated model within the capacity budget (about 197,000 triples), which it imports first. Like the storage measurements, it is not part of the smoke suite or CI, and needs a clean smoke stack before and after:

```bash
pnpm stack:session bash -c 'trap "pnpm stack:test:down" EXIT; pnpm stack:test:down && pnpm stack:test:up && pnpm measure:reads'
```

Per model, it reads, one route at a time, with the duration and the HealthyData calls of `Server-Timing`:

- the model, the tree, and every folder;
- a sample of 60 concepts with their relations and views (the ones with the most relations first);
- every view;
- three searches: names, documentation and properties, and one concept type.

The results are written to `test-results/measurements/reads.json`. The report of iteration 5 is [measurements/iteration05-reads.md](measurements/iteration05-reads.md).

## Mutation measurements

`tests/integration/measure-mutations.mjs` (`pnpm measure:mutations`) measures the operations of ADR-0014 on the smoke stack, against the editor's mutation budget (below 1 s). It imports a copy of Archisurance, never editing the demo model, and then the largest generated model within the capacity budget, one after the other, and deletes each when it is done. Like the other measurements, it is not part of the smoke suite or CI, and needs a clean smoke stack before and after:

```bash
pnpm stack:session bash -c 'trap "pnpm stack:test:down" EXIT; pnpm stack:test:down && pnpm stack:test:up && pnpm measure:mutations'
```

Per model, one operation at a time, each followed by its inverse (ten times on Archisurance, five on the large model):

- a rename, documentation, and a new property of one element;
- a new element, a new relationship, and a move to another folder;
- a duplicate of an element, and of the largest view;
- the snapshot read of the largest view, and a paste of one object, of the view into itself (copies), and of the view into an empty view (references), since iteration 14;
- a generated view for the element with the most relationships, with every connection, since iteration 14; each one is read before its inverse, and the measurement stops when two of its objects overlap;
- `createProfile`, `setProfile` (a rename), and `deleteProfile` of a specialization of twenty elements, each with its inverse, since iteration 15;
- `changePropertyKeys` of a key of forty properties, and of the key with the most properties when it has more (in the large model, `Key 0` of about half its elements), each with its inverse, since iteration 15;
- `addImage` of a PNG of 26 KB, of an SVG, and of an image of 2 MiB, the largest that a model stores, each with its inverse `deleteImage`, since iteration 15;
- a compound of ten renames;
- a delete of the element with the most relationships, and its restore;
- the delete of the model.

The results are written to `test-results/measurements/mutations.json`. The report of iteration 9 is [measurements/iteration09-mutations.md](measurements/iteration09-mutations.md); the latest is [measurements/iteration15-mutations.md](measurements/iteration15-mutations.md).

`tests/integration/measure-key-rename.mjs` (`node tests/integration/measure-key-rename.mjs`) measures one operation alone, for a change of it: `changePropertyKeys` of the busiest key of the same large model (`Key 0`, about 1,700 properties), with its inverse, three times (`WEBARCHI_KEY_RENAME_TIMES`). It needs a clean smoke stack, as the other measurements do.

`tests/integration/measure-validation.mjs` (`pnpm measure:validation`) measures the validation read of iteration 16 (`GET /api/models/:modelId/validation`) next to the export, which reads the model the same way: five times each (`WEBARCHI_VALIDATION_TIMES`), alone, for the demo model and for the same large model, which it imports first and deletes afterwards. The budget is the export's: within 1 s for Archisurance and the hard limit of 10 s at the capacity budget. The results are written to `test-results/measurements/validation.json`; the report is [measurements/iteration16-validation.md](measurements/iteration16-validation.md). It needs a clean smoke stack, as the other measurements do.

`tests/integration/measure-exchange.mjs` (`pnpm measure:exchange`) measures the Open Group Exchange Format of iteration 17: the exchange export (`format=exchange`, validated against the XSDs, and with `validate=false`) next to the `.archimate` export, five times each (`WEBARCHI_EXCHANGE_TIMES`), alone, for the demo model and for the same large model; and the import of Archisurance's exchange file, five times, each into a new model that it deletes; and the import of Archisurance into an empty model and then into the model it gave with update (`POST /api/models/:modelId/import`), five times, each into a new empty model that it deletes. The budgets are the export's for the exports and the import's for the import (within 5 s for a model of Archisurance size). The results are written to `test-results/measurements/exchange.json`; the report is [measurements/iteration17-exchange.md](measurements/iteration17-exchange.md). It needs a clean smoke stack, as the other measurements do.

`tests/integration/measure-restore.mjs` (`pnpm measure:restore`) measures the restore of a large delete on its own: the delete of Archisurance's element with the most relationships and its restore, thirty times one after the other (`WEBARCHI_RESTORE_TIMES`).
- It gives the duration, the HealthyData time, and the calls of each, and keeps every single duration in `test-results/measurements/restore.json` (`restore-<label>.json` with `WEBARCHI_RESTORE_LABEL`).
- With `WEBARCHI_RESTORE_LARGE=1` it also takes the large model.
- Durations drift with the state of the machine, so a comparison between two builds alternates them on clean smoke stacks, as [measurements/iteration12-restore.md](measurements/iteration12-restore.md) does:

```bash
pnpm stack:session bash -c 'trap "pnpm stack:test:down" EXIT; pnpm stack:test:down && pnpm stack:test:up && pnpm measure:restore'
```

## Diagram engine measurements

The diagram engines of iteration 6 (ADR-0012) were measured on the spike page of the web app, with `pnpm measure:engines`. The page and the script left in iteration 7, when the workbench began to show views; their report stays in [measurements/iteration06-engines.md](measurements/iteration06-engines.md). Iteration 8 measures opening views in the workbench, for its budget of a view with 500 objects.

## Component tests of the web app

The component tests of the web app (`apps/web/test/*.test.tsx`) render screens with React Testing Library in happy-dom (`// @vitest-environment happy-dom`). The session, the sign-in methods, the identities, and the sign-in attempts answer from hand-written fixtures (`test/fixtures/session.ts`, `sso.ts`, `users.ts`), typed by the client; a test with a provider overrides the methods handler. `test/render.tsx` gives each screen i18n and a fresh TanStack Query client. MSW (`msw/node`) answers the app-api with the handlers of `test/mocks/handlers.ts`, and any request without a handler fails the test (`onUnhandledFrame: 'error'`). The handlers answer from `test/fixtures/archisurance.ts`: real answers of the app-api for the demo model, recorded by `node scripts/record-web-fixtures.mjs` from the smoke stack (3201) and typed by `@webarchi/app-api-client`, so that a contract change the fixtures no longer fit fails the typecheck. The fixtures are frozen: record them again only deliberately, after a contract change, and review the diff. The same script records the answers of operations (`test/fixtures/operations.ts`: a rename and its undo, a conflict, a refusal, the dry run of a delete, and the versions of a selection) on a copy of Archisurance that it imports for them and deletes afterwards, never on the demo model; the copy has the demo model's Archi IDs and versions of its own. The edits of a test answer from them through `server.use`. It also records the installed metamodel (`test/fixtures/metamodel.ts`), whose relationship rules a view applies while a connection is drawn. `packages/editing/test/command-stack.test.ts` runs random sequences of edits, undos, redos, and changes by someone else against a store with a version per key (fast-check). A test that needs another answer (an empty list, an error, an import) overrides one handler with `server.use`. After each test, the reads still under way are cancelled, so that none reaches the network once the server has closed. A test that renders the model tree calls `useLayoutHeight` (`apps/web/test/layoutHeight.ts`), because happy-dom lays nothing out and the tree is virtualised: it fakes every element's `offsetHeight` and the `clientHeight` of the tree's scroll element, from which `@tanstack/virtual-core` 3.19 reads it. The sanitising of Markdown is tested in jsdom (`// @vitest-environment jsdom`), because DOMPurify sanitises wrongly in happy-dom.

The client side of editing is tested in `packages/editing/test` without a DOM: the command stack, the own versions, the plan of ARM and its operations, drawing connections under the rules, copy and paste, the property rows, the operation of the Magic Connector's new element, and the wording of the Validator's issues and categories with Archi's texts of `@webarchi/texts` (whose plain translator and catalogue `packages/texts/test` covers). The plans on a stored view (a drop from the model tree, direct editing, and order and position) run on the package's own recording of the Layered View of the demo model, `packages/editing/test/fixtures/archisurance-views.ts`, which `scripts/record-web-fixtures.mjs` writes from the same answers as the web app's fixtures.

## Local development

`pnpm dev` starts:

- the app-api through `node --watch` (Node's built-in TypeScript support) on port 3202;
- the Vite dev server on port 5272.

By default the app-api uses the HealthyData of the smoke stack (`https://localhost:3011`), never the one of the preview: local development may write test data. Set a different source with `HEALTHYDATA_API_BASE_URL`. The app-api then needs the smoke stack's root and a client certificate, which `pnpm dev` does not set by itself (the paths must be absolute, as each app runs in its own directory). The app-api's own certificate does not leave its container, so a development app-api presents the test scripts' copy (`webarchi-smoke`, which has every scope, more than the app-api's client; W5d):

```bash
pnpm stack:test:certificate
NODE_EXTRA_CA_CERTS="$PWD/.cache/pki/smoke/root_ca.crt" \
HEALTHYDATA_CLIENT_CERT_FILE="$PWD/.cache/pki/smoke/webarchi-smoke.crt" \
HEALTHYDATA_CLIENT_KEY_FILE="$PWD/.cache/pki/smoke/webarchi-smoke.key" \
pnpm dev
```

For the sign-in by code (iteration 20c), the development app-api sends its mail to the smoke stack's Mailpit, whose web interface at `http://127.0.0.1:8026` shows it; add to the command above:

```bash
WEBARCHI_SMTP_URL=smtp://127.0.0.1:1026 \
WEBARCHI_SMTP_ALLOW_PLAINTEXT=true \
WEBARCHI_MAIL_FROM='WebArchi dev <webarchi@webarchi-smoke.test>' \
WEBARCHI_PUBLIC_WEB_URL=http://localhost:5272 \
```

The app-api reads the files again when they change; a development session longer than the copy lives (at least 8 hours) takes it again with `pnpm stack:test:certificate`, which any smoke or measurement script also does once it is due.

The app-api only reads variables with their own names:

- `WEBARCHI_APP_API_HOST`, `WEBARCHI_APP_API_PORT`, and `WEBARCHI_APP_API_LOG_LEVEL`;
- `HEALTHYDATA_API_BASE_URL` and `HEALTHYDATA_TIMEOUT_MS` (a read, 5 s by default);
- `HEALTHYDATA_WRITE_TIMEOUT_MS` (an import or a change, with its validation; 120 s by default) and `HEALTHYDATA_BODY_LIMIT_BYTES`;
- `HEALTHYDATA_CLIENT_CERT_FILE` and `HEALTHYDATA_CLIENT_KEY_FILE`, the app-api's client certificate for HealthyData (W5c; its only credential since W5d, ADR-0015), both or neither, without a default; presented on every connection and read again when the files change. The app-api sends the signed-in user's IRI (`<WEBARCHI_SEMANTIC_BASE_IRI>user/<id>`) as `x-on-behalf-of`, and `<WEBARCHI_SEMANTIC_BASE_IRI>actor/system` for its own calls outside a request (ADR-0016). HealthyData answers `401` without a certificate, which `GET /api/health` reports as HealthyData `down` with the reason, and edits as `WritesDisabled`. For `pnpm dev`, give the scripts' copy (above). `HEALTHYDATA_CLIENT_ID` and `HEALTHYDATA_CLIENT_SECRET` were removed with W5d; the app-api refuses to start while one is set;
- `WEBARCHI_SEMANTIC_BASE_IRI`, `WEBARCHI_IMPORT_MAX_BYTES`, and `WEBARCHI_DATASET_TRIPLE_BUDGET`;
- `WEBARCHI_REVISION`;
- `WEBARCHI_APP_API_TRUST_PROXY`, the proxies whose `X-Forwarded-For` and `X-Forwarded-Proto` the app-api trusts, as addresses or CIDR ranges (`10.231.17.0/24`, the web's network in the smoke stack); empty by default, so a request's address is its socket's. The web's nginx overwrites `X-Forwarded-For` with the client's address (ADR-0016);
- `WEBARCHI_SESSION_KEY_FILE`, the file with the key that signs the session tokens ([ADR-0016](adr/0016-end-user-authentication-and-https.md)): 32 random bytes or more, base64url, one per line (two during a rotation, both accepted); a Docker secret in both stacks. Without it the app-api makes a random key at start, so every restart signs everyone out: for a development server only. A key with the marker `not-secret:` (the smoke stack's) is refused unless `WEBARCHI_ALLOW_NOT_SECRET_KEYS=true`, which only the smoke stack sets;
- `WEBARCHI_SESSION_COOKIE_NAME` (`webarchi_session_dev` by default; `webarchi_session_smoke` and `webarchi_session_preview` in the stacks, so that the two webs on `localhost` keep their own cookie) and `WEBARCHI_SESSION_COOKIE_SECURE` (`true` by default; `false` only for a development server reached over plain HTTP, and only while the app-api listens on a loopback address);
- `WEBARCHI_BOOTSTRAP_ADMIN_PASSWORD_FILE`, the file with the first admin's password, read at start while no user exists (a Docker secret in both stacks); `WEBARCHI_BOOTSTRAP_ADMIN_MUST_CHANGE` (`true` by default; the smoke stack sets `false`, so that its suites sign in without a forced change); and `WEBARCHI_BOOTSTRAP_ADMIN_RESET=true` for one start, the break-glass of "The app-api's end users";
- `WEBARCHI_BOOTSTRAP_ADMIN_EMAIL` (iteration 20c, ADR-0017), the first admin's address, verified by configuration and given at start to an existing `admin` without one; and the mail: `WEBARCHI_SMTP_URL` (`smtp://host:port`, with STARTTLS required, or `smtps://host:port`; never with credentials in it), `WEBARCHI_SMTP_ALLOW_PLAINTEXT=true` for a server without STARTTLS and without credentials (the smoke stack's Mailpit and a development server only: the codes are sign-in secrets), `WEBARCHI_SMTP_USER` with `WEBARCHI_SMTP_PASSWORD_FILE` (the file alone means no authentication, so a stack may mount its secret always), `WEBARCHI_MAIL_FROM` (an address or `Name <address>`), and `WEBARCHI_PUBLIC_WEB_URL` (the web's address that the mail names), the last two required with the first; or, for a Microsoft 365 tenant instead of SMTP, `WEBARCHI_MAIL_GRAPH_TENANT_ID`, `WEBARCHI_MAIL_GRAPH_CLIENT_ID`, and `WEBARCHI_MAIL_GRAPH_CLIENT_SECRET_FILE` with `WEBARCHI_MAIL_FROM` (the mailbox that sends) and `WEBARCHI_PUBLIC_WEB_URL` (decision 9.8; the two transports exclude each other); without either the app-api sends no mail. SMTP serves any provider with a relay (a transactional mail service, Google Workspace's SMTP relay, an own mail server); Microsoft Graph serves Microsoft 365, whose Exchange Online takes no SMTP with a password; a provider with only an API of its own would be one more transport behind the `Mailer` interface of `apps/app-api/src/mail/`;
- `WEBARCHI_OIDC_ISSUER` (iteration 20b, single sign-on), the OpenID Connect issuer as its ID tokens name it, with `WEBARCHI_OIDC_CLIENT_ID` and `WEBARCHI_OIDC_CLIENT_SECRET_FILE` (the registration's client secret, a Docker secret); `WEBARCHI_OIDC_DISCOVERY_URL`, where the discovery document is fetched when that differs from the issuer's well-known document (the smoke stack's mock provider); `WEBARCHI_OIDC_NAME`, the provider's name on the sign-in screen ("Single sign-on" by default); `WEBARCHI_OIDC_PROVISION` (`none` by default: an unknown identity is refused until an admin links it; `user`; `disabled`); `WEBARCHI_OIDC_ALLOW_HTTP=true` for a provider over plain HTTP, the smoke stack's mock only; and `WEBARCHI_LOCAL_LOGIN` (`true` by default), whether the password and the code are offered to every user; `false` only with a provider and the first admin's address, and the sign-in routes then refuse every other address with `403 LocalLoginOff` before any lookup, the first admin signing in locally either way, the break-glass. `GET /api/session/methods` tells the web what is offered (`password`, `code`, `provider`, and `breakGlass`); an admin links identities to a user with `GET`, `POST /api/users/:userId/identities` (the issuer a URL without query or fragment, and the configured provider's when one is configured) and `DELETE /api/users/:userId/identities/:index`. The sign-in itself (workset O2): `GET /api/session/oidc/start?return=<hash route>` sends the browser to the provider with PKCE and keeps the state, the nonce, the verifier, and the route in a signed `SameSite=Lax` cookie (`<session cookie>_oidc`, under `/api/session/oidc`, ten minutes; a hundred starts per client address in fifteen minutes); `GET /api/session/oidc/callback` exchanges the code, verifies the ID token, and issues the session cookie with a redirect to the route, or returns to `#/?sso=unlinked|disabled|failed` (the query's state is checked against the signed cookie's first, with the cookie kept on a mismatch; only then does a callback count against the limit of a hundred per client address in fifteen minutes and spend its state, so a forged request charges nobody and ends no sign-in; a failed exchange refetches the discovery document only when the failure implicates the provider, and keeps the document in hand meanwhile); an identity no user holds is kept an hour for `GET /api/session/oidc/attempts` (admins) under `WEBARCHI_OIDC_PROVISION=none`, or made a user under `user` (the address from `email` or `preferred_username`, verified only with `email_verified`; an address in use is kept instead) or a disabled one under `disabled`. `WEBARCHI_PUBLIC_WEB_URL` is required with a provider: the callback is `/api/session/oidc/callback` under it. The tests run the flow against `@webarchi/oidc-mock` in process (`packages/oidc-mock`), and the smoke stack runs it as the service `oidc-mock` (see "Docker stacks"), through which the smoke suite signs in. The session says how it began (`signedInWith`: `password`, `code`, or `provider`, kept through every reissue) and whether the password and the code take this user here (`localLogin`: the local login on, or the first admin's break-glass; the password change refuses otherwise with `403 LocalLoginOff`), and `POST /api/users` takes an `identity` to link in the same change for a user made from a sign-in attempt, who needs no mail; that user's address is verified only when the attempt's ID token said `email_verified` for the very address (workset O4). The web (workset O4) shows what `GET /api/session/methods` offers: the provider's button, a plain navigation to the start route with the hash route to return to, beside the password and the code, or alone where the local login is off (then "Sign in with a password instead" shows the form for the first admin); the code only where mail is sent; the reason of a sign-in through the provider that returned (`#/?sso=unlinked|disabled|failed`), shown once and taken off the route; in the user menu "Signed in through <provider>", the password entries only where the session says the local login takes the user, and none to set for a user who signed in through the provider without one; and in the administration "Identities..." per user with "Unlink", and "Sign-in attempts" with "Link to User..." and "New User from Attempt..." (the address and the name prefilled, the address verified as the claim gave it);
- `WEBARCHI_APP_API_CORS_ORIGINS`, the origins of other shells that call the app-api from a browser, comma-separated (`https://shell.example,http://localhost:5173`; each taken as a browser sends it, with a lower-case host and without the default port); empty by default, as the web app reaches the app-api through its own origin's `/api` proxy. With origins, the app-api answers their cross-origin requests and preflights with the CORS headers (`GET`, `POST`, `PUT`, `PATCH`, `DELETE`; the headers `content-type` and `if-none-match`; `content-disposition`, `etag`, `location`, and `server-timing` exposed), without credentials.

It deliberately ignores generic names such as `PORT` or `LOG_LEVEL`. Dev runners set those for other processes, and `pnpm --parallel` passes them on to every app.

The development app-api shares the smoke stack's HealthyData, and so its users: a script signs in as `admin@webarchi-smoke.test` with the documented smoke password (`scripts/lib/app-api-session.mjs`), and the development app-api signs its tokens with a random key per start, as it has no `WEBARCHI_SESSION_KEY_FILE`. The development web signs the developer in through its login (workset 7 of iteration 20); its proxy to the app-api keeps the browser's Host header (`changeOrigin: false` in `apps/web/vite.config.ts`), because the app-api compares the Origin of a cookie mutation with its own host and would otherwise refuse every edit on `pnpm dev` with `403 CrossOrigin`.

In the Claude Code app, the preview starts through `.claude/launch.json`. It calls pnpm through `corepack`, so nothing is missing even without `corepack enable pnpm`.

## Visual check

Every change that affects visible UI is checked in the browser and recorded in the commit summary:

- desktop, light and dark theme;
- a mobile viewport without horizontal overflow;
- the loading, error, and degraded states that the change affects.

`tests/gui/specs/visual.spec.ts` takes the screenshots of the library and the workbench (with a view open and Client selected) in light and dark theme, and of the library on a phone (390 px), where it also checks that nothing scrolls sideways. In both themes it also takes the editing states, on a copy of Archisurance: the context menu with New ▸ open, the question of a delete with its impact, and the Properties tab with a property that holds a link. The screenshots are attached to the report as evidence to look at; they are no golden images, and nothing compares them with earlier ones.

## GUI tests

The GUI tests in `tests/gui` (the workspace package `@webarchi/gui-tests`) drive the web of the smoke stack (`https://localhost:5274`, or `WEBARCHI_SMOKE_WEB_URL`) with Playwright on Chromium, one test at a time. The classic shell's flows run in the project `desktop`; the touch shell's (`touch-shell*.spec.ts`, ADR-0020) in three projects of their own: `touch-phone` (Pixel 7), `touch-tablet` (Galaxy Tab S4), and `touch-pc` (a desktop of 1440 by 900 with touch). Touch input goes through Chromium's own (`Input.dispatchTouchEvent`), which the browser turns into the pointer events that the engine reads. The web's certificate comes from the stack's CA: the global setup trusts the exported root for its own fetch, and Chromium runs with `ignoreHTTPSErrors`, as it does not read Node's trust store; the smoke suite verifies the chain, the redirect of plain HTTP, and the absence of HSTS on `localhost` (ADR-0016, decision 5.13 of the plan). The flows:

- the library: open, export from its menu of formats (the download is an `.archimate` file), import of the kitchen sink, and a new empty model renamed in its workbench and deleted after the question;
- the tree: Archi's folders and order, the icons, the keyboard, its menu, which keeps the entries it opened with while the tree reads the model's folders, and the hints;
- the selection: several objects with Ctrl and Shift, the context menu, and "(Multiple Selection)";
- the search: text, a type filter, regular expressions and their refusal, and closing it;
- the properties: the model's purpose, the tab kept across selections, the analysis, and a relation shown in the tree;
- editing (`editing.spec.ts`): rename in the tree and the Main tab, create from New ▸, move by dragging and by Cut and Paste, delete with its impact and duplicate, the Main tab, and the Properties tab, each with its undo and redo;
- the acceptance (`acceptance.spec.ts`) of iteration 10: one flow that creates, renames, moves, undoes and redoes the move, deletes, and undoes the whole history; and two browser sessions on the same concept, where the later edit meets the conflict and reads again, and an undo that meets the other session's change leaves the undo history; of iteration 11, one flow that edits a view and two sessions that move the same object; and of iteration 12, one flow that draws a connection, bends it, reconnects it, turns it round, adds one with the Magic Connector, switches the router, and nests with ARM, each undone in turn with the export checked by Archi's checker, and two sessions that bend the same connection; and of iteration 14, two sessions on a Replace All in the model tree, where a rename by the other session after the read of the versions and names that the Replace All renames from makes the whole Replace All conflict as one edit that changes nothing, and the Replace All once more goes through; and of iteration 15, two sessions in the Specializations Manager on the same specialization, where the later "Change Specializations" meets the change of the other as a whole, a new specialization in it included, and goes through once the manager is opened again;
- views: opening, selecting, panning that keeps the selection and a click on the background, "Link to Editor", "Used in Views", the outline, the viewpoint grey in the tree, and the export as SVG and PNG;
- editing views (`diagram-editing.spec.ts`, iteration 11): moving, resizing, nesting, creating from the palette, and dropping from the tree;
- connections (`connections.spec.ts`, iteration 12): a relationship tool by click and click or a drag, the tool kept with Shift, a connection from an object to itself, Archi's question about an existing relationship of the type, the Connection tool from a group, the "not allowed" pointer where the rules refuse, the Magic Connector to a figure and to empty space, creating, moving, and deleting bendpoints, a reconnect with the warning for other views, Invert Connection Direction, and the router of a view in its menu and its properties with a fan of two connections;
- ARM (`arm.spec.ts`, iteration 12): the dialog after a move, a new element of the palette, and a drop of several elements from the tree into an element, the Ctrl copy of a choice, and the model's ARM settings that stop the offer;
- copy and paste (`clipboard.spec.ts`, iteration 14): Copy and Paste into the same view as a copy at the point pressed and its undo, and into another view as a reference; Cut and Paste as a move; Paste Special with its question and the answer kept; and a paste into another model in another tab of the browser, as copies; each with the export checked by Archi's checker;
- Generate View (`generate-view.spec.ts`, iteration 14): from the model tree with Ctrl+G, opened in its tab without overlapping figures and undone; and from a view's menu with a viewpoint and every connection, which the next dialog offers again; each with the export checked by Archi's checker;
- the select actions and Copy As Image (`select-actions.spec.ts`, iteration 14), on the demo model, which they only read: Select in Model Tree for two figures and for the view from its background, Select Objects of Same Type, Ctrl+A, and the whole view as a PNG on the clipboard from the menu and with Ctrl+Shift+C after a zoom, of the size of the export at 100%;
- Quick Add (`quick-add.spec.ts`, iteration 14): Shift+A over the view, the popup at the pointer, a camel case filter and Enter, the new element with its top left at the pointer and its name edited in place, and its undo; and an entry chosen in the list into Handle Claim, with the question of ARM; each with the export checked by Archi's checker;
- Find/Replace (`find-replace.spec.ts`, iteration 14): in the model tree with Ctrl+F, Find and Find All with Case Sensitive, and Replace All as one Rename that one Undo takes back; in a view from its menu, Find wrapping around, Replace of the selected match with Whole Word, and Replace All as one Replace Text with its undo; each with the export checked by Archi's checker;
- images (`images.spec.ts`, iteration 15): an image file from the gallery's "Open from File..." shown on a group as one edit, undone with the image and redone, the same file again keeping the image that the model holds, and the image removed and then deleted in the gallery; each with the export checked by Archi's checker;
- the Specializations Manager (`specializations.spec.ts`, iteration 15): opened from the model tree's menu, a new specialization named and given an image file as one "Change Specializations", its image as its icon in the palette, given to an actor on the Main tab, whose " ... " opens the manager with its usage, and undone with its image; with the export checked by Archi's checker;
- the Properties Manager (`properties-manager.spec.ts`, iteration 15): opened from the model tree's menu, a key renamed and another deleted across the model as one "Change Properties" and undone as one, and the Properties tab of a group, which edits its own properties and opens the manager with Manage...; with the export checked by Archi's checker;
- the Open Exchange format (`exchange.spec.ts`, iteration 17): Archi's export dialog from the library's Export menu with a title in the metadata and another file name, the downloaded file imported through the library's Import as a new model whose export passes Archi's checker; the dialog from the model tree's Export ▸ without the folders, which it offers again that way; and an exchange file that fails the XSDs, refused with its problems;
- CSV (`csv.spec.ts`, iteration 17): "Model To CSV..." from the library's Export menu with a prefix, the three files in one zip; and "Import ▸ CSV Data Into Selected Model..." on a copy of Archisurance with Archi's `test1` files, which rename the model, undone with Undo Import Model; each with the export checked by Archi's checker;
- the import into a model (`import-model.spec.ts`, iteration 17): Import ▸ Another Model Into Selected Model... in the model tree's menu on a copy of Archisurance, Archi's importer test model with Archi's options, the Status Log, the new folder in the tree, and one Undo Import Model that takes it all back; each with the export checked by Archi's checker;
- templates (`templates.spec.ts`, iteration 17): "Save As Template..." in the model tree's menu on a copy of Archisurance, with the model's name, "Provide a template name" for an empty one, the 17 views with the first chosen and its preview, another key view, and the save, after which the template has 17 thumbnails with the key view as 1; "New Model From Template..." in the library with the template's key thumbnail of at most 512 pixels, its bold name, the next thumbnail as the pointer moves right, a rename in Manage... applied on OK, and a double click that creates "(new) Archisurance" and opens it, whose export Archi's checker accepts; the test deletes the template and both models
- the access to models (`access.spec.ts`, iteration 20): as the admin, the "Access..." dialog of an imported model with a user made for the test, given `editor` from the directory, lowered to `reader`, and removed, while the last owner is kept; a model another user created, shown without a grant and without Open, made readable by "Give Myself Access" and shown in its dialog (ADR-0016);
- a reader's workbench (`read-only.spec.ts`, iteration 20): a user made for the test, given `reader` on an imported model, signs in, the first time with the mailed code, and opens a view: no palette, no edits in the tree's menu, the name field disabled, and Delete refused with a message; the admin takes the grant away, and the next read sends the reader back to the library with "You no longer have access to Archisurance." (ADR-0016);
- another user's changes (`live-updates.spec.ts`, issue #145): the admin and an editor made for the test, in a browser context of their own, have the same view of a copy of Archisurance open; the editor's rename in place, move of a figure, and a relationship created and deleted through the operations route each show in the admin's workbench within 2 s, without a reload or a return to the window, while the admin's zoom of 150%, the selected Client, and a name being typed in the Properties stay; a model deleted by another session sends the admin back to the library with "Archisurance was deleted." (ADR-0019);
- the session (`session.spec.ts`, iterations 20 and 20c): without the storage state of the other tests, the login by e-mail address in place of the screens with the link to a model kept, a wrong password told, the user's menu in the header with Sign Out (a reload stays at the login); a made user whose first password sign-in goes to the code step, where a wrong code is told and the mailed code signs in and verifies the address, and who must then change the given password before anything else, without the current one, as the session began with the code; and a user without a password who signs in by "E-mail Me a Code Instead", sets a first password without a current one, and signs in with it after (ADR-0016, ADR-0017);
- the administration of users (`admin-users.spec.ts`, iteration 20): as the admin, "Users..." from the menu to `#/admin/users`; a user made with an address, shown as not verified yet, and a typed password, its level raised in "Edit...", a generated password set and shown once, which the user then uses to sign in with the bearer form, verifying the address with the mailed code, and create a model; "End Sessions", after which the user's token is refused; Delete with the confirmation that names the model, which the admin then owns in the library; "Clean Up Grants" with its count; and a user who signs in for the first time with the code, sees no "Users...", and is refused on the route (ADR-0016);
- single sign-on (`sso.spec.ts`, iteration 20b): without the storage state of the other tests, the provider's button on the login screen, which sends the browser to the smoke stack's mock provider at `127.0.0.1:3012` (another host name than the web's `localhost`, so the callback is cross-site as in life), whose form takes the subject and the claims: a user with a linked identity, a reader of the demo model, lands on the route it asked for, its menu says "Signed in through Mock provider" and offers no password to set, and it signs out; an account that no user holds returns to the login with its reason, and the admin, in a second context, finds it under "Sign-in attempts" with its address and name, links it to a user with "Link to User...", sees it among the user's identities, after which the account signs the user in; and an attempt with a verified address made a user with "New User from Attempt...", prefilled, shown verified, after which the account signs in. The local login off is covered by the component tests, as the smoke stack keeps it on;
- a pinch of two fingers (`touch.spec.ts`, issue #169) on a view of the classic shell, which starts on a figure: the view twice the scale around the fingers' centre, the figure not moved, nothing saved;
- the touch shell (`touch-shell.spec.ts`, issue #170), in the three touch projects: a model opened at the view picker, a view chosen there, moved by a finger and pinched by two, fitted, and an element tapped and read in the details sheet; and on `touch-pc`, a move in the classic shell, the switch to the touch shell with the view and the moved, selected element, and the switch back with the same selection and the move's Undo;
- the touch shell's edits (`touch-shell-edits.spec.ts`, issue #171), in the three touch projects on a copy of Archisurance with a new, empty view: an element of the model and a new one added through the picker at a double tap, a rename in place by a double tap, a move of the selected element undone in the bar and redone (in `⋯` on the phone), a drag on an element that is not selected that moves the view and leaves the element, a resize by the handle undone by the message's Undo, Delete from View at a long press undone the same way, and Delete from Model in the action bar's `⋯` with its question; a new element put into another by `Add…` at a long press, with ARM's question and the relationship in the details sheet; `Select Several` with taps that add and take out and a marquee that adds; and on `touch-pc`, the mouse's double click for the picker, its right click for the menu, and Shift+A; the export passes Archi's checker after every flow;
- the touch shell's connections (`touch-shell-connect.spec.ts`, issue #172), in the three touch projects on a copy of Archisurance with a view of Client, Insurant, and Customer File: `⊕` dragged from Client onto Insurant, the relationship chosen, and the assignment that exists referenced at Archi's New Connection question; `⊕` tapped, a new role named in the picker of the targets, and its relationship chosen; a bendpoint of the assignment added and moved by its handles and deleted in its menu; `⊕` dragged from Customer File onto the assignment, with the association to it; and the picker's `Relations` adding Register's access to Customer File, which brings Register; the export passes Archi's checker after every flow;
- the touch shell's model without a view (`touch-shell-model.spec.ts`, issue #173), in the three touch projects on a copy of Archisurance with a new, empty view: the search over the model finding CIS by its documentation alone, a new property named and given a value in its sheet, and Generate View For… opening the new view of CIS; Browse creating a folder in the Application folder, renamed in its sheet, `New Element` creating a named application component without a view, Move To… putting it into the new folder, and Add to Current View showing it in the view; the export passes Archi's checker after every flow;
- quick edits in a row (`quick-edits.spec.ts`, performance plan A2 and B, issues #67, #69, and #107): on a copy of Archisurance, two drags, two resizes, two bendpoint drags, two moves by the keys, a drag that the app-api refuses after one that it stored with a drag waiting behind it, a move into an element whose ARM question is open when the read after the drag before it arrives, a write answered while ARM asks about a later move (no read until the question is answered, then one), and a text under edit in the properties, the tree, and the view, each with the read after the first edit held back by the flow until the second edit is on the screen; the object must end where it was dropped and never move by a read, the waiting drag is dropped with one message, the move stays on the screen while ARM asks, and the typed text stays. And an edit whose answer the flow loses after the app-api stored it (a move with a relationship that ARM added) or answers with `StorageUnavailable` without storing it: the view takes no change while the read after it is held back or fails, and then shows what is stored, the relations of the moved concept included;
- the visual check above.

Before the tests, a global setup checks that the web answers, signs in through the web as the smoke stack's first admin with the cookie form (the session tests start without that storage state and sign in themselves) (`tests/gui/auth.ts`; the credentials of `scripts/lib/app-api-secrets.mjs`, kept equal by its unit test; the codes of the users a test makes come from Mailpit through `tests/gui/mailpit.ts`, whose Mailpit address and mail domain `scripts/lib/mailpit.test.mjs` keeps equal to the scripts') and writes the cookie as the storage state `test-results/gui-auth/admin.json`, which every browser context and the `request` fixture load, and checks that the demo model is stored. A test's own mutation through `request` sends the web's origin (`MUTATION_HEADERS`), as the browser does, because the app-api refuses a cookie mutation from any other origin. The tests import models, as the smoke suite does, so they run against the smoke stack only. A test that edits works on a copy of Archisurance that it imports, never on the demo model; every model that a test imports or creates is deleted again afterwards, so that runs do not pile up models on the stack.

```bash
pnpm stack:session bash -c 'trap "pnpm stack:test:down" EXIT; pnpm stack:test:up && pnpm test:gui'
```

Playwright's Chromium is installed once with `pnpm --filter @webarchi/gui-tests exec playwright install chromium`. `WEBARCHI_CHROMIUM` names another Chromium instead, such as one already in Playwright's browser cache. The report lands in `test-results/gui-report/`, with traces and screenshots of failures in `test-results/gui/`.

## Pixel comparison with Archi

`pnpm compare:archi` (`tests/gui/compare/archi-images.spec.ts`) compares every view of Archisurance, the kitchen sink, the fan router's model (`packages/notation/test/fixtures/fan-router.archimate`: straight connections between the same ends), and the formatting model (`packages/notation/test/fixtures/formatting/formatting.archimate`: formatted through WebArchi's own operations), as the workbench exports it as PNG, with the image that Archi 5.5 drew of it (`tests/gui/fixtures/archi-5.5/`, made with Archi's command line; see its README). It opens each view by its link (`#/models/<model>/views/<view>`), imports the kitchen sink, the fan router's model, and the formatting model into the smoke stack once per run, after deleting the copies that earlier runs left, and writes `test-results/archi-images/report.md` with the share of the drawing that differs per view, and an image of the differences per view.

```bash
pnpm stack:session bash -c 'trap "pnpm stack:test:down" EXIT; pnpm stack:test:up && pnpm compare:archi'
```

The comparison is meaningful on Windows with Segoe UI, the font that Archi draws views with, so it runs on the development machine and not in CI. It fails a view above the tolerance that the user agreed on: 10% of its drawing, the sketch view left out until iteration 19. `WEBARCHI_PIXEL_TOLERANCE` sets another tolerance for a run. Run it after every change to figures, connections, text, or formatting, and keep the result in [measurements/iteration08-archi-images.md](measurements/iteration08-archi-images.md).

`pnpm make:formatting-model` (`tests/integration/make-formatting-model.mjs`) makes the formatting model again on the smoke stack, from its base `formatting-base.archimate`, through the `setFormat` and `setLabelExpression` operations; after a change of it, Archi's command line draws its images again (the README of the images); the next comparison imports the new file.

## Opening a view of 500 objects

`pnpm measure:view` (`tests/gui/measure/view-open.spec.ts`) measures how long the workbench takes to open a view of 500 objects and 599 connections, against the budget of the development agreements §9.

- It generates the model, imports it into the smoke stack once, as `view-of-500-objects.archimate`, and opens the view in five fresh pages.
- It writes the medians of the opening, the read, the scene, and the drawing to `test-results/measurements/view-open.json`.
- It fails when the median of the opening is above the budget.

```bash
pnpm stack:session bash -c 'trap "pnpm stack:test:down" EXIT; pnpm stack:test:up && pnpm measure:view'
```

It runs in a real browser on the development machine, not in CI. Keep the result in [measurements/iteration08-view-open.md](measurements/iteration08-view-open.md). The command selects its own file, as `pnpm measure:drag` does: neither runs the other's scenarios.

## A drag in a view

`pnpm measure:drag` (`tests/gui/measure/drag.spec.ts`, performance plan A1) measures what a drag in a view costs from the release until everything is read again, and what the screen shows during quick drags in a row. Since phase C (issue #71) a plain move is followed by one read, the view's, and five quick drags by one read of the view; the budgets of an edit in the development agreements §9 say what the numbers are held to. In the page it samples the place of the dragged object's node every frame, records the pointer's presses and releases and every change of the view's SVG, counts the fetches under way, and takes the requests with their `Server-Timing` from the browser's resource timing.

- S1: one drag of one object in the Layered View of a copy of Archisurance, seven times, each until everything is read again: the write's time and HealthyData calls, every read after it with its time, calls, and bytes, when the view's read arrived, and when the view was shown again (the engine's redraw: the first change of the SVG from the read's end on).
- S2: five drags of the same object, 24 px each, with 80, 250, and 600 ms between a release and the next press, every press where the object was dropped last: the jumps (a change of place outside a drag), the end against the expected end, and the writes and reads.
- S3: one drag each of four different objects, 150 ms apart.
- S4: 240 synthetic pointer moves over a pressed object, each timed with the style and layout the browser does before it paints.
- S5: one drag in the view of 500 objects and 599 connections (`view-of-500.ts`, imported when the stack has none), and S4 on it.

Options: `MEASURE_EXTRA_COPIES=5` imports that many more copies of Archisurance first, to bring the dataset near the size of an installation; `MEASURE_DELAY_MS=200` holds every call of the app-api that long before it is sent, as a stand-in for a slower server and a network; `MEASURE_LABEL` names the run. Every scenario writes `test-results/measurements/drag-<scenario>[-<label>].json` as soon as it ends. The measurement reports and does not fail on a jump; `specs/quick-edits.spec.ts` guards.

```bash
pnpm stack:session bash -c 'trap "pnpm stack:test:down" EXIT; pnpm stack:test:up && pnpm measure:drag'
```

It runs in a real browser on the development machine, not in CI. Keep the result in [measurements/performance-drag.md](measurements/performance-drag.md); the numbers of the analysis of 2026-11-06 are in [performance-plan.md](performance-plan.md), sections 2 and 3.

## CI

`.github/workflows/ci.yml` runs on a pull request when it is opened, reopened, or marked ready for review, daily at 05:00 UTC, and manually; not on pushes (since iteration 11, see the assessment below), and since 2026-11-20 also not on a push to a pull request branch (the user's decision, #154). A pull request goes back to draft before a push and is marked ready after its last commit (`AGENTS.md`), so every head that can merge gets one run. A push to a ready pull request gets none: the required check is missing for the new head, and the pull request cannot merge until it is marked ready again. Before, a push while a pull request was a draft and its marking as ready a moment later ran the same head twice, and GitHub could count the red run of the draft (pull request #153). A pull request opened or reopened as a draft runs nothing but `ci-result`, which is red for it:

- **`checks`:** install, typecheck, lint, formatting, architecture rules, unit tests, and build. Not in the daily run: its code ran at the last pull request, and only HealthyData is new then.
- **`integration-smoke`,** after green checks on a pull request that is ready for review, and daily on its own:
  1. checks WebArchi out with the Archi submodule (the suite imports Archisurance from it), installs the dependencies (the suite compares models with `archimate-io` and `core`), and checks HealthyData `main` out into `.cache/healthydata`;
  2. starts the smoke stack, with a new CA of its own and HealthyData's clients, which authenticate by the client certificates that CA issues, nothing secret (W0, W2, W5d), and runs the smoke suite;
  3. installs Playwright's Chromium and runs the GUI tests against the same stack, without retries;
  4. keeps `test-results/` (with the GUI report, and container logs on failure) as an artifact.
- **`ci-result`** ("CI result", since 2026-11-05): the one check the ruleset of `main` requires. It runs always, after the other jobs, and fails when one of them failed, was cancelled, or was skipped, and on a draft pull request, as GitHub counts a job that its `if:` skips as passed, also as a required check: on a draft every other job is skipped, so a required check of one of them would be green there. The daily run, which has no `checks`, is judged by `integration-smoke` alone. `scripts/lib/ci-workflow.test.mjs` runs its judgement with bash for the draft, the green, the failed, the cancelled, and the skipped cases, and checks the events the workflow runs on.

This job requires the repository secrets `HD_READ_APP_ID` and `HD_READ_APP_KEY`, of a GitHub App with read access to `SynArch-NL/HealthyData` only. The job creates a token per run from them. Without those secrets, it fails with a clear message.

A pull request against `main` that only changes documentation (`docs/**` and Markdown files in the root; Markdown elsewhere may be read by a test) skips the checks and the smoke suite: the job `changes` classifies the changed files, renames under both names, and `CI result` allows those skips only when that job succeeded and found no code. Every other event, another base, and a pull request without changed files run in full.

The jobs run on the repository's configured runner: the Actions variable `CI_RUNS_ON` (one runner label), by default the self-hosted runner with the labels `self-hosted`, `Linux` and `X64`. A pull request from a fork goes to a GitHub-hosted runner, unless it changes the workflow, so this is no security boundary. On the self-hosted runner:

- `integration-smoke` uses the smoke stack of a local run: the same project name `webarchi-smoke` and ports, but in the runner's own Docker, so a developer's `docker ps` does not show a CI run's stack and `pnpm stack:test:down` does not stop it. A local smoke run and a CI run must not overlap, because they publish the same ports on the host; the lock below keeps them apart, and after a CI run (also the daily one) its smoke stack is down. Jobs of this repository run one at a time on the single runner.
- Playwright installs Chromium without `--with-deps`: the runner cannot use `sudo`, and has Chromium's libraries already.
- Both jobs hold this repository's lock, `webarchi.lock` in the folder that `STACK_LOCK_DIR` names, through `scripts/stack-lock.sh --ci` (`flock`). The script opens the file read-only, so it can neither create nor truncate it, and stops with an error when it is missing or not readable. There is no fallback lock. A GitHub-hosted runner without a value takes no lock: the job has that machine to itself. `integration-smoke` holds it from before the smoke stack starts until the stack is down, as a local session publishes the same ports. `checks` keeps it too, for its generator check, unit tests, performance tests, and build. It publishes no ports, but the performance tests have time budgets and the unit tests are as heavy as a smoke run, and a local smoke session of this repository is the one load beside them that this lock can exclude. One runner runs one job at a time, so the lock never makes the two jobs wait for each other; the cost is that `checks` waits for a local session.
- Other repositories' runs are no longer excluded, so the suites' budgets rest on the machine's capacity. That overlap is what the shared lock existed for: parallel smoke runs slowed reads by a factor of 2 to 2.7, enough to fail read budgets, and unit tests beside OneDB-Scheduler's smoke job made a read of that job time out and one of their own tests exceed its 5 s (2026-10-21, then on four cores). A budget that fails beside another repository's run points there.
- A local smoke run takes the same lock, and no other, for the whole session, start, suites and teardown: `pnpm stack:session bash -c 'trap "pnpm stack:test:down" EXIT; pnpm stack:test:up && pnpm smoke:integration && pnpm test:gui'`. The session reads the folder from `STACK_LOCK_DIR`; a machine where nothing else uses these ports sets it to `none`, which needs no `flock`. Without a value the session stops, and so do `stack:test:up`, the `up`, `update` and `reset` of the preview, the smoke suite, the GUI tests and the `measure:*` scripts when run outside a session (`scripts/lib/stack-lock.mjs`). A background process such as `pnpm dev` does not keep the lock. Stop a session as a whole, as Ctrl-C does: a signal to its `flock` process alone frees the lock while the command runs on. A missing file is reported, not replaced by a lock of one's own. A session around `pnpm stack:test:up` alone ends as soon as the stack is up, before the suites run. A CI job takes the stack down only when it holds the lock itself.

Thanks to the daily run, a breaking HealthyData change is noticed even without a WebArchi commit.

### What GitHub still runs when the smoke tests ran locally

On the self-hosted runner (since 2026-10-20) a run costs no GitHub minutes; the assessment below is from the time of GitHub-hosted runners and still describes what a run adds to the local runs.

Assessed in iteration 11 (2026-10-13), when the runs used up the minutes of the plan too fast. A run took about 13 billable minutes: `checks` 5.7 minutes (the unit tests 3.2 of them), and `integration-smoke` 7 minutes (starting the stack 2, the smoke suite 1, installing Chromium 0.7, the GUI tests 2.5). Every push to an iteration branch with an open pull request ran twice, as a push and as a pull request update: 26 minutes per push, and 180 minutes on the busiest day of iteration 10, plus 13 minutes for the daily run.

What the local runs cover: before a merge, the agent runs `pnpm check`, the smoke suite, and the GUI tests on a clean smoke stack with HealthyData at the current `main`, and the commit summary names the HealthyData commit (`AGENTS.md`). What a run on GitHub adds to that:

| Step | Runs on GitHub | Why, or why not |
| --- | --- | --- |
| `checks` on a pull request | yes | the merge gate of the branch protection (backlog), and the only run of the unit tests on Linux; about 6 minutes once per push, and since 2026-11-20 once per marking as ready |
| `checks` on a push without a pull request | no longer | the same commit ran again as the pull request update; the work before the pull request is covered by `pnpm check` locally |
| `checks` in the daily run | no longer | the code is the code of the last pull request; only HealthyData is new |
| the smoke suite on a pull request | yes | a build of the stack from scratch on Linux, HealthyData `main` at the moment of the merge rather than of the local run, and the evidence attached to the pull request for the review; 3 minutes |
| the GUI tests on a pull request | yes | the same flows on Linux with Playwright's Chromium, which a local run on Windows does not give; 3 minutes. A draft pull request runs nothing until it is ready for review |
| the smoke suite and GUI tests daily | yes | the only run that notices a breaking HealthyData `main` without a WebArchi commit (§10 of the agreements) |
| the pixel comparison with Archi, the measurements | no | manual, as before: they need a stack with time to spare and a reviewer of their figures |

The saving is about half the minutes of an iteration day: one run per push of a pull request branch instead of two, and 6 minutes less per day. A further saving would be the GUI tests only on `ready_for_review` and the daily run weekly; both weaken what the run adds, and were not taken then. Since 2026-11-20 the whole run is on `ready_for_review` only (#154), for another reason: two runs of the same head could leave its red draft run as the one GitHub counts. That takes nothing from what a run adds, as every head that can merge is marked ready; the daily run stays daily.

## Minimum checks per change

| Change | Checks |
| --- | --- |
| Documentation only | `git diff --check` |
| Code without stack impact | `pnpm check` |
| App-api, web, Docker, or HealthyData integration | `pnpm check`, `pnpm stack:test:up`, `pnpm smoke:integration`, and `pnpm stack:preview:update` for the preview |
| Visible UI | additionally `pnpm test:gui`, with the visual check above |

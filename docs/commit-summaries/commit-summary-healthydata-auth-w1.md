# Commit summary: HealthyData authentication W1, the client credentials

## Scope

Workset W1 `healthydata-client-credentials` of [healthydata-authentication-plan.md](../healthydata-authentication-plan.md), on branch `feat/healthydata-auth-clients` from `main` at `d63cdb5` (the merge of W0): the app-api and the installer can send a HealthyData client credential (`Authorization: Bearer <clientId>.<secret>`), the app-api also its actor as `x-on-behalf-of`, before HealthyData enforces either (its phase 1, being built on its branch `feat/auth-phase-1`). A HealthyData without phase 1, such as `main` today, ignores both headers. The stacks do not set the credentials yet (W2); the test scripts follow in W3.

## Changes

- **`packages/healthydata-client`:**
  - `credential.ts` (new): `ClientCredential` (client ID and secret; the secret in a private field, so that `JSON.stringify`, `util.inspect` and logs show the ID only), `credentialProblem` (HealthyData's ID rule `^[a-z0-9][a-z0-9-]{0,63}$`; a secret of 1 to 512 characters of a bearer token, RFC 6750 `b64token`; messages never contain the secret), `isOnBehalfOf` (1 to 256 printable ASCII characters).
  - `createHealthyDataApi` takes `credential` and `onBehalfOf` and sets both headers in its one `fetch`, so every route, the public `/health` included, carries them. `x-triple-mutation-token` is still sent on `POST /triples/transaction`.
  - `send` adds "(the client credential is missing or not accepted)" to the message of a `401`; a `403` keeps HealthyData's message, which names the scope. `UNAUTHORIZED` and `FORBIDDEN` are exported.
- **`apps/app-api`:**
  - configuration: `HEALTHYDATA_CLIENT_ID` and `HEALTHYDATA_CLIENT_SECRET` (both or neither, no default; a `ConfigError` names the variable and the ID, never the secret), and `healthyDataOnBehalfOf`, the actor IRI `<WEBARCHI_SEMANTIC_BASE_IRI>actor/local`, refused at start when it does not fit HealthyData's `x-on-behalf-of`;
  - `localActorIri` moved to `models/actor.ts` (re-exported by `import.ts`), and the editor uses it instead of its own copy of the string;
  - the HealthyData client passes the credential and the actor on; `probeHealth()` calls `GET /validation/capabilities` after `/health`, so that a missing or refused credential, or a missing `validation:read`, reports HealthyData as `down` with the reason (the client ID or the scope, never the secret);
  - the model store maps a `401` or `403` on a write to `WritesDisabled` (as a missing mutation token) and on a read to `StorageUnavailable`; before, a `403` on a read was `WritesDisabled`;
  - `server.ts` logs the client ID at start.
- **`packages/semantic-install`:** `HEALTHYDATA_INSTALL_CLIENT_ID` and `HEALTHYDATA_INSTALL_CLIENT_SECRET` (both or neither) in `cli-args.ts`, `cli.ts` and the usage text; `HealthyDataClient` takes `credential`, which the test scripts use too; `ClientCredential` is re-exported.
- **Test fakes:** `apps/app-api/test/memory-healthydata.ts` enforces HealthyData's phase 1 when given `clients` (`401` with `WWW-Authenticate: Bearer`, the scope of every route, `shapes:write` for a write or transaction that inserts or deletes a shape triple, the token granting no scope) and keeps an audit of the calls with their client and `x-on-behalf-of`; `operations-app.ts` runs every operations test with the `webarchi-app-api` client of decision 6.1. `packages/semantic-install/test/fake-healthydata.ts` requires a configured bearer credential, and the installation tests run with it.
- **Documentation:** ADR-0015 "Access to HealthyData" (new: the clients and scopes, the credential as server configuration, `x-on-behalf-of`, the error mapping, the readiness call, the secrets per stack, the certificates, the end-user boundary, `NODE_ENV=production`), its row in the ADR index, ADR-0014's header naming the extension; `docs/testing.md` (the app-api's two variables); the plan's W1 section ("Built"); `docs/todo.md`.

## Deviations from the plan, and why

- **A refused read is `StorageUnavailable`, not `WritesDisabled`.** The plan extends ADR-0014's `WritesDisabled` to a missing credential. That code says that writes are off; for a read that HealthyData refuses it would mislead, so reads keep their own code, with HealthyData's reason in the message.
- **`x-on-behalf-of` on every call**, reads included, since the plan does not limit it and HealthyData logs reads on request (`AUDIT_LOG_READS`). The installer sends none: it acts for no end user.
- **The in-memory HealthyData is stricter than HealthyData's plan on the deprecated token**, which there still grants `triples:transaction` and `shapes:write` on the transaction route. The fake grants nothing for it, so that the operations tests show that the app-api's own scopes suffice.

No Archi source was ported.

## Validation

- `pnpm check` (generators, typecheck, lint, formatting, architecture rules, unit and performance tests): green, 188 test files with 2,260 tests (31 more than W0), and the 10 performance tests.
- New and changed unit tests:
  - `packages/healthydata-client/test/api.test.ts`: the header value; the secret absent from JSON, inspection and text; refused IDs and secrets without the secret in the message; both headers on `/health`, `GET /triples`, the search and the transaction (with the token still sent), none without a credential or actor; `x-on-behalf-of` limits; the `401` and `403` messages.
  - `apps/app-api/test/config.test.ts`: both variables or neither, a refused ID, the secret absent from the error and from the configuration as JSON, the actor from the base IRI, a base IRI too long or not ASCII.
  - `apps/app-api/test/healthydata-client.test.ts`: the probe's two calls; `up` with the actor on both calls; `down` without a credential (naming the variables), with a wrong secret (naming the client, no secret), and without `validation:read` (naming the scope); a shape insert refused with `403 shapes:write` and nothing stored; `401` on a read.
  - `apps/app-api/test/model-store.test.ts`: `401` and `403` on a write give `WritesDisabled`, a change without the credential or without `triples:transaction` writes nothing, a refused read gives `StorageUnavailable`.
  - `apps/app-api/test/operations.test.ts`: `503 WritesDisabled` naming `triples:transaction` for a client that may only read; `503 StorageUnavailable` on a read with a refused credential, without the secret in the answer. All operations tests (`operations-app.ts`) pass with the app-api's client.
  - `packages/semantic-install/test/healthydata.test.ts` and `install.test.ts`: the CLI's two variables, the header on every call, a `401` without the secret in the error, an installation that fails without writing when HealthyData requires a credential it was not given; every other installation test runs with the installer's credential.
- No stack was started for this workset alone: the stacks set no credential until W2. The smoke and GUI suites run on a clean smoke stack with W1 to W3 together (`commit-summary-healthydata-auth-w3.md`).

## Known limitations and follow-up

- Nothing sends a credential in the stacks until W2, and the test scripts until W3.
- The bearer secret is the credential until HealthyData's phase 1b; W5 replaces it by client certificates.
- `HEALTHYDATA_MUTATION_TOKEN` and the generated client's header parameter stay until HealthyData removes the token (W4).

# Commit summary: HealthyData authentication W3, the test scripts

## Scope

Workset W3 `healthydata-auth-test-scripts` of [healthydata-authentication-plan.md](../healthydata-authentication-plan.md), on branch `feat/healthydata-auth-clients` after W1 and W2: the test scripts on the host trust the smoke stack's root and reach HealthyData as the client `webarchi-smoke`, and the smoke suite checks what HealthyData enforces once its `/health` reports it. With this, W1 to W3 are complete: the stacks and every caller are ready for HealthyData's phase 1 apart from the switch to `https` and the contract snapshot, which are W4.

## Changes

- **`scripts/lib/healthydata-access.mjs`** (new):
  - `healthyDataAccess('test' | 'preview')`: the URL, the root (`.cache/pki/<smoke|preview>/root_ca.crt`), and the `webarchi-smoke` credential as a `ClientCredential`; for the smoke stack `WEBARCHI_SMOKE_HEALTHYDATA_URL`, `WEBARCHI_SMOKE_CA_FILE`, `WEBARCHI_SMOKE_HEALTHYDATA_CLIENT_ID` and `WEBARCHI_SMOKE_HEALTHYDATA_CLIENT_SECRET` override the defaults; for the preview the secret comes from `.cache/preview-healthydata-clients.json`, and there is none before the preview made it (nothing is made up);
  - `trustStackRoot`: adds the root to the certificates of the process with `tls.setDefaultCACertificates`, which `fetch` honours; required over `https`, used when present over `http`;
  - `healthyDataEnforcement` (the modes of `/health`), `checkCredentialsEnforced` (`401` with `WWW-Authenticate: Bearer` without a credential and with a wrong secret, the same answer, `200` with the scripts' client), `checkAppApiScopes` (the app-api's client: `403` naming `shapes:write` on a shape insert that writes nothing, `403` naming `validation:audit` on the audit, `200` on the capabilities), `checkServerCertificate` (the chain to the exported root only, the host name, a lifetime of at most 24 hours).
- **`tests/integration/smoke-suite.mjs`:** every direct call to HealthyData carries the scripts' credential, `/health` and `/docs/openapi.json` excepted; the installer's client of the installation check gets it too; the root is trusted. New steps after "HealthyData is healthy" (which now reports the modes): credentials enforced, the app-api's scopes, HealthyData's certificate; each runs once `/health` reports `authentication.mode = enforced` or `tls.mode = required` and is reported as skipped before.
- **`tests/integration/read-smoke.mjs`:** `datasetFingerprint(url, { authorization })`, and `readSmoke` passes the suite's credential on.
- **`tests/integration/measure-storage.mjs`:** the scripts' credential on its HealthyData calls (only those), next to the token on the transaction; the installer's client with the credential; the root trusted.
- **`scripts/healthydata-contract.mjs`:** trusts the smoke stack's root, so that W4 can compare and update the snapshot over `https`; its default URL follows `WEBARCHI_SMOKE_HEALTHYDATA_URL`.
- **Documentation:** `docs/testing.md` (the new rows of the smoke table, how the suite reaches HealthyData, the variables, the storage measurement); the plan's W3 section ("Built"); `docs/todo.md`.

## Deviations from the plan, and why

- **The root is trusted with `tls.setDefaultCACertificates`**, not `NODE_EXTRA_CA_CERTS`, which Node reads only at the start of a process, and not as `ca` of `fetch`, which needs an undici dispatcher that is no dependency of WebArchi.
- **The certificate step checks the lifetime** (at most 24 hours, five minutes for the CA's backdating) instead of "expires within 24 hours", which a long-lived certificate near its end would also meet; it verifies against the exported root alone, not the system's roots.
- **A wrong secret must get the same `401` as no credential** (status, code and message; the error shape's timestamp may differ), as HealthyData's plan promises.
- **The contract script trusts the root as well**, which the plan does not list under W3; W4 needs it.

No Archi source was ported.

## Validation

HealthyData `main` `988a33b` (2026-10-20, the merge of HealthyData pull request #32) for all stack tests; it does not enforce credentials yet, so it ignored every header.

- Unit tests: `scripts/lib/healthydata-access.test.mjs` (11; corrected from 14 in the review fixes): the defaults and the overrides of the access, the secret absent from its JSON; the preview without and with its secrets file, without making one up; the root required over `https`, optional over `http`, refused when empty; `fetch` against a local HTTPS server failing before and passing after the root of a test CA made with `openssl`; the certificate check passing a 24-hour certificate for `localhost`, refusing one of 48 hours, one of another CA, and a host name it does not carry; the enforcement modes from `/health`; the checks passing against a fake HealthyData of phase 1 and failing against one that lets anyone in or lets the app-api write shapes.
- `pnpm check` on the branch with W1 to W3: generators, typecheck, lint, formatting and architecture rules green; the unit tests had one failure in `apps/web/test/views.test.tsx` ("opens the menu of the selection with Archi's items, and Select in Model Tree shows the concept": the selection's name where the view's was expected), in web code that this branch does not touch; the file passed three times alone (58/58), and `pnpm test` and `pnpm test:performance` again in full: 190 test files with 2,285 tests, and the 10 performance tests, green. Recorded as a timing-sensitive test under the load of the full run.
- **Clean smoke stack** (`pnpm stack:test:down` and `pnpm stack:test:up`, with W2's compose files): every service healthy; HealthyData has `TLS_MODE=required` and the three clients in `AUTH_CLIENTS`; the installer installed the profile `demo` (24,224 triples) with its credential; the app-api logged its client `webarchi-app-api` and reported HealthyData `up` through the two-call probe.
- `pnpm smoke:integration`: 101/101 steps passed (98 before plus the three new ones, which reported "skipped" as HealthyData `main` reports no modes), twice: on a clean stack at 14:32 UTC, and again on a stack rebuilt from clean at 19:13 UTC after the session's pause (4 minutes). Among them: the installation check through the installer's client with the scripts' credential, the dataset audit, the dataset fingerprint before and after the read smoke (55,607 triples, unchanged), and the app-api reporting HealthyData `up`.
- `pnpm test:gui` on that second stack, after the smoke suite: 103/103 passed (21.6 minutes).
- Not done: the new steps against HealthyData's phase 1, whose branch `feat/auth-phase-1` is not pushed yet; that is the readiness run of the plan's section 5, with W4.

## Known limitations and follow-up

- The URLs stay on `http` (W4). Until then the certificate step is skipped and the root is used only when present.
- The checks of the app-api's scopes use the app-api's fixed smoke secret from `scripts/lib/healthydata-clients.mjs`; against the preview they would need its generated secret, and are not meant to run there.

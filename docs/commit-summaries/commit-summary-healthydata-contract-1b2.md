# Commit summary: readiness for HealthyData's phase 1b.2, and its contract

## Scope

The readiness run that HealthyData asks of its consumers before it merges a phase (plan, section 5; HealthyData's plan, "Coordination with consumers", rules 1 to 3), for HealthyData's phase 1b.2: client certificates for HealthyData's callers (its pull request #39, branch `feat/client-certificates` at `4e19c1b`, stacked on #38 `chore/remove-db-ssl`, which removes `DB_SSL`). On branch `chore/healthydata-contract-1b2` from `main` at `b9e8fcd`: WebArchi's `main` as it is, with HealthyData's `TLS_CLIENT_CERT` unset (`off`), against a smoke stack whose HealthyData is that branch, and the contract snapshot regenerated from it, as W4 did for phase 1 (`commit-summary-healthydata-auth-w4-contract-update.md`). Meant to be merged the day HealthyData merges #39. The certificates themselves are W5c (`feat/healthydata-client-certificates`, `commit-summary-healthydata-auth-w5c.md`).

## Changes

- `docs/commit-summaries/commit-summary-healthydata-contract-1b2.md` (this file) and `docs/todo.md`.
- **The contract snapshot is unchanged.** `pnpm healthydata:contract:update` against the smoke stack running HealthyData `4e19c1b` wrote `packages/healthydata-client/openapi/healthydata.openapi.json` byte for byte as it was, and `pnpm generate:healthydata-client` the generated types likewise. HealthyData's OpenAPI document changes only the description of its `bearer` security scheme and the document's description for 1b.2 (OpenAPI 3.0 has no `mutualTLS` scheme; HealthyData's plan, 1b.2 "As built"), and the snapshot leaves out descriptions, summaries and examples (`scripts/lib/healthydata-openapi.mjs`, `PROSE_KEYS`). No code change follows.

No Archi source was ported.

## Validation

**Against:** HealthyData `feat/client-certificates` at `4e19c1b` (its pull request #39, phase 1b.2, with #38 below it), through `WEBARCHI_HEALTHYDATA_REF=feat/client-certificates`; WebArchi `b9e8fcd` (`main`) with a clean working tree, which the app-api reported as its revision. These results say nothing about WebArchi's `main` against HealthyData `main` (`docs/testing.md`), and do not count as its smoke runs.

Under the machine's smoke lock (`flock ~/.ci-locks/smoke.lock`), 2026-10-24:

- **The snapshot** (08:50 to 08:52 UTC): a clean smoke stack came up with HealthyData `origin/feat/client-certificates (4e19c1b)`; `pnpm healthydata:contract:update`, `pnpm generate:healthydata-client` and `pnpm healthydata:contract` (equal); the stack was taken down.
- **The run** (08:54 to 09:28 UTC):
  - `pnpm check` (generators, typecheck, lint, formatting, architecture rules, unit and performance tests): green; 191 test files with 2,316 tests, and the 10 performance tests.
  - **Clean smoke stack** (`pnpm stack:test:down`, then `pnpm stack:test:up`): every service healthy; HealthyData runs `origin/feat/client-certificates (4e19c1b)`; the installer installed the profile `demo` with its credential; the app-api loaded the metamodel. HealthyData started without complaint about the stack's variables: the stacks set `DB_SSL` no more since W5b, which #38 refuses.
  - `GET https://localhost:3011/health`, verified against the stack's root: `authentication.mode: enforced`, `tls.mode: required`, `tls.clientCertificates: off` (the stack sets no `TLS_CLIENT_CERT`), `database.ssl.mode: verify-full` with both certificates' expiry.
  - `pnpm smoke:integration`: **104/104 passed, none skipped** (3 minutes), among them the enforcement steps (`401` without a credential and with a wrong secret, `200` with the scripts' client; the app-api's `403` on `shapes:write` and `validation:audit`), HealthyData's certificate from the stack's CA, the database TLS steps (`verify-full`, `CN=onedb` on each connection, `pg_hba.conf`), and the contract step (13 paths).
  - `pnpm test:gui` on that stack after the smoke suite: **104/104 passed** (19.5 minutes).
  - **HealthyData's audit log of the run** (its `Audit` lines): the app-api wrote with its bearer credential: 1,090 `POST /triples/transaction` with `200` and 3 with `409` (the suites' deliberate concurrent edits), 143 `POST /triples/batch` with `201`, and one `403`, the smoke suite's deliberate shape insert; the installer 2 batches with `201`. The guard refused exactly the three deliberate calls (`401` missing and `401` wrong secret on `GET /triples`, `403` `validation:audit`). No `DeprecationWarning`, and no warning about client certificates, as none was asked for.
  - The stack was taken down afterwards (`pnpm stack:test:down`).

So WebArchi's `main` works unchanged against HealthyData's phase 1b.2 with `TLS_CLIENT_CERT` off, the contract snapshot needs no change, and #39 can merge on WebArchi's side. HealthyData's rule 1 (compatible in both directions under `optional`) is shown by W5c, which presents certificates and sets `optional` against both HealthyData `main` and `feat/client-certificates`.

## Known limitations and follow-up

- Merging this branch adds only this record; it can merge the day HealthyData merges #39, or with W5c.
- Reporting the readiness in HealthyData's pull request #39 needs the user's approval (`AGENTS.md`, changes to HealthyData).
- W5c (`optional`, the certificates and the CA's policy) and W5d (`required`, the secrets gone) follow the plan's W5.

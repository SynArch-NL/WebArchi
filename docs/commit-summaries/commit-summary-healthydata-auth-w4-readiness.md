# Commit summary: HealthyData authentication W4, the readiness run against HealthyData's phase 1

## Scope

The readiness run that HealthyData asks of its consumers before it merges a phase (plan, section 5; HealthyData's plan, "Coordination with consumers", rule 2): WebArchi's full smoke and GUI suites against a smoke stack whose HealthyData is the phase 1 branch, on commit `a605148` of `feat/healthydata-auth-contract` (W4, `commit-summary-healthydata-auth-w4.md`). This commit only records the run and its outcome; the code is that of `a605148`.

## Changes

- `docs/commit-summaries/commit-summary-healthydata-auth-w4-readiness.md` (this file).
- The plan's W4 section and `docs/todo.md`: the readiness run done and confirmed in HealthyData's pull request #34.

No Archi source was ported.

## Validation

**Against:** HealthyData `feat/auth-phase-1` at `06a295b` (HealthyData pull request #34), through `WEBARCHI_HEALTHYDATA_REF=feat/auth-phase-1`; WebArchi `a605148` with a clean working tree (the app-api reported revision `a605148`). These results say nothing about WebArchi's `main` (`docs/testing.md`), and do not count as its smoke runs.

The whole session ran under the machine's smoke lock (`flock ~/.ci-locks/smoke.lock`), 2026-10-21 from 13:51 to 14:25 UTC:

- `pnpm check` (generators, typecheck, lint, formatting, architecture rules, unit and performance tests): green; 190 test files with 2,296 tests, and the 10 performance tests. An earlier attempt failed on lint (`no-unnecessary-condition`: a type guard that the aliased condition `hasToken` already narrowed), fixed before `a605148`.
- **Clean smoke stack** (`pnpm stack:test:down`, then `WEBARCHI_HEALTHYDATA_REF=feat/auth-phase-1 pnpm stack:test:up`): every service healthy, HealthyData's health check over `https` with the stack's root included; HealthyData runs `origin/feat/auth-phase-1 (06a295b)`; the installer installed the profile `demo` with its credential alone; the app-api loaded the metamodel.
- `GET https://localhost:3011/health`, verified against `.cache/pki/smoke/root_ca.crt`: `authentication.mode: enforced`, `tls.mode: required`, `clientCertificates: off`, `notAfter` 24 hours after the sidecar issued the certificate.
- Neither HealthyData (`TRIPLE_MUTATION_TOKEN`) nor the app-api (`HEALTHYDATA_MUTATION_TOKEN`) had a mutation token; the app-api's `HEALTHYDATA_API_BASE_URL` was `https://healthydata.webarchi-smoke.test:3000`.
- `pnpm healthydata:contract`: the contract of the running HealthyData equals the regenerated snapshot.
- `pnpm smoke:integration`: **101/101 passed, none skipped** (3 minutes). The enforcement steps of W3 were required and passed: `GET /triples` answers `401` with `WWW-Authenticate: Bearer` without a credential and with a wrong secret (the same answer), `200` with the scripts' client; the `webarchi-app-api` client gets `403` naming `shapes:write` on a shape insert, which writes nothing, `403` naming `validation:audit` on `POST /validation/dataset`, and `200` on the capabilities; HealthyData's certificate (`CN=healthydata.webarchi-smoke.test`) chains to the stack's root through its intermediate and lives 24 hours. The dataset audit was valid before the imports, after the edits and after the cleanup; the dataset fingerprint was unchanged by the read smoke (55,607 triples).
- `pnpm test:gui` on that stack after the smoke suite: **103/103 passed** (18.9 minutes).
- **HealthyData's audit log of the run** (its `Audit` lines): the app-api wrote only with its bearer credential, never with the token: 1,090 `POST /triples/transaction` with `200` and 3 with `409` (the suites' deliberate concurrent edits), 143 `POST /triples/batch` with `201`, and one `403`, the smoke suite's deliberate shape insert; no line with `mutationToken`. Every app-api line carried `x-on-behalf-of: https://synarch.nl/id/actor/local`. The guard refused exactly the three deliberate calls (`401` missing, `401` wrong secret, `403` `validation:audit`). So the app-api works without `shapes:write` on both write paths, decision 6.1, now also on the transaction path.
- The stack was taken down afterwards (`pnpm stack:test:down`).

## Known limitations and follow-up

- **Remarks for HealthyData, not blockers**, reported in its pull request #34:
  - three operations lost the success response in HealthyData's OpenAPI document (`POST /triples/transaction`, `GET /validation/capabilities`, `POST /validation/dataset`; restored by HealthyData in `a610277`, and WebArchi's snapshot regenerated from it, `commit-summary-healthydata-auth-w4-contract-update.md`): the scope decorator's `401`/`403` responses replace Nest's default `200`; WebArchi reads those bodies with its own types, so nothing breaks here;
  - HealthyData logged once `DeprecationWarning: Calling client.query() when the client is already executing a query is deprecated and will be removed in pg@9.0`, right after the installer's two batch writes; whether HealthyData `main` logs it too was not checked.
- The merge order of `commit-summary-healthydata-auth-w4.md` holds: #25 first, this branch rebased onto `main`, kept a draft until HealthyData #34 merges, then merged the same day, and the preview updated with the dataset fingerprint before and after.

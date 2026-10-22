# Commit summary: HealthyData authentication W4, the contract of HealthyData `a610277`

## Scope

HealthyData's pull request #34 has a new head, `a610277` on `feat/auth-phase-1` ("keep the success responses of scoped routes in the OpenAPI document"), in answer to WebArchi's remark in that pull request. It restores the `200` of `POST /triples/transaction`, `GET /validation/capabilities` and `POST /validation/dataset` in HealthyData's OpenAPI document and changes nothing else at run time (`git diff 06a295b a610277`: two controllers' OpenAPI decorators, a test, a commit note). On branch `feat/healthydata-auth-contract` (W4, draft pull request #27), the contract snapshot and the generated client follow it.

## Changes

- `packages/healthydata-client/openapi/healthydata.openapi.json` and `src/generated/healthydata-api.ts`, regenerated with `pnpm healthydata:contract:update` and `pnpm generate:healthydata-client` against a smoke stack running HealthyData `a610277`: the three operations list `200` again (without a body schema, as before HealthyData's phase 1); nothing else changed.
- No code change: the app-api and the installer read the bodies of those three routes through `send<T>` with their own types (`TransactionResult`, `ValidationCapabilities`, `Capabilities`, `ValidationResult`) or discard them (the health probe), never through the generated types, and pass no cast; that holds with and without the `200`.
- A note on `a610277` in the plan's W4 section, `docs/todo.md`, `commit-summary-healthydata-auth-w4.md` and `commit-summary-healthydata-auth-w4-readiness.md`.

No Archi source was ported.

## Validation

- Under the machine's smoke lock (2026-10-21, 18:36 to 18:38 UTC): a clean smoke stack with `WEBARCHI_HEALTHYDATA_REF=feat/auth-phase-1` came up with HealthyData `origin/feat/auth-phase-1 (a610277)`, every service healthy, the app-api with the metamodel loaded; the snapshot and the types were written, and the stack taken down.
- `pnpm check` green under the smoke lock before this commit.
- No new smoke or GUI run: `a610277` changes no behaviour of HealthyData, and the readiness run on `06a295b` (`commit-summary-healthydata-auth-w4-readiness.md`) stands; the smoke suite's contract step compares the snapshot at the next run.

## Known limitations and follow-up

As in `commit-summary-healthydata-auth-w4.md`.

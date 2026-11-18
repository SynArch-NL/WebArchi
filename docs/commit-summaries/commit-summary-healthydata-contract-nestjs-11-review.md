# Commit summary: the review of the contract after HealthyData's NestJS 11

Refs #147. The own review of pull request #149 at `63e5a13` (correctness, security, tests, and documentation, the finding then checked by an attempt to refute it) left one finding, not fixed here.

## Not fixed

- **The snapshot keeps operation tags** (`packages/healthydata-client/openapi/healthydata.openapi.json`). Tags only group operations in HealthyData's Swagger UI and shape no request, answer, or generated type, yet the snapshot keeps them, unlike the prose that `PROSE_KEYS` leaves out (`scripts/lib/healthydata-openapi.mjs`). A tag added or renamed in HealthyData fails the contract step on every branch, as `/health`'s did.
  - Leaving tags out changes what the contract tool compares, beyond this issue, which updates the snapshot only. It is issue [#150](https://github.com/SynArch-NL/WebArchi/issues/150).

## Checked without findings

- The snapshot changes only `/health`'s tags: the contract check against HealthyData `ec84019` named that path alone.
- The generated types are unchanged (`pnpm generate:check`).
- The commit summary names the HealthyData commit of the tests.

## Archi

Nothing ported.

## Validation

This file only; `git diff --check` and Prettier.

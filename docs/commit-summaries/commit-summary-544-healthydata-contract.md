# Commit summary: the HealthyData contract snapshot follows HealthyData's complete response schemas (#544)

Closes #544.

## Scope

HealthyData's pull request [#269](https://github.com/SynArch-NL/HealthyData/pull/269) (its issue #130) completes its OpenAPI document:
- **Responses:** every operation declares its success response, and the error statuses it answers with one error payload, `ErrorResponseDto`.
- **New response schemas:** `GET /health`, `GET /validation/capabilities` and `POST /triples/transaction`.
- **Types the validation schemas lacked:** the result `code`, `appliedShapeIds`, the shape triples, the values of a subject graph, and `datatype` of a typed literal.
- **`limit`:** of the two collection responses, it becomes an `integer`.

Without this update, the smoke step "HealthyData's contract equals the snapshot of the generated client" fails against HealthyData `main` as soon as #269 merges.

The behaviour that reaches WebArchi:
- **The search default:** `POST /triples/subjects/search` now defaults `includeMetadata` to `true`. WebArchi sends the flag on every call (`apps/app-api/src/healthydata/client.ts`, `packages/semantic-install/src/healthydata.ts`), so nothing changes.
- **The commit:** a commit of `POST /triples/transaction` also returns `insertedTripleIds` and `stateHash`. The client still reads `deletedCount` and `insertedCount`.
- **A refused all-or-nothing batch:** it carries `index`. The client reads the message as before.

## Changes

- `packages/healthydata-client/openapi/healthydata.openapi.json`: rendered with `renderSnapshot` of `scripts/lib/healthydata-openapi.mjs` from the OpenAPI document of HealthyData's branch `feat/130-openapi-contract` at `9e6cd93`. Twelve schemas are added, 13 paths and 9 schemas change, and nothing is removed.
- `packages/healthydata-client/src/generated/`, by `pnpm generate:healthydata-client`: the types of the new schemas, and the error types of every operation, which the functions of `sdk.gen.ts` now carry instead of `unknown`.

## Archi

Nothing ported.

## Validation

- `pnpm check`: generation, types, lint, format, documents, dependency rules, unit tests (5,835 passed, 2 skipped, in 389 files) and performance tests (32 in 7 files).
- The readiness run against HealthyData's branch: see the pull request.
- Until HealthyData #269 merges, the smoke step of the contract fails on this branch against HealthyData `main`. After it merges, the step fails on every other branch until this pull request merges.

## Known limitations and follow-up

- Merge this right after HealthyData #269, and rerun the smoke run of this pull request first.

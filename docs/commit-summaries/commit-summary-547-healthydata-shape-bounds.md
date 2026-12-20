# Commit summary: the HealthyData contract snapshot follows the maximum length of the JSON shape's IRIs (#547)

Closes #547.

## Scope

HealthyData's pull request [#280](https://github.com/SynArch-NL/HealthyData/pull/280) (its issues #259 and #249) bounds the JSON shape of the legacy routes `/validation/subjects/...`:
- **The IRIs:** `id` and `targetClass` of `ShapeDefinitionDto`, and `path` and `class` of `ShapePropertyDefinitionDto`, get `maxLength: 2048`. A longer one answers `400`.
- **The `in` values:** the description of `in` names the most that HealthyData's setting `VALIDATION_SHAPE_MAX_IN_VALUES` takes, 12,000 (it was 50,000). The snapshot leaves descriptions out, so this changes nothing in it.

Without this update, the smoke step "HealthyData's contract equals the snapshot of the generated client" fails against HealthyData `main` as soon as #280 merges.

No behaviour reaches WebArchi: it does not call `/validation/subjects/*`. The clients (`apps/app-api/src/healthydata/client.ts`, `packages/semantic-install/src/healthydata.ts`), the in-memory HealthyData, the scripts, and the tests send no JSON shape, and no stack of WebArchi sets `VALIDATION_SHAPE_MAX_IN_VALUES`.

## Changes

- `packages/healthydata-client/openapi/healthydata.openapi.json`: rendered with `renderSnapshot` of `scripts/lib/healthydata-openapi.mjs` from the OpenAPI document of HealthyData's branch `fix/259-json-shape-bounds` at `f263102`. Two schemas change, `ShapeDefinitionDto` and `ShapePropertyDefinitionDto`, each with `maxLength` on its two IRIs; nothing is added or removed. The OpenAPI document of its head `370a1b4`, after the review fixes of #280, renders the same snapshot; there the setting takes at most 12,000, at `f263102` still 15,000.
- `packages/healthydata-client/src/generated/`: `pnpm generate:healthydata-client` changes nothing, as the generated types carry no `maxLength`.

## Archi

Nothing ported.

## Validation

- `pnpm check`: generation, types, lint, format, documents, dependency rules, unit tests (5,836 passed, 2 skipped, in 389 files) and performance tests (32 in 7 files).
- The readiness run against HealthyData's branch at `f263102`: 169 of 169 smoke steps passed, the contract step among them (13 paths).
- Until HealthyData #280 merges, the smoke step of the contract fails on this branch against HealthyData `main`. After it merges, the step fails on every other branch until this pull request merges.

## Known limitations and follow-up

- Merge this right after HealthyData #280, and rerun the smoke run of this pull request first.

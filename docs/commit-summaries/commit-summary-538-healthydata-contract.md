# Commit summary: the HealthyData contract snapshot follows HealthyData main again (#538)

Closes #538.

## Scope

The smoke step "HealthyData's contract equals the snapshot of the generated client" failed against HealthyData `main` with "changed schema CreateTripleDto", on every branch and on the daily run of `main`. HealthyData's pull request [#236](https://github.com/SynArch-NL/HealthyData/pull/236) (its ADR 0009: subjects and predicates are IRIs) gave the `subject` and the `predicate` of `CreateTripleDto` a description of their own. A property that references a schema and carries a description of its own is written as `allOf` with that one reference, so the shape of the two properties changed, while their schema did not. ADR 0009's refusal of a literal subject or predicate (`400`) is not in the schema, and WebArchi writes none.

## Changes

- `packages/healthydata-client/openapi/healthydata.openapi.json`: updated with `pnpm healthydata:contract:update` from the smoke stack running HealthyData `main` at `87137df`. `subject` and `predicate` of `CreateTripleDto` become `{ "allOf": [{ "$ref": "#/components/schemas/TripleComponentDto" }] }` instead of the reference itself; nothing else changes.
- The generated client (`pnpm generate:healthydata-client`) is unchanged byte for byte: an `allOf` with one reference is the same type. No client code needed a change.

## Archi

Nothing ported.

## Validation

- In one session on a clean smoke stack with HealthyData `main` at `87137df` (`pnpm stack:session`): `pnpm stack:test:up`, `pnpm healthydata:contract:update`, `pnpm generate:healthydata-client`, and `pnpm smoke:integration`: 169 of 169 steps, the contract step among them (13 paths); then `pnpm stack:test:down`. `pnpm test:gui` was not run: no GUI or app-api code changed.
- `pnpm check`: generation, types, lint, format, documents, dependency rules, unit tests (5,833 passed, 2 skipped, in 388 files) and performance tests (32 in 7 files).
- Own review: one reviewer (correctness; tests and documentation) and a second who tried to refute each finding. The snapshot equals what HealthyData `main` serves, rendered as WebArchi renders it, and the generator leaves `src/generated` unchanged. Fixed here: this summary (the placeholder of `pnpm check`, the sentence on what the two properties accept, its name and title, and the limitation below). Two findings outside this issue are reported to the user, not taken up here: `docs/testing.md` and `scripts/lib/healthydata-openapi.mjs` call HealthyData's prose Dutch, which is English; and the stand-in `packages/healthydata-client/testing/memory-healthydata.ts` and the storage limits of `docs/development-agreements.md` do not yet follow ADR 0009 (a literal subject or predicate, or an IRI outside the grammar, answers `400`).

## Known limitations and follow-up

- A description that HealthyData adds to another property that references a schema changes the snapshot in the same way without changing a type. Updating the snapshot is then the intended procedure (`docs/testing.md`); no change of the normalisation is planned.
- Pull request #537 (#536) merges `main` in after this, so that its smoke step passes.

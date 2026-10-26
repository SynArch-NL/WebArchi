# Commit summary: HealthyData's term-kind tables and language-tagged literals

## Scope

HealthyData stores each RDF term kind in a typed value table of its own since its ADR 0002 (pull request #42, branch `feat/term-kind-tables`, with #41 `feat/language-tags` on top of it, 2026-10-26): IRIs in `dtIri` (`dataTypeId` 14), `xsd:string` literals in `dtString` (11), literals of a datatype without a table of their own (`xsd:anyURI`) in `dtTypedLiteral` (15), and language-tagged literals (`rdf:langString`) in `dtLangString` (16). An IRI reads back as `dataType: "dtIri"`, no longer `dtString`; `rdfTermType`, `rdfDatatype` and `rdfTerm` are unchanged, and a language-tagged literal has the field `language`. HealthyData writes no annotation triples any more and migrates an existing database once when its idempotent schema is applied. This workset makes WebArchi follow that contract, on branch `feat/healthydata-term-kind-tables` from `main` at `eabffe6`.

## Changes

- `packages/healthydata-client/openapi/healthydata.openapi.json`, regenerated with `pnpm healthydata:contract:update` from a local HealthyData built at `feat/language-tags` (`2c83535`, which includes #42 at `e2286c4`): the `dataType` enum of `TripleValueResponseDto` gains `dtIri`, `dtTypedLiteral` and `dtLangString`; `TripleComponentDto`, `TripleValueResponseDto`, `ShapeAllowedValueDto`, `ShapeAllowedValueResponseDto` and `SubjectValidationGraphValueDto` gain the optional string `language`. Nothing is removed.
- `packages/healthydata-client/src/generated/healthydata-api.ts`, regenerated with `pnpm generate:healthydata-client`.
- `packages/semantic-install/test/fake-healthydata.ts` and `packages/semantic-install/test/healthydata.test.ts`: the test doubles answer `dtIri` for an IRI, as HealthyData does; a string literal stays `dtString`.
- `docs/development-agreements.md` (§3, the storage limits): language tags exist in HealthyData since ADR 0002, and `dataType` names the term kind's table; WebArchi keeps names as `xsd:string` and decides IRI or literal through `rdfTermType` and the RDF mapping.
- `docs/todo.md` and this summary.

No application code changes: `apps/app-api` reads without metadata and decides IRI or literal through the RDF mapping (`packages/model-rdf/src/object-kinds.ts`), and the installer through `rdfTermType` (`packages/semantic-install/src/healthydata.ts`). Neither reads `dataType` or `dataTypeId`, and nothing in WebArchi queries OneDB tables. The `valueList` ids that the app-api uses within a request are not kept across the migration. No Archi source was ported.

## Validation

**Against:** HealthyData `feat/language-tags` at `2c83535` (pull request #41, rebuilt on #42 at `e2286c4`), run locally with `TLS_MODE=off` and `AUTH_DISABLED=true` for the contract document only; WebArchi `eabffe6` (`main`) plus this change.

- `pnpm generate:check` (the generated client equals the snapshot; the exchange XSDs current), `pnpm typecheck`, `pnpm lint`, `pnpm format:check` and `pnpm depcruise` (596 modules, no violations): green. `pnpm test`: 194 test files, 2,358 tests passed, 2026-10-26.
- **Not run:** the smoke and GUI suites against those HealthyData branches (`WEBARCHI_HEALTHYDATA_REF=feat/language-tags`) and the performance tests; they need the smoke stack and the user's go-ahead, as the readiness runs for the authentication phases did. Until HealthyData merges, the smoke suite's contract step against a stack on HealthyData `main` reports a difference for this branch, by design.

## Known limitations and follow-up

- Merge the day HealthyData merges #42 and #41; before that, `pnpm healthydata:contract` on `main` passes and on this branch fails, after that the other way round.
- The preview applies HealthyData's schema on every start (`healthydata-schema`), so the one-time migration of its data (IRIs to `dtIri`) runs at the next `stack:preview:update`, with HealthyData `main` at or after #42. HealthyData verified the migration on a read-only copy of this preview's database: every triple reads back the same; a dataset fingerprint before and after the update remains the agreed check. No reset.
- Writing language-tagged literals for names and documentation is a separate decision (`docs/development-agreements.md` §3).

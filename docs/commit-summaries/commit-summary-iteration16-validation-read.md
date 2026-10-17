# Commit summary: iteration 16, the validation read

## Scope

Workset 3 of iteration 16 (the validator): the validation read of the app-api, which reads a whole stored model as the export does and answers the issues of the checks of `core` (workset 2), with the relationship rules installed in OneDB. No GUI and no stored data change.

## Main changes

- **`GET /api/models/:modelId/validation?checks=`** (`apps/app-api/src/routes/models.ts`, next to the export):
  - runs the asked checks, a repeated parameter (`checks=nesting&checks=viewpoint`), or all eight when it is left out, always in Archi's order; an unknown check answers `400` `InvalidRequest` by the schema;
  - answers the checks that ran, when it validated (`validatedAt`), the model's last change (`lastChange`, when it has one), and the issues: the errors, then the warnings, then the advice, each with its check, level, object, and the facts of its texts;
  - `404` `ModelNotFound`, `500` `StoredModelInvalid`, `503` `StorageUnavailable`, and `503` `MetamodelUnavailable` when the installed rules are not loaded.
- **`apps/app-api/src/models/catalog.ts`:** `validate(id, checks)`; the read of a stored model and its mapping back are shared with the export (`readStored`), which now keeps the model's last change from the stored triples; the catalog takes the installed rules (`rules`, wired in `server.ts` as the editor's) and a clock for tests.
- **`apps/app-api/src/models/read-contract.ts`:** `ValidationQuery`, `ValidationCheck`, `IssueObject`, `ValidationIssue`, and `ValidationResponse`; the OpenAPI snapshot and the client types are regenerated (`pnpm generate:app-api-client`).
- **ADR-0011:** the route with its call bound (the model's own triples twice and one call per page of its subjects), the section "The validation reads the whole model, on demand" on why this one read route reads a whole model, and `MetamodelUnavailable` among the errors.
- **Tests:**
  - `apps/app-api/test/validation.test.ts`: the issues of Archisurance equal those of `validateModel` on the file; the asked checks in their order; the installed rules (an empty matrix makes all 176 relationships illegal); `503` without rules; the last change after a rename; no writes, and the calls of `Server-Timing` within the bound; `404` and `400` paths;
  - the route list of `health.test.ts`, and the catalog stubs of three route tests;
  - **the read smoke** (`tests/integration/read-smoke.mjs`): the validation of the demo model and of the imported kitchen sink equals `validateModel` of their files, within the call bound.
- **Measurements:** `tests/integration/measure-validation.mjs` (`pnpm measure:validation`) and [measurements/iteration16-validation.md](../measurements/iteration16-validation.md): Archisurance validates in 0.20 to 0.50 s (median 0.23 s), and the large model of 197,051 triples in 4.2 to 5.2 s (median 4.4 s), as long as its export, in 3 and 27 HealthyData calls.
- **`docs/testing.md`:** the read smoke step and the measurement.

## Archi source files

Nothing is ported in this workset; the checks are those of workset 2.

## Deviations from Archi

- Archi validates the model in memory, in the desktop application; WebArchi validates it in the app-api, which reads it whole, since the web holds no truth of its own about rules (`AGENTS.md`).

## Validation

- **`pnpm check`:** passed: 2007 tests in 165 files and the 7 performance budgets.
- **Smoke tests:** `pnpm smoke:integration` on a clean smoke stack: 91 of 91 steps passed, the validation of the demo model (72 issues in 3 calls, 143 ms) and of the kitchen sink (2 issues in 3 calls) among them.
- **Measurements:** `pnpm measure:validation` on a clean smoke stack, as above.
- **Preview:** not updated in this workset; the panel that uses the route follows in workset 4, after which the preview is rolled out.
- **HealthyData:** `main` `a7c0f3a`; `pnpm healthydata:check` passed for the preview and the smoke stack.

## Known limitations and follow-up

- The panel (workset 4) asks for the validation when the user validates.
- A model at the capacity budget takes about 4.4 s; a faster read of a whole model is not needed while the hard limit holds.

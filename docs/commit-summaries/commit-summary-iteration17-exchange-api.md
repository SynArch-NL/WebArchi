# Commit summary: iteration 17, the exchange routes

## Scope

Workset 3 of iteration 17 (exchange): the Open Group Exchange Format at the routes of the app-api, on the package of workset 2. The GUI follows in workset 4.

## Main changes

- **The import** (`POST /api/models/import`, `apps/app-api/src/models/import.ts`): the file's format is recognised by its content (`importFormatOf`: an archive is an `.archimate` file, XML whose root is the exchange format's `model` is an exchange file, everything else is read as `.archimate`), or named with `format=archimate|exchange`. An exchange file is validated against the XSDs of the format first, as Archi's import always does; a file that fails is refused with `400` `InvalidFile` and its problems as `SchemaViolation` issues with their lines (at most 100). A valid file that Archi's reader refuses answers `400` `InvalidFile` with Archi's message as an `ExchangeError` issue ("No Elements found", …). The model then passes Archi's model checker, or is refused with `ModelCheckFailed`, and is stored as an `.archimate` import is, with the file name as its source. The texts in English are taken where a file has several languages, where Archi takes its locale's.
- **The export** (`GET /api/models/:modelId/export`, `apps/app-api/src/models/catalog.ts`): with `format=exchange` the stored model is written as Archi's exporter writes it, with the options of Archi's dialog as query parameters: `organizations` (on by default, as in Archi's dialog), `language`, `validate` (on by default, as "Validate after export"), and the 15 Dublin Core terms as `dc.title`, `dc.creator`, and so on. The file is validated before it is answered; one that fails answers `422` `ExportInvalid` with the problems, as an export from Archi then fails ("Error Exporting"). The file is `application/xml`, named after the model (`<model>.xml`, or `exported.xml`, as Archi's dialog proposes). Without `format`, the export is the `.archimate` file as before; a model imported from `x.xml` exports as `x.archimate`.
- **The validator** (`packages/exchange/src/exchange/validate.ts`) runs on `libxml2-wasm` instead of `xmllint-wasm`: it compiles the schema once and keeps it, so the validation of Archisurance takes about 0.04 s instead of 0.27 s, which put the export above its budget. It is synchronous now.
- **The contract:** `ModelImportQuery.format`, `ModelExportQuery`, and `ModelExportErrorResponse` (`apps/app-api/src/models/contract.ts`); the OpenAPI snapshot and the generated client are regenerated.
- **The image:** the app-api's Dockerfile copies `packages/exchange`.
- **The smoke suite** (`tests/integration/smoke-suite.mjs`): the exchange export of the demo model, its import and a second round trip that changes nothing, and the refusal of a file that fails the XSDs.
- **A measurement** (`tests/integration/measure-exchange.mjs`, `pnpm measure:exchange`) and its report ([measurements/iteration17-exchange.md](../measurements/iteration17-exchange.md)).
- **Documentation:** ADR-0011 (the export writes other formats from the same read; `ExportInvalid`), `docs/testing.md` (the smoke steps and the measurement), `docs/technology-choices.md` (`libxml2-wasm`).

## Deviations from Archi

- **An export that fails the XSDs answers no file** (`422`), where Archi has written the file before it validates and shows the error; `validate=false` gives the file, as Archi's option "Validate after export" off does.
- **The language of an import** is English, where Archi takes the language of its locale.
- **Archi's option to copy the XSD files** next to the file has no counterpart.

## Validation

- **Tests:** `apps/app-api/test/exchange-routes.test.ts` (12 tests): the recognition of formats; the import of an exchange file as Archi reads it, with its provenance; Archi's `Sample1.xml`; the refusal of a file that fails the XSDs, of a valid file that Archi's reader refuses, of an `.archimate` file named as exchange, and of an unknown format; the export with Archi's options, the refusal of a language that is no code, `422` with the problems for a model with default sizes (-1), which the XSD refuses, and the file with `validate=false`; the `.archimate` name of a model imported from an exchange file. The tests of `packages/exchange` pass with the new validator.
- **`pnpm check`:** passed, 2077 tests in 172 files and the 10 performance tests.
- **Smoke suite** on a clean smoke stack with HealthyData `main` `a7c0f3a` (`pnpm healthydata:check`): 94 of 94 steps passed, the three new ones included (the demo model's exchange export in 0.20 s).
- **Measurements** on the same stack: the exchange export of Archisurance 0.23 s (median, budget 0.5 s), of the large model 5.7 s (10 s); the import of Archisurance's exchange file 2.9 s (5 s).
- **Preview:** updated after the commit (`pnpm stack:preview:update`), as the app-api changed.

## Known limitations and follow-up

- The validation blocks the app-api's event loop for up to about 1.3 s at the capacity budget; a worker thread can take it over should that matter with more users.
- The GUI follows in workset 4.

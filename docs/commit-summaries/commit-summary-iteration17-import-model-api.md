# Commit summary: iteration 17, the model import route

## Scope

Workset 6 of iteration 17 (exchange): the import of an `.archimate` file into a stored model, on the importer of workset 5, as an operation of the app-api (ADR-0014) with its own route. The dialogs follow in workset 7.

## Main changes

- **Two new operations** in the closed union (`apps/app-api/src/models/operations-contract.ts`, `model-import.ts`):
  - **`importModel`** (`file` base64, `update`, `updateAll`): reads the stored model whole, as the export does, imports the file into it with `importModel` of `core`, checks the result with Archi's model checker, and writes the difference of the triples of the mapping in one transaction, with the model's last change; the answer carries Archi's status log (`importLog`). A file that is no model answers 400 `InvalidFile`, what Archi's importer refuses 400 `ImportConflict` (with the code of `ModelImportConflict`), and a result with problems of the checker 400 `ModelCheckFailed`, all with the problems as `issues`, and nothing changes.
  - **`replaceModel`** (`expected`, `model`, `images.add`, `images.remove`): sets the whole content of the model, as the inverse of `importModel` and of itself. It expects the version of the whole content, a hash of all triples of the mapping (`contentVersion`), so that an undo meets every change of another session in between (409 `ConflictingChange`).
  - The images the model had stay, used or not; the new ones that the result uses are added, and the inverse takes them away.
- **The route** `POST /api/models/:modelId/import?update=&updateAll=&dryRun=` takes the file as `application/octet-stream` and applies `importModel`; `updateAll` implies `update`; a dry run gives the status log without writing. `OperationErrorResponse` gets `issues`.
- **`core`:** the connections of a rebuilt view keep the source's order, also in the lists of connections that end at an object, so that an import of a model into itself with update changes nothing (a deviation from Archi, whose order comes from a hash table).
- **Tests:** `apps/app-api/test/import-into-model.test.ts` (7 tests) and the round trip of every operation type (`round-trip.test.ts`) with `importModel` and its inverse `replaceModel`.
- **The operations smoke** (`tests/integration/operations-smoke.mjs`): Archi's importer test model into the imported Archisurance, a dry run with its log, the import, an export that Archi's checker accepts, and the undo, after which the model exports as before.
- **The measurement** (`tests/integration/measure-exchange.mjs`): Archisurance into an empty model and into itself with update.
- **Documentation:** ADR-0014 (the two operations and their errors), `docs/testing.md`, [measurements/iteration17-exchange.md](../measurements/iteration17-exchange.md); OpenAPI and the generated client.

## Deviations from Archi

- **A result that Archi's model checker refuses is refused,** where Archi applies the import and shows "Error in model" for the user to undo.
- **The undo is the whole previous content,** where Archi undoes its compound command: an undo after an edit of another session is refused, not merged.

## Validation

- **Tests:** the import of Archi's test model with its log of seven lines, its undo to the earlier export and its redo; the dry run, which writes nothing; a model imported into itself (no change without update, nor with update; its name with `updateAll`); a result with duplicate IDs refused with `ModelCheckFailed`; a class mismatch refused with `ImportConflict`; a file that is no model, another media type, an empty body, and an unknown model; a `replaceModel` after another edit, 409.
- **`pnpm check`:** passed, 2105 tests in 176 files and the 10 performance tests.
- **Smoke suite** on a clean smoke stack with HealthyData `main` `a7c0f3a`: 95 of 95 steps passed, the new one included (the import in 0.62 s).
- **Measurement** on a clean smoke stack: Archisurance into an empty model 6.16 s (median), above the import budget of 5 s; into itself with update 0.21 s. The time is HealthyData's transaction of about 7,000 new triples, a dry run and a commit with the validation of each, as for the other large writes that the user accepted; it waits for the user's decision (`docs/todo.md`).
- **Preview:** updated after the commit.

## Known limitations and follow-up

- The dialogs of the import and its status log follow in workset 7; the CSV import (workset 9) uses the same path.

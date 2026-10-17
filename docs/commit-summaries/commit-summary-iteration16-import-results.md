# Commit summary: iteration 16, the results of the import's checks

## Scope

Workset 6 of iteration 16 (the validator): the results of the checks that an import runs (Archi's model checker and the reading of the file), shown as Archi shows them. A refused import shows "Error in model"; an accepted import with warnings shows them before its model opens.

## GUI slice (development agreements §11)

1. **Screen intent:** a modeller who imports a file learns why it is refused, in Archi's words, or what was changed or left out while it was read, before working with it. Reference: `showErrorDialog` of `model/ModelChecker` (com.archimatetool.editor), and Archi's dialogs when it opens a model of a later version or with unknown features (`ModelCompatibility`, `EditorModelManager`).
2. **Information architecture:** the library's import, as before; after a refusal by the model checker, a modal "Error in model" with "There was an error in model: <name>" and the problems sorted, closed with OK; the status line keeps the reason. A file that is no model keeps its list of problems in the status line. An accepted import with warnings shows "Imported with warnings" with the warnings, and Open Model opens the workbench; without warnings the model opens at once, as before.
3. **Contract matrix:** `POST /api/models/import`: `400` `ModelCheckFailed` now answers the model's name (`model`) with its problems; `201` answers the warnings, as before. No new route.
4. **App-api slice:** the model's name on the refusal (`import.ts`, `contract.ts`, `routes/models.ts`), with its test in `models.test.ts`; the OpenAPI snapshot and the client types regenerated.
5. **Mock/fixture slice:** MSW answers of a refusal, a file that is no model, and an accepted import with a warning, in `library.test.tsx`.
6. **GUI slice:** `library/ImportReport.tsx` (`ModelErrorDialog`, `ImportWarningsDialog`) and `ModelLibrary.tsx`; `ConfirmDialog` takes `single` for a message with one answer.
7. **Validation and commit summary:** below.

## Main changes

- **The app-api:** `ModelImportError.model` and the `model` of `ModelImportErrorResponse` for `ModelCheckFailed`.
- **The web:** the two dialogs; `ImportError.model`; the problems of a refusal by the model checker show in its dialog only, those of an unreadable file in the status line as before; the texts `library.modelError` and `library.importWarnings`.
- **Tests:** `apps/app-api/test/models.test.ts` (the model's name of the edge-case fixture); `apps/web/test/library.test.tsx` (Error in model with the problems sorted, a file that is no model, the warnings before the model opens); `tests/gui/specs/import-results.spec.ts` (the edge-case fixture of Archi 5.5 refused with its name, nothing stored; a model of version 99.0.0 imported with its warning, then opened and deleted).
- **`THIRD_PARTY_NOTICES.md`:** the rebuilt error dialog.

## Archi source files

Archi's own code (MIT): `com.archimatetool.editor/src/com/archimatetool/editor/model/ModelChecker.java` (`showErrorDialog`) and `ModelChecker_0` and `_1` of its `messages.properties`. Rebuilt in React, nothing ported.

## Deviations from Archi

- The import keeps refusing a model that the model checker rejects, as Archi would not save it; Archi opens such a file and refuses to save it.
- The warnings of the file are shown once, before the model opens, in one dialog; Archi asks before it opens a model of a later version and reports unknown features while it opens.

## Validation

- **`pnpm check`:** passed: 2026 tests in 166 files and the 7 performance budgets.
- **GUI:** `import-results.spec.ts` and `library.spec.ts` passed on a rebuilt smoke stack.
- **Smoke tests:** the step "app-api refuses a model that Archi's model checker refuses" checks the code and the problems, which stay; the full run follows in the acceptance.
- **Preview:** rolled out after this workset.
- **HealthyData:** `main` `a7c0f3a`.

## Known limitations and follow-up

- The problems of the model checker in a stored model (the export answers `StoredModelInvalid`) are not shown in the panel; the import keeps such models out.

# Commit summary: iteration 9, models

## Scope

Workset 13 of iteration 9 (the model edits API), on the branch `iteration09`.

- **Creating a model** (`POST /api/models`), as Archi creates one:
  - the given name, or "(new model)";
  - the nine top-level folders in Archi's order, with their labels;
  - one view, "Default View", in the Views folder.

  The model is stored as an import stores it, with its provenance but without a source.
- **Deleting a model** (`DELETE /api/models/:modelId`) with everything it holds, in one transaction.
- **The smoke suite deletes the models it stores** in its last steps.

## Archi sources

Archi's own code, MIT; only behaviour is taken over.

- **`editor/model/impl/EditorModelManager.createNewModel`:** the name `EditorModelManager_0` "(new model)", `setDefaults`, and one `ArchimateDiagramModel` named `EditorModelManager_1` "Default View" in the Views folder.
- **`model/impl/ArchimateModel.setDefaults` and `addDefaultFolders`:** the nine top-level folders, in their order, named with the labels of `FolderType`. This was ported to `packages/core/src/model.ts` (`addDefaultFolders`) in an earlier iteration and is reused here.

## Deviations

- **Archi's new model has no file until it is saved;** WebArchi stores it at once.
- **Archi closes a model and leaves its file;** deleting a stored model has no counterpart and no inverse, as closing a model in Archi cannot be undone.
- **The routes are model routes, not operations.** The operations route edits a stored model and answers an inverse; creating and deleting a model do neither. This follows the import route (`POST /api/models/import`).

## Main changes

**`apps/app-api/src/models/import.ts`:**

- the store of an import (the mapping, the provenance, and the write all or nothing) is now a shared function;
- `createModel` builds the new model in memory with core's `createObject` and `addDefaultFolders`, and stores it through that function;
- a name that XML 1.0 cannot hold is answered with 400 `InvalidValue`.

**`apps/app-api/src/models/operations.ts`:** `deleteModel` deletes the model's own triples and every subject that names the model with `mdl:model` (ADR-0007), in one transaction. When another write comes in between, the store reads and builds the delete again.

**`apps/app-api/src/models/xml-text.ts` (new):** the check of XML 1.0 characters, now shared by the editor and the importer.

**The routes:**

- `POST /api/models` (`ModelCreateRequest`), answering 201 with the summary of the new model and its location;
- `DELETE /api/models/:modelId`, answering 204, or 404 `ModelNotFound`, or 503 `WritesDisabled` without a mutation token.

**The generated client:** regenerated.

**`docs/testing.md`:**

- the operations smoke lists every step of iteration 9;
- new rows for the new model and the cleanup;
- the suite no longer keeps its models.

## Tests

**`apps/app-api/test/model-lifecycle.test.ts` (new):**

- a new model has the nine top-level folders in Archi's order with their labels, and "Default View"; it is listed, without a source;
- a given name is used, and a name with a control character is refused with 400 `InvalidValue`;
- a new model takes operations, and exports as a file without problems for Archi's model checker;
- a delete leaves no triple of the model or about it, and leaves another model as it was;
- 404 for a model that is not stored, also for a second delete;
- 503 `WritesDisabled` without a mutation token.

**The test helpers:**

- `memory-healthydata.ts` serves `POST /triples/batch` and `GET /validation/capabilities`;
- `operations-app.ts` has a real importer;
- the other app tests use the shared `UNUSED_IMPORTER`.

**`tests/integration/smoke-suite.mjs`:**

- a new model has nine top-level folders and "Default View", exports as a file that Archi's checker accepts, and is deleted;
- the last steps delete every model that the suite stored (15) and audit the dataset again.

## Validation

- **`pnpm check`:** passed with 1142 tests and the 6 performance budgets.
- **Integration smoke:** 62/62 steps on a smoke stack rebuilt from clean:
  - the new model took 350 ms;
  - the slowest of the 15 deletes took 3608 ms;
  - the audit after the deletes is valid.
- **Preview:** updated with `pnpm stack:preview:update`; install profile `demo` and its data kept. It holds the demo model only.
- **HealthyData:** `main` `a323979`.

## Known limitations and follow-up

- **A model is deleted in one transaction.** For a model near the capacity budget, that transaction can grow to the size of HealthyData's request limit (413 `RequestTooLarge`). Workset 14 measures the mutation budget with a large delete.
- **The web app has no create or delete yet;** that is iteration 10.

# Commit summary: iteration 10, new and delete in the model library

## Scope

Workset 11 of iteration 10, on the branch `iteration10`: the model library creates an empty model and deletes a model, with the routes of iteration 9 (`POST /api/models`, `DELETE /api/models/:modelId`), which had no GUI yet.

## GUI slice

- **Screen intent:** the modeller starts a new model from the library and names it in its workbench at once, as in Archi; and removes a model they no longer need, after a question.
- **Contract matrix:** `POST /api/models` without a name ("(new model)", Archi's folders, and "Default View"); `DELETE /api/models/:modelId` (204, or the app-api's error).

## Archi sources

Archi's own code (MIT), whose behaviour is rebuilt:

- `actions/NewArchimateModelAction` and `EditorModelManager.createNewModel`: "Empty Model" creates the model with its default view, opens that view, and renames the model in the tree at once.
- Archi has no delete of a model: it closes models and leaves their files. Closing is not undoable, and neither is the delete of the library, so it asks first.

## Main changes

**`apps/web/src/library/ModelLibrary.tsx`:**

- "New Empty Model" beside the import creates a model and opens its workbench;
- each model has a Delete beside Open and Export, with a question ("Delete Model", "This cannot be undone.");
- the state and the failures of both show where the import shows its own;
- the title row wraps on a narrow screen.

**`apps/web/src/library/newModel.ts` (new):** the mark of a model just created, for the workbench that opens it next, held once.

**`apps/web/src/workbench/tree/ModelTree.tsx` and `TreeRows.tsx`:** the workbench of a model just created opens its first view (the Default View) behind the tree, and renames the model in the tree once its row is there (`initialRename`).

**`apps/web/src/api/queries.ts`:** `useCreateModel` and `useDeleteModel`; a deleted model's reads leave the cache and the library reads its list again.

**Tests:**

- `apps/web/test/library.test.tsx`: a new model opens its workbench with the mark; a delete after Yes, none after No; the reason of a refused delete.
- `apps/web/test/create.test.tsx`: the workbench of a new model opens its Default View behind the tree and renames the model, once.
- `tests/gui/specs/library.spec.ts`:
  - a model created, renamed in its workbench with its Default View open, and deleted from the library after the question; a model left behind by a failure is deleted afterwards;
  - the import test deletes the kitchen sink that it imports. Since iteration 7 every GUI run left a copy on the smoke stack; the writes were slow with ten of them there and fast again without (see Validation).

**`docs/testing.md`:** the GUI tests of the selection, editing, and the library, and that every model a test imports or creates is deleted again.

## Deviations from Archi

- **Delete a model:** Archi closes models; WebArchi stores them centrally, so the library deletes them, after a question and without undo.

## Validation

- **Generation, typecheck, lint, formatting, and architecture:** passed.
- **Unit tests:** 1264 tests in 111 files passed with two workers (other sessions share the machine); performance tests 6 of 6.
- **GUI tests:** the first run passed 31 of 33. The create flow ran past its 60 s and the Properties flow waited longer than 10 s for a value: the operations took 2.3 to 6.4 s instead of about 0.6 s. The smoke stack held ten copies of the kitchen sink, one from every GUI run of the day, because the import test of the library never deleted its model. With that test deleting its import and the ten copies deleted, all 33 passed (4.1 minutes instead of 5.9), and the stack held the demo model only afterwards.
- **Integration smoke:** not run: no app-api, contract, or semantic change. The routes of the library have their smoke steps since iteration 9.
- **Preview:** updated with `pnpm stack:preview:update`, install profile `demo` and its data kept.
- **HealthyData:** `main` `119a9b2`.

## Known limitations and follow-up

- Who may delete a model comes with users and permissions (iteration 20).

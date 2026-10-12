# Commit summary: iteration 10, the editing foundation of the web app

## Scope

Workset 3 of iteration 10, on the branch `iteration10`: what every editing screen of the iteration builds on.

- **The operations client** over the generated contract, with the app-api's reasons.
- **A command stack per model:** undo and redo by the inverse that every answer carries (ADR-0014), under Archi's command labels.
- **Reading again after an edit:** the read models of the model and the folders of the model tree.
- **Undo and Redo in the workbench header,** with Ctrl+Z, Ctrl+Y, and Ctrl+Shift+Z outside text fields.
- **Messages** for an edit, undo, or redo that was not made.
- **Recorded operation answers** in the web fixtures.

No screen edits yet; the worksets after this one add the edits of the tree and the properties.

## Archi sources

Archi's own code (MIT), whose behaviour is rebuilt:

- `model/impl/EditorModelManager.createNewCommandStack`: one command stack per model, which the model tree, the properties, and the views share.
- `views/AbstractModelView` and the Edit menu's retargeted Undo and Redo: they name the command they apply ("Undo Rename"), from the command's label.
- `propertysections/AbstractArchiPropertySection.TextControlGlobalActionDisablementListener`: inside a text field, Undo and Redo act on the text.
- `EObjectFeatureCommand.canExecute`: an unchanged value makes no command.
- `preferences/PreferenceInitializer`: Archi sets no limit on the stack.

GEF's `CommandStack`, `UndoAction`, and `RedoAction` are EPL; only their behaviour is described, no code is used.

## Main changes

**`apps/web/src/editing/commandStack.ts` (new):** a framework-free command stack.

- `run(label, operation)` keeps an edit that changed something, with the inverse from the answer, and empties the redo history.
- `undo` and `redo` send the kept inverse and keep the inverse of their own answer, so that they alternate without limit.
- Edits, undos, and redos of one stack run one after another, in the order they come, so that an undo right after an edit applies to that edit.
- **Deviation from Archi:** an undo or redo that the app-api refuses leaves the history (`HistoryStepFailed`), because the state it would restore no longer fits. Archi's single user never meets that.

**`apps/web/src/editing/operations.ts` (new):**

- `applyOperation` posts to the operations route, and throws `OperationFailure` with the code and the conflicts of a refusal; a body that is not the app-api's, such as a proxy's page, still gives its status.
- `readVersions` reads the versions of a selection (workset 2) in reads of at most 100 IDs and at most 6000 characters of query, in parallel, for the edits of the tree that follow.

**`apps/web/src/editing/EditingContext.tsx` (new):** the editing of the open model.

- The `WorkbenchProvider` holds it, one per model, so that every panel edits through the same stack. The history lives while the model's workbench is open in the browser tab.
- After an edit that changed the model, and after a refusal that says it is not as it was read (`404`, `409`), every read of the model and the library's list are marked stale, so that what shows them reads them again; images stay. A `revision` tells what holds reads of its own, the model tree, to read again.
- A refused edit becomes a notice: a conflict says that what it changes was changed since it was read, perhaps by someone else, and that the model has been read again; another refusal gives the app-api's reason.
- `useUndoKeys`: Ctrl+Z undoes; Ctrl+Y and Ctrl+Shift+Z redo; nothing inside a text input, text area, or editable element.

**`apps/web/src/editing/EditingControls.tsx` (new):** "Undo Rename" and "Redo Rename" in the header, disabled without history, with their keys in the title; a busy note while an edit runs; the notices below the header, each dismissable.

**`apps/web/src/workbench/tree/ModelTree.tsx`:** after an edit, every folder read so far is read again: an open one at once, keeping its rows until the new answer is there; a closed one when it opens again.

**`apps/web/src/i18n/en.ts`:** the texts of editing and Archi's command labels per operation type.

**`packages/app-api-client`:** the types `Operation`, `OperationRequest`, `OperationResult`, `OperationErrorResponse`, `OperationConflict`, and `DeleteImpact`.

**`scripts/record-web-fixtures.mjs`:** also records the answers of operations into `apps/web/test/fixtures/operations.ts`, on a copy of Archisurance that it imports and deletes afterwards, never on the demo model. The fixture of the demo model came out unchanged.

**Tests:**

- `apps/web/test/commandStack.test.ts` (new):
  - undo and redo, an unchanged edit, a refused edit, a refused undo, and edits in order;
  - a property-based test: 300 random sequences of edits, undos, redos, and changes by someone else against a store with a version per key, as the app-api versions objects by their content. The history always matches what was applied; a refusal only happens after a change by someone else; without one, undoing everything restores the start.
  - Its first run found an error in the test's own store, which counted versions instead of hashing content, as the app-api does. The store was corrected; the stack was right.
- `apps/web/test/editing.test.tsx` (new), on the recorded answers:
  - an edit sends the version that the read model answered; Undo and Redo send the inverses;
  - the notices of a conflict, a rule, and a refused undo;
  - the keys, also inside a text field;
  - the model and an open folder of the tree are read again after an edit;
  - the batches of `readVersions`.
- `apps/web/test/workbench.test.tsx`: the header has Undo and Redo, disabled.
- `tests/gui/specs/tree.spec.ts`: Undo and Redo on the smoke stack, and the keys without history.

**Docs:** `docs/testing.md` describes the recorded operation answers and the property-based test of the stack; `docs/todo.md` has workset 3 done.

## Validation

- **`pnpm check`:** passed: generation, typecheck, lint, formatting, architecture, 1193 unit tests in 100 files, and the 6 performance budgets.
- **HealthyData followed `main`:** at the user's request, the stacks moved from `a323979` to `119a9b2` (HealthyData#29, seed fixtures without an `ON CONFLICT` target for the exclusion constraints). The smoke stack was rebuilt from clean on it.
- **Integration smoke:** 73/73 steps on `119a9b2`. Not affected by this workset (no app-api change); run because HealthyData changed.
- **GUI tests:** 23 of 23 on the smoke stack (`pnpm test:gui`), with the Chromium of Playwright's cache (`WEBARCHI_CHROMIUM`, `chromium-1179`), because the browser of the installed Playwright is not downloaded on this machine. The new check first failed on an empty live region of dockview, which has the role `alert`; it now looks for the region of the messages.
- **Preview:** updated with `pnpm stack:preview:update`, install profile `demo` and its data kept, on HealthyData `119a9b2`.

## Known limitations and follow-up

- The edits of the tree and the properties follow in worksets 4 to 10; this workset has no screen that edits.
- Every edit reads the model's open views again, whole. Finer reading follows when the diagram edits of iteration 11 need it.

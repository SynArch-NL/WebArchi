# Commit summary: iteration 10, creating in the model tree

## Scope

Workset 6 of iteration 10, on the branch `iteration10`: Archi's New ▸ in the context menu of the model tree. Its GUI flows found two defects, fixed here:

- **the first edit of a newly imported model took about 6 s** (the app-api);
- **a folder of the tree could fail with `CancelledError`** when a panel read the same folder again after an edit (the web app).

## GUI slice

- **Screen intent:** the modeller adds a folder, an element of the layer or of one of its specializations, or a view, where they work in the tree, and names it at once.
- **Contract matrix:**
  - `createFolder`, `createElement` (with `profile` since workset 2), and `createView` of iteration 9;
  - the client's Archi ID (`createArchiId` of `core`), so that a redo creates the same object (ADR-0014);
  - the version of the new object from the answer, for the rename that follows.

## Archi sources

Archi's own code (MIT), whose behaviour is rebuilt:

- `views/tree/actions/TreeModelViewActionFactory.getNewObjectActions` and `NewMenuContributionItem`:
  - the folder of the first selected item, or the folder of a selected concept or view; no New ▸ for the model;
  - "Folder", then per top-level folder the classes of `ArchimateModelUtils` (`ELEMENT_CATEGORIES` of `core`): technology and physical, and other and the junction, separated;
  - the views ("ArchiMate View", "Sketch View") in the Views folder; nothing more in Relations;
  - the specializations of the layer's classes, sorted by name (`createSpecializationActions`), when the model has any.
- `views/tree/commands/NewElementCommand`, `NewFolderCommand`, and `NewDiagramCommand`:
  - the new object is selected and renamed in place, and a new view opens without being activated;
  - redo selects it again and opens the view again;
  - undo closes the view's editor and selects the folder when nothing stays selected;
  - the labels "New Element", "New Folder", "New ArchiMate View", and "New Sketch".

## Main changes

**`apps/web/src/workbench/tree/treeMenu.ts`:** `newEntries` builds New ▸ for a folder of a top-level folder type with the model's specializations; `treeMenu` puts it first, as a submenu.

**`apps/web/src/workbench/tree/create.ts` (new):**

- creates with the client's Archi ID, under Archi's label;
- shows the new object in the tree (`reveal`) and opens a new view behind the active tab;
- renames it in place with the version from the answer, without reading it again;
- redo shows it again; undo closes a view's tab.

**`apps/web/src/workbench/tree/TreeRows.tsx` and `ModelTree.tsx`:**

- the folder of New ▸ from the selection;
- a new object is renamed once its row is there;
- after an edit, a selected item that its open folder no longer holds leaves the selection, and the folder is selected when nothing stays (`prune`).

**`apps/web/src/editing/commandStack.ts`:** a command can carry what the screen does after its undo and redo (`CommandHooks`); a failing hook does not take back the step.

**`apps/web/src/workbench/WorkbenchContext.tsx` and `Workbench.tsx`:** `openView` can open a view behind the active tab (`inactive`); `closeViews` closes the tabs of views.

**The fix of the first edit (`apps/app-api/src/models/operations.ts`):**

- **The defect:** a model without a last change, just imported or installed, offers no last change to replace. Its first write therefore replaced the model's class triple as the lock that ADR-0014 needs (iteration 9, review fixes). Every resource of the model refers to it with `sh:class mdl:Model` (`shape:ModelResource-model`), so HealthyData validated the whole model again: about 3 s for Archisurance at the dry run and again at the commit. The GUI flow's first rename took about 6 s and broke its 10 s budget for the tree to show it.
- **The fix:** the write replaces the model's Archi ID triple, unchanged, which no other shape depends on; only a model without an Archi ID still replaces its class.
- **Where else:** every operation writes its last change through the same function, the compound included. The import and the creation of a model write the model whole, without a lock. No other write replaces a class triple: a triple that stays keeps its ID (`tripleChange`).
- **Measured:** the first rename after an import took 5.97 to 6.24 s before, and 0.55 to 0.62 s after, like every later edit ([measurements/iteration09-mutations.md](../measurements/iteration09-mutations.md), "Correction").

**The fix of cancelled reads (`apps/web/src/api/queries.ts`):**

- **The defect:** the model tree reads its folders outside a component (`client.query`). After an edit, a panel that shows the same folder refetches it, and TanStack Query cancels the read under way. The tree then showed "could not be read: CancelledError" for the folder.
- **The fix:** `uncancelled` reads again a read that a newer read of the same query cancelled, up to three times.
- **Where else:** all four reads outside a component use it: the model, the folders, and the tree path in the web app, and the model's version that an edit expects.

**`scripts/record-web-fixtures.mjs`:** records the answers to a create and its undo too; the fixtures of operations were recorded again (new versions and times of the copy).

**Tests:**

- `apps/web/test/create.test.tsx` (new):
  - New ▸ per top-level folder, with the specializations in their groups;
  - an element in the folder of a selected concept, with the client's ID, selected and renamed in place, and its undo selecting the folder;
  - a view opened behind the active tab;
  - no New ▸ for the model.
- `apps/web/test/queries.test.ts` (new): a cancelled read is read again, three times at most; another failure passes at once.
- `apps/app-api/test/operations.test.ts`: the first edit of a model replaces its Archi ID and keeps its class triple; the next edit leaves both.
- The menus of `treeSelection.test.tsx` and `tests/gui/specs/selection.spec.ts` start with New ▸.
- The tree tests of the web app have a timeout of 20 s, as they took close to 5 s under the load of the full run.
- `tests/gui/specs/editing.spec.ts`, on a copy of Archisurance:
  - an element from New ▸, renamed in place, the undo of the rename and of the create (with the folder selected), and the redo;
  - a view from New ▸, opened in a tab, and its undo, which closes the tab.

## Validation

- **`pnpm check`:** passed: generation, typecheck, lint, formatting, architecture, 1222 unit tests in 105 files, and the 6 performance budgets.
- **Integration smoke:** 73/73 steps on the smoke stack with this app-api. The first rename of the imported Archisurance took 854 ms (8,245 ms in workset 2), and the first edit of the model imported with a profile 228 ms (5,495 ms).
- **GUI tests:** 28 of 28 on the smoke stack, with the Chromium of Playwright's cache (`WEBARCHI_CHROMIUM`).
- **Measured:** five imports of Archisurance, the first rename of each 0.55 to 0.62 s once the stack had warmed up.
- **The smoke stack** was cleaned of the copies that the measurements imported.
- **Preview:** updated with `pnpm stack:preview:update`, install profile `demo` and its data kept.
- **HealthyData:** `main` `119a9b2`.

## Known limitations and follow-up

- A specialization in New ▸ shows the icon of its class; the image of a specialization comes with iteration 15.
- An object created while the search filters the tree is selected only once the filter shows it.

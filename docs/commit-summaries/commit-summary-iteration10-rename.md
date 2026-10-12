# Commit summary: iteration 10, renaming

## Scope

Workset 5 of iteration 10, on the branch `iteration10`: renaming in place in the model tree, and the Name field of the Main tab, which renames every selected object. Renaming comes before creating (worksets 5 and 6 changed places on 2026-10-12), because Archi renames a new object in place, which creating then reuses.

## GUI slice

- **Screen intent:** the modeller renames an object where they see it, in the tree, or in its properties; Undo and Redo of workset 3 apply.
- **Contract matrix:** the `rename` operation of iteration 9; its expected version from the versions route of workset 2 when the rename starts in the tree, or from the read that the properties panel shows; the model's from its details. Refusals show as notices (workset 3).

## Archi sources

Archi's own code (MIT), whose behaviour is rebuilt:

- `views/tree/actions/RenameAction` (F2, "Rename...", one object) and `views/tree/commands/RenameCommandHandler`:
  - `canRename`: the model, concepts, views, and user folders; a top-level folder keeps its name;
  - `doRenameCommand`: no validation, so an empty name is allowed; `EObjectFeatureCommand.canExecute` makes no command of an unchanged name.
- `views/tree/TreeModelViewer` (the cell editor's activation strategy, programmatic only) and `ui/components/TreeTextCellEditor`: a rename starts only by F2 or the menu, never by a click; Enter applies it, Escape cancels it, and leaving the field applies it.
- `ui/UIUtils` (`applyNewlineFilter`, `applyInvalidCharacterFilter`): a single-line field holds no line breaks and no characters that XML 1.0 cannot hold.
- `propertysections/PropertySectionTextControl`, `AbstractNameDocumentationSection`, and `FolderSection.isNameEditable`: the Name field applies its text on Enter or when it loses the focus, when the text differs; it renames every selected object (a compound "Rename"); it is read-only when a top-level folder is selected.

## Main changes

**`apps/web/src/workbench/tree/inlineRename.ts` (new):** a rename under way in the tree.

- It starts from the stored name, not Archi's label (a relationship's label adds its ends), and reads the version it expects when it starts.
- It applies the new name on Enter or when the field loses the focus, cancels on Escape, and makes no edit of an unchanged name.
- An object gone before the rename is applied shows as a notice.

**`apps/web/src/workbench/tree/TreeRows.tsx`:** the field in the row of the rename, with its text selected; F2; the menu's "Rename..." (`treeMenu.ts`), enabled for one object that can be renamed. After Enter or Escape the row has the focus again; a click elsewhere leaves it there.

**`apps/web/src/workbench/tree/items.ts`:** `canRename` (RenameCommandHandler) and `nameOf`; the workbench's selection of a folder carries its folder type.

**`apps/web/src/editing/`:**

- `text.ts` (new): Archi's filters of single-line text.
- `targets.ts` (new): the target of a selected object, as the contract names it.
- `operations.ts`: `readExpected` reads the versions of selected objects as they are, the model's from its details.
- `EditingContext.tsx`: `report` shows why an edit could not start, as a refused edit shows it.

**`apps/web/src/workbench/properties/`:**

- `edits.ts` (new): `useEditSelection` applies an edit to every selected object, one expecting the version the panel read, several their versions as they are, in one compound; `useRenameSelection` renames with it.
- `sections.tsx`: `TextField`, an editable single-line field as Archi's text control. A new stored value replaces the text unless it is being typed; so does reading the model again after an edit that was not made.
- `PropertiesPanel.tsx`: the Name field of the model, a folder, a concept, and a view is a `TextField`, read-only for a top-level folder.

**Tests:**

- `apps/web/test/rename.test.tsx` (new):
  - F2 from the stored name, a pasted line break left out, Enter, and the version read when the rename started;
  - Escape, leaving the field, and an unchanged name;
  - the menu, the model, and the disabled entry for a top-level folder;
  - an object that is gone;
  - the Name field with the panel's version, two selected objects in one compound, and a top-level folder read-only.
- `apps/web/test/contextMenu.test.tsx`, `treeSelection.test.tsx`, and `tests/gui/specs/selection.spec.ts`: the menu has "Rename..." with F2.
- `tests/gui/specs/editing.spec.ts` (new), on a copy of Archisurance that each test imports and deletes, never the demo model:
  - a rename in the tree, its undo and redo;
  - a rename in the Main tab, undone with Ctrl+Z;
  - Escape;
  - a top-level folder, which keeps its name.
- `tests/gui/support.ts`: `importArchisurance`, `deleteModel`, and `openModel` for those tests.

## Deviations from Archi

- **The rename of the model in the tree** expects the version of the model's details, read when the rename starts; Archi's tree has no other user to meet.

## Validation

- **`pnpm check`:** passed: generation, typecheck, lint, formatting, architecture, 1212 unit tests in 103 files, and the 6 performance budgets.
- **GUI tests:** 27 of 27 on the smoke stack rebuilt with this web app, with the Chromium of Playwright's cache (`WEBARCHI_CHROMIUM`). The editing tests imported their copies of Archisurance and deleted them again.
- **Integration smoke:** not run: no app-api, contract, or semantic change; the `rename` operation is covered by its smoke step since iteration 9.
- **Preview:** updated with `pnpm stack:preview:update`, install profile `demo` and its data kept.
- **HealthyData:** `main` `119a9b2`.

## Known limitations and follow-up

- A row scrolled out of sight during a rename ends the rename without applying it, because the virtualised row leaves the page.
- Creating (workset 6) starts the rename of a new object.

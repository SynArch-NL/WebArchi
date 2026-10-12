# Commit summary: iteration 10, deleting and duplicating in the model tree

## Scope

Workset 8 of iteration 10, on the branch `iteration10`: Delete and Duplicate in the model tree, with their keys, their places in the context menu, and what Archi selects and opens after them.

## GUI slice

- **Screen intent:** the modeller deletes objects after seeing what the delete takes along, and duplicates elements and views; Undo and Redo apply.
- **Contract matrix:**
  - the `delete` operation of iteration 9, first as a dry run for its impact, then for real with the same versions;
  - the versions read when the delete starts (workset 2);
  - `duplicate` with the client's Archi IDs, so that a redo makes the same copies;
  - the restore as the inverse of a delete (iteration 9).

## Archi sources

Archi's own code (MIT), whose behaviour is rebuilt:

- `views/tree/actions/DeleteAction`:
  - the question "Are you sure you want to delete the selected element(s)?", titled "Delete", with Yes and No;
  - when a selected object is shown in a view (`hasDiagramReferences`), the warning "One or more of the elements you have selected is referenced in one or more Views." first;
  - Archi's preference `showWarningOnDeleteFromTree` is on by default; WebArchi always asks (refinement).
- `views/tree/commands/DeleteCommandHandler`:
  - `canDelete`: concepts, views, and user folders; the rest of a selection is ignored;
  - `findObjectToSelectAfterDeletion`: the item before the first deleted one in its folder, or the folder;
  - the labels of `DeleteElementsCompoundCommand` ("Delete Elements" for more than one command) and of the single commands ("Delete Element", "Delete Relationship", "Delete View", "Delete Folder");
  - the editors of deleted views close.
- `views/tree/commands/DuplicateCommandHandler`:
  - `canDuplicate`: elements and views; Duplicate shows in the menu only when one is selected, before Rename...;
  - the copies are selected; a copied view opens without being activated, also on redo; its undo closes it;
  - the label "Duplicate".

## Main changes

**`apps/web/src/workbench/tree/removeAndDuplicate.tsx` (new):**

- `useDelete`:
  - reads the versions, runs the dry run, and asks Archi's question;
  - below the question, WebArchi shows what the delete takes along: the elements and relationships, views, and folders by name (with Archi's labels), and the number of diagram components in other views;
  - Yes deletes with the same versions under Archi's label, closes the tabs of deleted views (also on redo), and selects the item before.
- `useDuplicate`: the copies with the client's IDs, selected; the copies of views opened behind the active tab; undo closes them.

**`apps/web/src/workbench/tree/TreeRows.tsx` and `treeMenu.ts`:**

- Delete (the Delete key) after Paste, enabled when an object can be deleted;
- Duplicate (Ctrl+D) before Rename..., shown when an element or view is selected;
- the delete dialog;
- `selectItems` for the copies.

**`apps/web/src/i18n/en.ts`:** Archi's texts of the delete and its labels, and the texts of the impact.

**Tests:**

- `apps/web/test/removeAndDuplicate.test.tsx` (new), on the recorded dry run of a delete of Client:
  - the question with Archi's warning and the impact;
  - the delete with the versions of its dry run;
  - the item before selected afterwards;
  - No, which deletes nothing;
  - the menu entries of a top-level folder and a view;
  - a duplicated view with a new ID, selected and opened behind the active tab.
- The menus of `contextMenu.test.tsx`, `treeSelection.test.tsx`, and `tests/gui/specs/selection.spec.ts` have Delete and Duplicate.
- `tests/gui/specs/editing.spec.ts`, on a copy of Archisurance: a delete of Client with the question, the item before it selected, and its undo; a duplicated view, selected and opened, and its undo, which removes it and closes its tab.

## Deviations from Archi

- **The delete dialog lists what the delete takes along,** from the dry run of the app-api. Archi asks only its question.
- **The question is always asked;** Archi's preference to leave it out is not offered (refinement).

## Validation

- **Generation, typecheck, lint, formatting, and architecture:** passed.
- **Unit tests:** 1232 tests in 107 files passed with two workers (`vitest run --maxWorkers=2`), because other sessions share the machine (workset 7); performance tests 6 of 6.
- **GUI tests:** 30 of 30 on the smoke stack rebuilt with this web app, with the Chromium of Playwright's cache (`WEBARCHI_CHROMIUM`).
- **Integration smoke:** not run: no app-api, contract, or semantic change; `delete`, its dry run, the restore, and `duplicate` have their smoke steps since iteration 9.
- **Preview:** updated with `pnpm stack:preview:update`, install profile `demo` and its data kept.
- **HealthyData:** `main` `119a9b2`.

## Known limitations and follow-up

- The dry run of a large delete reads what it takes along, which takes as long as the delete's reads; the dialog shows when the dry run answers.

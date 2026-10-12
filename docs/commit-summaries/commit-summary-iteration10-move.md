# Commit summary: iteration 10, moving in the model tree

## Scope

Workset 7 of iteration 10, on the branch `iteration10`: moving a selection to a folder by dragging it onto the folder, and by Cut and Paste, as Archi's tree moves.

## GUI slice

- **Screen intent:** the modeller reorganises the tree by dragging objects onto a folder, or with Cut and Paste from the menu or the keys; Undo and Redo apply.
- **Contract matrix:**
  - the `move` operation of iteration 9, one per edit for the whole selection;
  - the versions of the moved objects from the versions route of workset 2, read when the move starts;
  - the app-api checks the rules again: `WrongFolder`, `IntoOwnSubtree`, and `FixedFolder`.

## Archi sources

Archi's own code (MIT), whose behaviour is rebuilt; its tests are translated:

- `views/tree/TreeModelViewerDragDropHandler`:
  - `isValidTreeSelection`: no model, no top-level folder, and no objects of two models in a drag;
  - `getTargetParent` and `isValidDropTarget`: a drop lands on a folder only, never between items;
  - `hasCommonAncestorFolder`: every object stays within its top-level folder;
  - `canDropObject`: never onto itself;
  - `moveTreeObjects`: objects in the folder already stay; "Move Element", "Move Folder", or "Move Elements" for several.
- `views/tree/actions/CutAction`, `PasteAction`, and `TreeModelCutAndPaste`:
  - Cut keeps the objects for Paste and moves nothing;
  - Paste moves them into the first selected item, when it is a folder, if at least one may go there (`isAllowedToPaste`);
  - Paste then empties the clipboard and opens the folder.
- **Tests translated** from `TreeModelViewerDragDropHandlerTests`: `testIsValidTreeSelection`, `testHasCommonAncestorFolder`, `testCanDropObject`, and `moveTreeObjects_DropChild*OntoSameParentIsSame` (the drop of a child folder onto its own parent changes nothing). The cases of two models do not apply: a workbench holds one model.

## Main changes

**`apps/web/src/workbench/tree/move.tsx` (new):**

- Archi's rules as pure functions over an item and the folders above it: `canMove`, `canDrag`, `canGoInto`, `canDropOn`, and `pasteable`.
- `useMove`: one `move` operation for the objects that are not in the folder already, with their versions as they are, under Archi's label.
- `useTreeDrag`: headless-tree's drag and drop without reordering, with the rules as its feedback. The folder of a drop opens, so that the moved objects stay in sight and selected.
- One clipboard for the whole tree and the filtered tree (`TreeClipboardProvider` in the tree panel), as Archi has one.

**`apps/web/src/workbench/tree/TreeRows.tsx`, `ModelTree.tsx`, `FilteredTree.tsx`, `TreePanel.tsx`:**

- Cut (Ctrl+X) and Paste (Ctrl+V) in the menu after Open View, with Archi's enablement, and as keys of the tree;
- the drag in both trees, and the folder under a drag marked;
- after an edit, an item that moved to another open folder stays selected; only an item that no folder that the tree has read holds any more leaves the selection.

**`apps/web/src/workbench/tree/treeMenu.ts`:** Cut and Paste in Archi's place.

**Tests:**

- `apps/web/test/move.test.tsx` (new):
  - the translated rules;
  - Cut and Paste of two concepts as one move with their versions, the folder opened and the clipboard emptied;
  - no Paste outside the top-level folder, and no Cut for a top-level folder.
- The menus of `contextMenu.test.tsx`, `treeSelection.test.tsx`, and `tests/gui/specs/selection.spec.ts` have Cut and Paste; the keyboard step of the GUI test passes over the disabled items.
- `tests/gui/specs/editing.spec.ts`, on a copy of Archisurance: a business function dragged onto another folder, its undo, and a Cut and Paste, each checked through the app-api's tree path. The drag stays in a part of the tree that needs no scrolling: Playwright's drag, scrolling a virtualised tree under the pointer, picked up another row.

## Deviations from Archi

- **No file drop on the tree:** Archi opens `.archimate` files dropped on it; WebArchi imports in the model library (refinement, backlog).

## Validation

- **Generation, typecheck, lint, formatting, and architecture:** passed.
- **Unit tests:** 1228 tests in 106 files passed with two workers (`vitest run --maxWorkers=2`). The default run of `pnpm check` failed on timeouts while other sessions and Docker builds shared the machine (CPU about 65% before the run): first one test of `search.test.tsx` (which passed on its own), then ten tests across the app-api and the web app that passed before. No test failed on its own result.
- **Performance tests:** 6 of 6 within their budgets.
- **GUI tests:** 29 of 29 on the smoke stack rebuilt with this web app, with the Chromium of Playwright's cache (`WEBARCHI_CHROMIUM`).
- **Integration smoke:** not run: no app-api, contract, or semantic change; the `move` operation has its smoke step since iteration 9.
- **Preview:** updated with `pnpm stack:preview:update`, install profile `demo` and its data kept.
- **HealthyData:** `main` `119a9b2`.

## Known limitations and follow-up

- An object that moves into a folder that the tree has not read leaves the selection; the drop and Paste open their folder first, so this happens only for a move by someone else.
- Dragging onto the view's canvas comes with iteration 11.

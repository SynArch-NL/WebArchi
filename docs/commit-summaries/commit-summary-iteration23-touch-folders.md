# Commit summary: New Element and the folder view beside the search in the touch shell (iteration 23, #191)

## Scope

Issue #191, from the user's review of T5 (#173) on the preview. In the touch shell, `New Element` and `Browse` sat inside the sheet of the search over the model, and an element of the folder view moved only through its sheet. With this workset they get buttons of their own in the bar, and the folder view moves what it lists, as the classic model tree does.

## Changes

- **The bar** (`TouchModel.tsx`): `+` beside `🔍` opens `New Element`, the picker without a view, for an editor; the folder button opens the folder view. The search's sheet keeps the search alone (`ModelSearch.tsx`).
- **The folder view** (`touch/FolderView.tsx`, new) is a sheet of its own around `Browse`, with the folder chooser of `Move To…` over it. It keeps `New` in a folder: a folder, or an element of the folder's layer or one of its specializations. A sheet that it opens comes over it, and the view's actions (Open View, Add to Current View) close it.
- **Moves in the folder view** (`touch/Browse.tsx`), by the model tree's rules (`model/treeMove.ts`):
  - **By a drag:** a concept, a view, or a user folder is dragged by its handle (`⠿`) onto a folder of the list or of the path above it. A folder that takes it shows so, and one that does not shows so too. The folder under a finger is found by its point, as a finger's drag has no hover. The label that follows the finger moves by itself, and the list renders again only when the folder under it changes.
  - **By its menu:** a right click or a long press of a finger or pen opens the menu, with `Move To…` (the folder chooser, `MoveTo.tsx`) and `Details`. A menu asked for from the keys opens at the row. A long press keeps the browser's own menu and the click after the release out of the folder view's menu (`touch/swallowClicks.ts`, moved from `TouchView.tsx`).
  - **A drag ends without a move** when its pointer's capture is lost, or when its item leaves the list, as after someone else's edit. A long press under way ends with the folder view.
- **Texts:** `touch.browse` (Folders, the drag, Details). `touch.search.search` is gone with the segments.
- **Documents:** `docs/touch-shell-plan.md` §2.2 (the bar) and §2.6 (the folder view); `docs/testing.md` (the flows).

## The agent's review

The agent's own review at high effort ran on this workset before it was committed, and its six findings are fixed in it. Each was first refuted where possible; none could be:

1. The drop's highlight stayed on a folder after the pointer left it.
2. A lost pointer capture left the drag and its label on the screen.
3. A long press timer outlived the folder view, and could swallow a later tap.
4. The browser's own context menu of a finger, just before the timer, let the release's click through.
5. Every move of a drag rendered the whole list again.
6. A menu asked for from the keys opened at the corner of the window.

## Deviations from Archi and the classic shell

- A drag starts at the row's handle, as a finger's drag elsewhere on the row scrolls the list.
- `Move To…` replaces Cut and Paste of the model tree, as in the object's sheet (T5).

## Archi sources

Nothing is ported. The rules of a move are those of `model/treeMove.ts` (Archi's TreeModelViewerDragDropHandler, CutAction, PasteAction), unchanged.

## Validation

- `pnpm check`: green (265 test files, 3,085 tests passed and 1 skipped; the 20 performance tests), with the new unit tests of `apps/web/test/touchModel.test.tsx`:
  - the bar's buttons, and a search without Browse or New Element;
  - Move To… from the menu at a right click;
  - the drag of a handle onto a folder of the path, with a folder that does not take it, and none under the pointer.
- The smoke stack with HealthyData at `origin/main` `b9b68fa` (`pnpm healthydata:check`): `pnpm smoke:integration` 151 of 151 steps, and `pnpm test:gui` 159 passed and 4 skipped (the switch between the shells and the mouse in the touch shell run on the PC only). Among them are the changed and new flows of `touch-shell-model.spec.ts` in the three touch projects: New Element from `+`; the folder view from its button with New ▸ Folder; a drag onto a new subfolder; Move To… at a long press; and on `touch-pc`, at a right click.

## Limitations and follow-up

- A drag scrolls the list neither up nor down at its edges; a folder out of sight is reached through the path or `Move To…`.

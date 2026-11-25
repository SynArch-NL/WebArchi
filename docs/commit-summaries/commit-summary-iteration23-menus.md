# Commit summary: the rest of the touch shell's menus, and the classic keys of a view (#200, workset 2)

## Scope

This is the second workset of #200. It builds on the shared logic of the first (`commit-summary-iteration23-menus-logic.md`). With it, the touch shell's menus hold every entry of `docs/touch-shell-plan.md` §2.5, and its canvas takes the classic view editor's keys that it still lacked.

## Changes

- **The menu of the selection** (`touch/TouchView.tsx`) gets these entries:
  - `Show in Model`, for concepts and for a view reference, whose view it shows;
  - `Generate View For…`, for an editor, when the selection shows elements;
  - `Delete from View (keep children)`, when a selected object holds others.
- **The menu of the empty canvas** gets these entries:
  - `Zoom…`, with Zoom In, Zoom Out, and Normal (100%), on the shared zoom steps;
  - `Show in Model` of the view itself;
  - `Find/Replace…` in the view.
- **Show in Model** opens the folder view at the folder of the first object asked for, with the rows of all of them marked, and brings the first into sight (`touch/Browse.tsx`, `touch/FolderView.tsx`, `touch/TouchModel.tsx`):
  - The folders down to it are read one after the other, from the object's tree path.
  - If the user goes to another folder meanwhile, that folder stays.
  - A failed read says so in the folder view.
  - The folder view forgets the request on every close, so a later open from the bar starts at the top.
- **Generate View For…** asks the shared question of the classic shell (`views/generateView.tsx`), which opens the new view.
- **What Show in Model and Generate View For… take from a selection** moves to `views/viewSelection.ts` (`inModelOf`, `generateElementsOf`). The classic view editor uses it too, unchanged. The touch shell keeps the selection's result per selection and read of the view.
- **The classic keys of a view** on the touch canvas:
  - Ctrl+G is Generate View For….
  - Shift+Delete is Delete from Model.
  - Alt+Enter shows the details.
  - Shift+F10 and the menu key open the menu at the selection, or at the top left of the view without one. The browser's `contextmenu` that may follow the key does not open the menu again elsewhere.
  - A reader's edit keys (Ctrl+X, Ctrl+V, Ctrl+G, Ctrl+/, F2, Delete, the arrows, Shift+A) do nothing and say that the model is read-only, as in the classic shell.
- **The marked row** gets the selection's colour (`touch/Touch.module.css`).
- **Texts:**
  - `touch.edit.zoom`, `showInModel`, `generateView`, `findReplace`;
  - `touch.browse.revealFailed`.
- **Documents:**
  - `docs/touch-shell-plan.md` §2.5: the rows of the empty canvas and of notes, groups, legends, and view references;
  - `docs/testing.md`: the new GUI flow.

## Deviations from Archi and the classic shell

- **Show in Model shows the folder view,** at the first object's folder, where Archi's Select in Model Tree selects every object in the tree, expanded. The touch shell's folder view shows one folder at a time: the rows of the other objects are marked in their own folders.
- **The menu key's menu** stands at the middle of the selection, or at the top left of the view. Archi's stands at the pointer or the selection, as the platform places it.

## Archi sources

Nothing is newly ported. The touch shell uses the shared code, whose headers name Archi's sources:

- SelectElementInTreeAction (`archi-master/com.archimatetool.editor/src/com/archimatetool/editor/diagram/actions/`), through `modelTreeSelection` of `@webarchi/core`;
- GenerateViewAction, in the same folder, through `views/generateView.tsx`;
- DeleteContainerAction, in the same folder, through `views/arrangeEdits.ts` of the first workset.

## The agent's review before the pull request

The agent's own review at high effort ran on both worksets before this one was committed. Each finding was first refuted where possible. All ten held, and are fixed in this workset:

1. **The folder view kept an old Show in Model.** Only its own close cleared it, so after a view opened from it, a later open from the bar jumped to that folder again. Every close now clears it.
2. **The browser's `contextmenu` after Shift+F10 or the menu key** could open the menu again at the key's point, or at the corner of the window. It is now left out after the key, until a pointer presses.
3. **A failed read of Show in Model's folders** was silent. The folder view now says so.
4. **The folder walk overwrote the user's own navigation** when its reads came in after the user had gone to another folder. The user's folder now stays.
5. **Tests were missing,** and the test header claimed them: Shift+Delete, Show in Model of the view, Find/Replace from the canvas, and the menu key. They are added, with a failed Show in Model and a reader's keys.
6. **The touch shell copied the classic shell's selection logic** for Show in Model and Generate View For…. Both shells now use `views/viewSelection.ts`, and the touch shell's prop uses the shared `GenerateElement` type.
7. **The bar computed Show in Model's targets on every render** while a selection showed. They are now kept per selection and read of the view.
8. **A reader's Ctrl+G and other edit keys** did nothing without a word, and Ctrl+G fell through to the browser. They now give the read-only notice, as in the classic shell.
9. **The plan's row of notes, groups, legends, and view references** lacked Show in Model, and named the deletes otherwise than the menu. It now matches the menu.
10. **The workset had no commit summary.** This is it.

## Validation

- **`pnpm check`** passed:
  - 3122 unit tests, with 1 skipped, in 269 files, and the performance tests;
  - the new `apps/web/test/touchMenus.test.tsx`, 11 tests, which cover:
    - Zoom in the canvas's menu;
    - Show in Model of an element and of the view, and a failed one;
    - Find/Replace from the canvas's menu;
    - Generate View For… from the menu and by Ctrl+G;
    - Delete from View (keep children) as one compound edit;
    - Shift+Delete's question with its dry run;
    - a reader's edit keys;
    - Alt+Enter, Shift+F10, and the menu key, whose browser `contextmenu` after it leaves the menu in place. Without the fix, that test fails.
  - the menu lists of `touchEdits.test.tsx` and `touchStyle.test.tsx`, with the new entries;
  - the classic view editor's tests, unchanged.
- **The smoke stack**, with HealthyData at `origin/main` `59f43f9`:
  - **The new `touch-shell-menus.spec.ts`** passed, 3 of 3, in the three touch projects. Its first run added Client into the group by a double tap, which renames a group in place; it now uses `Add…` at a long press in the group;
  - **the integration smoke suite** passed 151 of 151 steps;
  - **the full GUI suite** had 182 passed and 5 skipped.

## Limitations and follow-up

- Show in Model shows the first object's folder. Objects in other folders are marked as well, but show only when the user opens their folder. Whether a phone needs a view of several folders at once is for T11's check of every function.

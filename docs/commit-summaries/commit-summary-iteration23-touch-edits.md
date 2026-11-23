# Commit summary: elements are added, moved, resized, renamed, and deleted in the touch shell (iteration 23, T3, workset 2)

## Scope

The second workset of #171 (T3), on the editing core of the first (`commit-summary-iteration23-view-edits.md`). The touch shell's view becomes editable (`docs/touch-shell-plan.md` §2.3 to §2.5):

- the picker for elements, with existing and new ones, without `⊕`;
- moving a selected object, resizing by the handles, and renaming in place by a double tap;
- the action bar and the context menus with this issue's entries;
- Delete from View, and Delete from Model with its impact;
- undo and redo with the message that offers "Undo";
- nesting with ARM;
- selecting several, with the marquee in that mode.

The model's relationships in the picker come with #172 (T4), and the view's own objects and the model's views with #174 (T6).

## Changes

- **The engine** (`packages/diagram/src/dom.ts`), two options that the classic shell does not turn on:
  - `TouchOptions.multiSelect`: on touch and pen, a tap adds what lies under it to the selection or takes it out, and a drag on the background draws a marquee that adds. A drag of what is selected still moves it, and with `panOnDrag` a drag on what is not selected still moves the view. The mouse keeps Ctrl and Shift.
  - `onOpenBackground`: a double click of the mouse on the background, in the select mode.
- **The view** (`apps/web/src/touch/TouchView.tsx`) uses `useViewEdits`, with the engine read-only for a reader as before. Its gestures:
  - a double tap or double click on an empty spot opens the picker there, and on an object renames it in place, as F2 and `Rename` do;
  - a long press or a right click opens the menu of what lies under it, which it selects first;
  - Shift+A opens the picker at the pointer or in the middle, Delete deletes from the view, Ctrl+A selects all, and the arrows move the selection as in the classic shell.
- **The picker** (`AddPicker.tsx`, with `modelSearch.ts` and `newEntries.ts`):
  - "In this model": the model's elements from the search of the model tree, filtered here by name as one types, the best matches of the name first, and a mark on those that the view holds. Choosing one adds it with its connections, as a drop from the tree does; "Add without connections" in its menu is the drop with Ctrl.
  - "New": the viewpoint's element types in the order of Quick Add and the model's specializations of them, the five types used last in this browser first. Choosing one creates the element with the typed text as its name in one step; without a text it gets the default name, edited in place at once, as in the classic shell.
  - The layers' chips narrow both lists. The lists are virtual, so that thousands of elements scroll on a phone.
  - It covers a phone and is a panel at the point where it was opened from 1024 px.
  - `ViewPicker.tsx` shares the search through `modelSearch.ts`.
- **The menus and the action bar** (`PointMenu.tsx`, `ActionBar.tsx`):
  - The menu is a list of rows of 44 px at the point, or a sheet on a phone.
  - The action bar shows Rename and Details for one object, Details for a connection, and Delete from View for several, with `⋯`. On a phone it is docked at the bottom; on wider screens it floats below the selection, or above it when there is no room.
  - The canvas's menu holds Add…, Select Several, Select All, and Fit.
  - The selection's menu holds Rename, Details, Select Several, Delete from View, and Delete from Model.
  - At a long press or right click on an object, the menu also holds Add…, which puts a new object in it, as a click of the classic palette's tool there does. This is the touch shell's way to nest a new element, and an addition to §2.5's table.
- **Selecting several** (`Select Several`): a banner says what taps and drags do, with Done, and Escape ends it.
- **Undo and redo** (`TouchHistory.tsx`):
  - `↶` in the bar, `↷` beside it from 600 px and in `⋯` on a phone, with their commands' labels;
  - "Saving…" while an edit is under way;
  - after each edit, a message with its label and Undo for five seconds;
  - Ctrl+Z and Ctrl+Y as in the classic shell.

  `TouchBar.tsx` takes what is used often and the screen's own entries of `⋯`.
- **What the GUI runs found, fixed before the commit:**
  - The browser's click after a double tap landed on what the double tap had opened under the finger: on a phone, a row of the picker, which created an element of that row. The release of a long press did the same to a row of its menu. The view cancels the `touchend` of a double tap or a long press that it took.
  - On a phone the menu's sheet lay at the top, not at the bottom edge, as a rule of the overlay overrode it.
  - The banner of `Select Several` and the message after an edit took half the screen's width from its middle, and on a phone the banner grew five lines high over the view. Both now take the width of their text, up to the screen's.
  - A new scene alone set the engine's selection back to the prop of the render before, which the shared editing's selection of new objects reaches a render later. The view then brought the new object in view as if a switch had handed it over. The view now shows only a selection that changed.
- **The details sheet** opens from `Details` too: its state moved to the view.
- **Shared with the classic shell, moved without a change of its behaviour:**
  - `views/LabelEditor.tsx`, the editor in place, with a smallest font that the touch shell sets to 16 px, so that a phone does not zoom the page into it;
  - `views/ArmDialog.tsx`, with targets of 44 px for the touch shell (`large`);
  - `editing/DeleteDialog.tsx`, the question of a delete with its impact;
  - `model/profiles.ts`, the model's specializations as the menus offer them.
- **The view's edits** (`views/viewEdits.ts`): a new element can get its name in its `createElement`, and ARM's question names it so. A named element is not edited in place.
- **Texts:** `touch.add` and `touch.edit` in `packages/texts`.

## Archi sources

Nothing is newly ported. The edits are those of the shared core, with its Archi references. Deliberate deviations, beside those of `docs/touch-shell-plan.md` §2.12:

- a new element named in the picker is not edited in place, as its name is already given (Archi's EDIT_NAME_ON_NEW_OBJECT edits the default name);
- the picker finds existing elements too, where Archi's Quick Add (`NewElementHandler`) only creates.

## Tests

- **Engine** (`packages/diagram/test/touch.test.ts`, 4 new):
  - taps of a finger that add and take out, with a drag of the selection;
  - a finger's marquee that adds;
  - the mouse unchanged;
  - the double click on the background.
- **Web** (2 new files):
  - `apps/web/test/newEntries.test.ts` (4 tests): the order of "New", the viewpoint, the types used last, and their limit;
  - `apps/web/test/touchEdits.test.tsx` (3 tests): the canvas's menu of an editor, with the picker from `Add…` and the matches of a name; the menus of a reader without edits; and Delete from View from the selection's menu, with the message's Undo that sends the inverse.
- **GUI** (`tests/gui/specs/touch-shell-edits.spec.ts`, new), in the phone, tablet, and PC projects:
  - an existing element and a new one added through the picker, a rename by a double tap, a move with undo and redo, a drag on an element that is not selected moving the view, a resize, Delete from View with the message's Undo, and Delete from Model with its question;
  - a new element nested in another with ARM, and Select Several with taps and a marquee;
  - on the PC, the mouse's double click, right click, and Shift+A.

  The finger's helpers moved to `tests/gui/touch.ts`. A drag there rests 120 ms before the finger lifts: a drag that lifts while it moves starts a fling in Chromium, also where nothing scrolls, and a tap during the fling (more than a second after a long, fast drag) gets no click, as for a person. `touch-shell.spec.ts` names `⋯` exactly, as the action bar's `More actions` came beside it.

## Validation

- `pnpm check` on the final state: green (258 test files, 3,022 tests passed and 1 skipped; the 20 performance tests).
- The smoke stack with HealthyData at `origin/main` `b9b68fa` (`pnpm healthydata:check`):
  - on this workset before the fixes of the GUI runs, which touched only the touch shell: `pnpm smoke:integration` 151 of 151 steps, and the classic shell's GUI suite and the touch viewer's flows unchanged (131 passed);
  - on the final state: `pnpm test:gui touch-shell`, 11 passed and 4 skipped (the switch between the shells runs on the PC only), in the phone, tablet, and PC projects.

## Limitations and follow-up

- Relationships and `⊕`: #172 (T4). The view's own objects and the views in the picker: #174 (T6). Style, Order, Default Size, Cut, Copy, and Paste in the menus: T6 (#174) and T7 (#175).
- The picker's reach beyond 5,000 elements of a name, as for the views: #183.

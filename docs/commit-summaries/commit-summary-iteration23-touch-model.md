# Commit summary: the model without a view in the touch shell (iteration 23, T5, workset 2)

## Scope

The second workset of #173 (T5), on the shared logic of the first (`commit-summary-iteration23-model-edits.md`): the touch shell searches, browses, and edits the model without a view (`docs/touch-shell-plan.md` §2.6), with every field of the classic properties panel for elements, relationships, folders, and the model's Main and Properties tabs (§2.7).

## Changes

- **The search over the model** (`touch/ModelSearch.tsx`, `🔍` in the bar): the filters of the classic tree search (Archi's SearchWidget): the name, the documentation, and the property values to find the text in; property keys; specializations; types by layer; views; all folders; match case; and regular expressions, with Archi's reset; applied by the app-api's `search` route as the classic tree applies them (`searchParams`). The text applies once typing rests, or at once with Enter. The matches are a virtual list. A match shows its sheet over the search, which stays as it was beneath it; a view opens.
- **Browse** (`touch/Browse.tsx`), beside the search: the model tree's folders one level at a time, with the path above them; a concept that no view shows is in italics. A folder opens, a concept shows its sheet, and a view opens; the `⋯` of a folder or a view shows its sheet. `New` in a folder offers New ▸ of the classic tree for its layer (`model/treeActions.ts`): a folder, the layer's element types, and their specializations; views are created in the view picker (T6).
- **`New Element`** in the search: the element picker of T3 without a view (`AddPicker`'s `withoutView`): an element of the model shows its sheet, and a named new one is created in the top-level folder of its layer, as in a view, and shows its sheet. The shared `useCreate` takes the typed name.
- **The sheet of an object** (`touch/ObjectSheet.tsx`): its title as its details read it, so that a rename shows in it, and the classic shell's actions through the same hooks: Add to Current View for an element while a view is open; Open View; Generate View For… for an element (`views/generateView.tsx`); Move To… (`touch/MoveTo.tsx`), the folders of the object's top-level folder one level at a time under the model tree's rules (`model/treeMove.ts`); Duplicate for an element or a view, whose copy then shows; and Delete from Model with the classic question and impact (`model/removeAndDuplicate.tsx`). The native questions of a delete and of Generate View are rendered inside the sheet, which leaves the rest of the page inert while it is open. A relation chosen in a concept's details shows its sheet too, also from the view's details sheet.
- **The details** (`touch/ObjectDetails.tsx`, `touch/ObjectFields.tsx`):
  - a concept: name, documentation with its Markdown preview, specialization, and its class's access type, directed, strength, and junction type; its properties; its relations and views;
  - a folder: name (kept by a top-level folder), documentation, properties, and the label expression of its contents with WebArchi's preview of its first item;
  - the model, from `⋯` → `Model Properties`: name, file, purpose, and properties;
  - a view: its name; its other properties come with T6.

  A field applies on Enter or when it is left, at the version that it showed when its typing started (`model/draft.ts`), through `useEditSelection` and its builders (`model/propertyEdits.ts`); a reader's fields are read-only. The view's details sheet edits a selected concept the same way.
- **The user properties** (`touch/PropertyList.tsx`): each a row with its name and value as fields with the model's suggestions, a button that opens a value's link, and `⋯` to move the row up or down or remove it, instead of a drag and a selection of rows; `New` adds a row and edits its name at once; `New Multiple...` adds keys of the model; `Sort by Name`. The edits are those of `property-rows.ts` of `@webarchi/editing`.
- **Shared**: `model/markdownPreview.ts` holds the Markdown preview's choice, remembered per browser for both shells, and its rendering; the classic `Documentation` field uses it. `PointMenu` entries may have an icon.
- **Texts**: `touch.object`, `touch.fields`, `touch.properties`, `touch.search.newElement`, `touch.browse.new` and `details`, and `touch.move`.

## Deviations from Archi and the classic shell

- Rows of properties move by their menu rather than by a drag, and are removed one at a time: a finger has no Ctrl+click. Several selected objects are not edited together in the touch shell's sheet.
- Move To… replaces Cut and Paste and the drag onto a folder of the model tree, with the same rules.
- A new element of `New Element` goes into the top-level folder of its layer, as a new element of a view does; Browse's `New` creates in the folder shown, as the classic New ▸.

## Archi sources

Nothing is newly ported; the touch shell uses the shared code of the first workset, whose headers name Archi's sources (SearchWidget, TreeModelViewActionFactory, TreeModelViewerDragDropHandler, DeleteCommandHandler, DuplicateCommandHandler, the property sections, GenerateViewAction).

## Validation

- `pnpm check`: green (262 test files, 3,055 tests passed and 1 skipped; the 20 performance tests), with the new unit tests of `apps/web/test/touchModel.test.tsx`: the search with a filter and Add to Current View, a concept's name, documentation, and properties edited at the version shown (a link, a value, Move Down, New), a reader's read-only fields, Move To… with the model tree's rules, Browse's `New` and a folder's sheet with the label preview, and the model's sheet from `⋯`.
- The smoke stack with HealthyData at `origin/main` `b9b68fa` (`pnpm healthydata:check`): `pnpm smoke:integration` 151 of 151 steps, and `pnpm test:gui` 150 passed and 4 skipped (the switch between the shells and the mouse in the touch shell run on the PC only), with the new `touch-shell-model.spec.ts` in the three touch projects: CIS found by its documentation alone, a property named and given a value in its sheet, and Generate View For… opening its view; a folder created in Browse and renamed in its sheet, an element created by `New Element` without a view, moved into the folder by Move To…, and added to the view. The export passes Archi's checker after each flow.
- The unused styles of the details' former read-only properties list were removed after the stack run; `pnpm check` ran again after that, green.

## Limitations and follow-up

- The Properties Manager, the Specializations Manager, and the model's appearance defaults and ARM settings: T8 (#176). A view's properties and `New view`: T6 (#174).
- The undo history when the model library is visited: #185.

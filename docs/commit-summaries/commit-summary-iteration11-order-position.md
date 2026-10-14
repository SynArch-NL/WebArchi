# Commit summary: iteration 11, order and position

## Scope

Workset 10 of iteration 11 (basic diagram editing), on the branch `iteration11`: the Order ▸ and Position ▸ menus of a view work: Bring to Front, Bring Forward, Send to Back, and Send Backward; Align Left, Center, Right, Top, Middle, and Bottom; Match Width, Height, and Size; and Default Size (Ctrl+/), with the operations of workset 3 (`reorderComponents` and `setBounds`).

## GUI slice

- **Screen intent:** the modeller changes the paint order of the selected objects among their siblings, lines several objects up with the one selected last (the primary selection), gives them its width or height, or puts objects back at their figure's default size; each as one undoable edit. Archi's behaviour (below) is the reference.
- **Information architecture:** the items of Order ▸ and Position ▸ (workset 5) are enabled as Archi enables them: forward when a selected object is not the last of its container, backward when one is not the first, alignment and matching with two or more objects, Default Size with an object; Ctrl+/ on the canvas.
- **Contract matrix:** Order ▸ is one `reorderComponents` that names every child of each changed container with its new place, so that no two children share a place whatever places the model stored (the app-api refuses a taken place); Align, Match, and Default Size are one `setBounds` of the objects that change, relative to their containers, a default size (-1) kept while only the place changes; all with the versions of the view as read.

## Archi sources

Archi's own code (MIT), whose behaviour is rebuilt, and GEF's (EPL), described only:

- `diagram/actions/ObjectPositionAction` and its `PositionCommand`: Bring to Front moves to the end of the container's children, Bring Forward one up, Send to Back to the start, Send Backward one down; enabled when the object is not at that end; several selected objects one after the other in a compound.
- `diagram/actions/DefaultEditPartSizeAction`: the figure's default size for every selected object whose size differs, as `SetConstraintObjectCommand`s.
- GEF's `AlignmentAction` and `MatchSizeAction`, `MatchWidthAction`, `MatchHeightAction` (EPL): the primary selection gives the edge, centre, or size; the other selected objects move or resize; enabled with two or more parts.
- `diagram/AbstractDiagramEditor` registers these actions and `ArchimateDiagramEditorContextMenuProvider` places them in Order ▸ and Position ▸ (workset 5).

## Main changes

**`apps/web/src/workbench/views/position.ts` (new):** pure geometry on the scene: `reordered` (the new places of the children of every changed container, after Archi's moves one after the other), `alignedBounds`, and `matchedBounds` (the others' bounds from the primary selection's, rounded to whole units; nothing for what is in place already).

**`apps/web/src/workbench/views/ViewEditor.tsx`:** `reorder`, `align`, `match`, and `applyDefaultSize` for the menu's actions and Ctrl+/, through `setBoundsOf` (one `setBounds` with the versions of the view, relative to the containers, a default size kept) and the engine's selection with its primary; the menu state knows whether a selected object is the first or the last of its container.

**`apps/web/src/workbench/views/viewMenu.ts`:** the order, alignment, matching, and default size actions are available, enabled as Archi enables them.

**Tests:**

- `apps/web/test/position.test.ts` (new): on the Layered View of the fixtures, Send to Back and Send Backward of the last child give every child its new place, nothing moves past an end or for a connection, two selected objects move one after the other; Align Left, Right, and Middle line up with the primary selection and leave what is aligned; Match Width and Size, and nothing when equal.
- `apps/web/test/views.test.tsx`: Send to Back of Client from Order ▸ sends the places of every child of its group, with Bring to Front disabled for the last child; Align Left of Handle Claim with Client as the primary selection sends one `setBounds` relative to Handle Claim's own group; Ctrl+/ sends Client's default size 120 by 55.
- `tests/gui/specs/diagram-editing.spec.ts`: on an imported copy of Archisurance, Client sent to the back and undone, Insurant aligned left with Client and undone, and Client's default size with Ctrl+/ and undone.

## Deviations from Archi

- **Order ▸ names every child of a changed container,** where Archi moves one list entry; the stored places of the model may have gaps (deletes and moves keep them, workset 3), and the view read does not show them, so only a full set of places is safe against the app-api's check of taken places.
- **The alignment and match actions act on objects only;** GEF includes connections that answer a move request, which in Archi none do.
- **Locked objects** (`ILockable`) have no counterpart; canvas views are later.

## Validation

- **`pnpm check`:** passed: generation, typecheck, lint, formatting, architecture, 1351 unit tests in 115 files (the 5 of the geometry and the 33 of the views among them), and the 6 performance budgets.
- **GUI tests:** the seven flows of `diagram-editing.spec.ts` (7 of 7) on the smoke stack, rebuilt with this web app (`pnpm stack:test:up`), with the Chromium of Playwright's cache (`WEBARCHI_CHROMIUM`); the new flow measures the default size by the figure's box after its first run read a rect attribute that the figure does not carry.
- **Integration smoke:** not run again: no app-api, contract, fixture, or semantic change since workset 3.
- **Preview:** updated with `pnpm stack:preview:update`, install profile `demo` and its data kept.
- **HealthyData:** `main` `a7c0f3a`.

## Known limitations and follow-up

- A reorder of a container with many children sends as many changes; the mutation measurements of workset 12 cover it.
- The keys of the order actions (Archi binds none by default) and of the alignment actions are not bound.

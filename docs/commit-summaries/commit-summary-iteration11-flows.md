# Commit summary: iteration 11, the acceptance flows

## Scope

Workset 12 of iteration 11 (basic diagram editing), on the branch `iteration11`: the acceptance of the iteration as the development plan states it: the Playwright flows of the editing in one test with the export checked afterwards, the conflict of two browser sessions on one object of a view, the mutation measurements of the view operations against the budget, the visual check, and the golden images unchanged.

## Main changes

**`tests/gui/specs/acceptance.spec.ts`:** two flows on an imported copy of Archisurance, deleted afterwards:

- the editing of the Layered View in one test: a Business Role from the palette named at once, Customer dropped from the tree with its connections, a move and a resize by the east handle, Customer nested into a group, Client sent to the back, a rename with F2 shown in the tree, Delete from View undone and redone, and the rename undone; then the export of the copy imported once more, which the app-api accepts only when Archi's model checker does (the round trip of iteration 8);
- two sessions on the same view: the first moves Client, the second's move of the stale object meets the conflict ("Move/Resize was not done: what it changes was changed since it was read, perhaps by someone else. The model has been read again."), shows the first's place, has nothing to undo, and moves it on the version read again.

**`docs/measurements/iteration11-mutations.md` (new):** the measurements of every operation of ADR-0014 with its inverse on Archisurance and on the large model, with the view operations of this iteration (`addComponents`, `setBounds`, `reparentComponents`, `reorderComponents`, Delete from View), from `pnpm measure:mutations` on the smoke stack.

**`docs/todo.md`:** workset 12 done, workset 14 next.

## Validation

- **GUI tests:** the four flows of `acceptance.spec.ts` (4 of 4: the two of iteration 10 and the two new ones) on the smoke stack of workset 11, with the Chromium of Playwright's cache (`WEBARCHI_CHROMIUM`); the editing flow opens the view before the folders, since the virtualised tree pushes the Views out of sight once Actors is open (its first run timed out there). The eight flows of `diagram-editing.spec.ts` passed in workset 11.
- **Mutation measurements:** `pnpm measure:mutations` on the smoke stack (HealthyData `main` `a7c0f3a`): every operation on one object within the budget of 1 s on Archisurance (0.23 to 0.44 s) and on the large model of 197,051 triples (0.23 to 0.54 s), the five view operations among them; over the budget, as in iteration 9, only the restore of a deleted element with its relationships on the large model (1.11 s) and the duplicate of a view of about forty objects and connections (1.16 s, 1.25 s). The large model imported at its full size this time (67 s).
- **Visual check:** the direct editor over Client's label on the preview (F2, then Escape: the data unchanged), after the earlier checks of the selection and menu, the grid, the drop target, the palette, and a drop from the tree.
- **Golden images:** the images of the notation are compared in `pnpm check` (last full run: workset 11, 1361 tests); no notation change in this iteration since workset 6 (`resizedObject`), whose run compared them too.
- **`pnpm check`:** not run again for this workset: no code of the apps or packages changed; the GUI spec is linted, formatted, and type-checked on its own.
- **Preview:** not updated: no change of the apps.
- **HealthyData:** `main` `a7c0f3a`.

## Known limitations and follow-up

- The measured large model is the one the import fits in the app-api's write timeout (`measure-mutations.mjs` falls back to half the size); the import at the capacity budget stays in the backlog.
- The conflict flow covers a move; a conflict on a delete or a reorder takes the same path (`ConflictingChange` of the component), covered by the unit tests of the editing context.

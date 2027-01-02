# Commit summary: the menus offer Order ▸ by a new object that is not shown yet (#507)

Closes #507.

## Scope

A view shows a new object only after the answer and the next read. Order ▸ and Delete from View (keep children) already count it when they are made (issue #476), but the menus offered them by what was shown. So right after a paste, Bring to Front of the object in front was not offered, although the pasted object would come before it. Both shells now offer the entries that Archi offers.

## Changes

- `packages/editing/src/adds-objects.ts`: `containersAddedTo` tells at the end of which containers an operation adds objects.
- `apps/web/src/views/viewEdits.ts`: the view's own edits that add objects, which it counted already, now name their containers, and `addsInto` tells whether one of them adds to a container. They count from when they are asked for until the view has read itself after the answer, or the edit ends without an object.
- `ViewEditor.tsx` and `TouchView.tsx`: Bring to Front and Bring Forward of the object in front, and Delete from View (keep children) of a container that is shown empty, go by it. Each shell has its own menu, and both are changed.
- `clipboardEdits.ts`: a paste names the view itself, where its objects go, as in Archi.
- ADR-0014: the known limitation is now the rule, with what was not chosen. `docs/testing.md` names the tests.

## Archi

Nothing ported. The entries follow `ObjectPositionAction` (forward when the object is not the last child) and `DeleteContainerAction` (a container with children), which see a new object at once.

## Tests

- `apps/web/test/addedObjects.test.tsx`: what the menu offers after a paste, a note in a group, a drop from the model tree, a note in an empty element, and a refused paste; for the object in front of the view and the one in front of a group.
- `apps/web/test/touchMenus.test.tsx`: the same after a paste, a note in an empty element, and `⊕`'s new element in the touch shell.
- `packages/editing/test/adds-objects.test.ts`: the containers of each form of an operation.
- Parts of the change were taken out in turn, and a test failed each time. The container of a drop from the model tree was not among them: its test came with the review fixes.

## Validation

- `pnpm check`: run with the review fixes, whose summary is `commit-summary-507-review-fixes.md`.
- Not run here: the smoke suite and the GUI flows, which run in the pull request's CI. No flow opens Order ▸ before the view has read a new object. So no Trilibre commit was used.

## Known limitations

- The menus do not count what comes by an import, another tab's change, or the Undo of an edit made outside the view before it is read, as none of these names the container. Nor do they count what is done after the new object, such as an Undo of it or another object brought in front of it. ADR-0014 names the cases. No work is planned for it: the next read of the view ends it.

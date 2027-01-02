# Commit summary: the review fixes of the menus and a new object that is not shown yet (#507)

## Scope

The review of this issue's change (correctness, security, tests, and documentation, by one reviewer) left six findings. Three are fixed in the code and one in the tests. Two are cases that the menus do not count, which ADR-0014 now names.

## Changes

- `apps/web/src/views/viewEdits.ts`:
  - **A drop from the model tree that only connects what the view shows** no longer has Bring to Front offered for the object in front. Once an edit is handed over, its containers come from the operation itself (`containersAddedTo`).
  - **A drop or an add to a container that has gone** counts for the view, where its objects go.
  - **A refused edit** counts no more from its refusal on, and not only after the next read.
- `apps/web/test/addedObjects.test.tsx`: a drop into a group, which no test held, while it reads the relationships and once it is stored; a drop that only connects; and the refused paste before the next read. `touchMenus.test.tsx`: an add to an element that someone else deleted while the picker was open. Each fails without its part of the change.
- ADR-0014: when the entries stop, and the cases that they do not count.

## Not fixed

- **Send to Back of an object that is shown alone** and was brought in front of the new one is not offered until the view has read itself, and Bring to Front still is. The same holds for an object nested there after the new one.
- **After Delete from View (keep children) of the container** that got the new object, or after an Undo of the new object, the menus go by what is shown, and by the edit as it was asked for.
- **A Redo of an object that the view never showed** is not counted until the next read.

To count these, the menus would need the order that the app-api will store, worked out in the web. Order ▸ itself reads it, and is made on the view as stored in each case. No work is planned for it, as the next read of the view ends it.

## Archi

Nothing ported.

## Validation

- `pnpm check`: 10,044 tests passed (4 skipped), and the 32 of the performance suite.
- Not run here: the smoke suite and the GUI flows, which run in the pull request's CI. So no Trilibre commit was used.

## Known limitations

Those under "Not fixed".

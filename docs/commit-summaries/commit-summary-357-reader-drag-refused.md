# Commit summary: a reader's drag from the model tree is not started, and a view does not take one

Closes #357.

## Scope

A user who may only read a model could start a drag in the classic shell's model tree and drop it on an open view or on a folder of the tree. The view took the drop, read the relationships of what was dropped for the edit, and only then was the edit refused with the reader's message; a drop on a folder read the versions of the moved objects first, and opened the folder. Nothing unstored showed (#300), but the reader was offered a gesture that could not succeed, and the web made reads for it.

Whether the user may edit comes from the app-api's `access` answer on the model, as the workbench context's `canEdit` already holds it for the palette, the menus, and the keys; the web follows it and decides nothing itself. Not included: the reader rules of keys and menus (#306).

## Changes

- **`apps/web/src/workbench/tree/move.tsx`** (`useTreeDrag`, shared by the model tree and the filtered tree): `canDrag` and `canDrop` are false when the user may not edit the model. headless-tree then cancels the browser's drag at its start, so the drag carries nothing to a view, and a drop on a folder moves and opens nothing. `canDrop` is checked again at the drop, so a drag that an editor started and that ends after the role became `reader` (the model's event stream, ADR-0019) moves nothing either.
- **`apps/web/src/workbench/views/ViewEditor.tsx`:** the view takes a drag of the tree only from a user who may edit. For a reader, the drag over the view sets the drop effect to `none`: the dock around the view takes every drag over its panels (it prevents the default of each `dragover`), so not taking the drag is not enough to make the browser refuse it; with `none` the browser shows that nothing drops there and sends no drop. A drop that arrives all the same is ignored, before any read. This covers a drag of the model's objects from another window's tree, and from another model's tree, which the view ignored already.
- **The touch shell** was checked and needs no change: the folder view shows a reader no drag handles (`Browse.tsx`), its drop beside the folder view takes nothing from a reader (`TouchModel.tsx`, `outside.at`), and "Add to Current View" and the picker end before any read for a reader (`TouchView.tsx`).
- **Tests:**
  - `apps/web/test/readOnly.test.tsx`: the test that expected a reader's drop on a view to be refused with the message after its reads is replaced by two. The first: a reader's drag start on a tree row is cancelled and carries no data; a view sets the drop effect `none` for a drag of the model's objects, and a drop sent all the same adds nothing, sends no operation, reads no concept, and gives no message. The second: a reader's drag of Client from Actors to Processes is not started, and its drop moves nothing, reads nothing, and leaves the folder closed; then an editor starts the same drag, which the folder takes, is made a reader before the drop, and the drop moves and reads nothing.
  - `apps/web/test/touchMenus.test.tsx`: a reader's folder view has no drag handles (the editor's handles are tested in `touchModel.test.tsx`).
  - `tests/gui/specs/read-only.spec.ts`: the reader drags Customer from the tree onto the view, and Asset Management from Functions onto Processes: no figure added, the folder stays closed, the row stays, no concept read and no operation sent, and no message. `docs/testing.md` describes the new step.

## Archi sources

None ported. Archi has no reader; its tree's drag (`TreeModelViewerDragDropHandler`) and the view's drop (`ArchimateDiagramTransferDropTargetListener`) are unchanged in what they do for an editor.

## Validation

- The new tests fail without the fix: without `canEdit` in `canDrag`, both new component tests fail (the drag start is not cancelled); without it in `canDrop` only, the test of the role that changes during the drag fails (the drop moves); without `canEdit` in the view's `acceptsDrag`, the first test fails (the drop is taken and reads); without the drop effect `none`, the first test fails on it. In `touchMenus.test.tsx`, showing the handle without `canEdit` in `Browse.tsx` makes the new assertion fail.
- Targeted: `readOnly.test.tsx`, `touchMenus.test.tsx`, `views.test.tsx` (an editor's drop from the tree and its drag start), `move.test.tsx`, and `touchModel.test.tsx` pass.
- `pnpm check`: passed (348 test files, 5109 tests passed, 2 skipped; the scripts' 20 tests).
- Smoke stack, fresh, HealthyData at `f6071c6` (`origin/main`): `pnpm smoke:integration` 163 of 163; GUI `diagram-editing.spec.ts` (an editor's drop from the tree on the view) and `editing.spec.ts` (an editor's move by a drag onto a folder): 18 passed. `read-only.spec.ts` first timed out on its new step, which dragged from Actors, a folder long enough that the virtualised tree had Processes out of its rows; the step now drags from Functions, as the editor's spec does, and on a second fresh stack (HealthyData `f6071c6`, `pnpm smoke:integration` 163 of 163) `read-only.spec.ts` passed. The GUI step was not run against the code without the fix; without it the drop on the view reads the dropped element's relationships, which the step counts. Not run: the rest of the GUI suite (CI) and the comparison with Archi's images (no drawing changes).

## Known limitations

- An editor's view still takes a drag of another model's tree over it, and the drop then adds nothing, as before this change; Archi refuses such a drag while it is over the view. The data of a drag can only be read at its drop, but its types can be read while it is over the view, so the tree's drag start could add a type that names the model; that is #414.

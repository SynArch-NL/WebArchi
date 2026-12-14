# Commit summary: a view refuses a drag from another model's tree while it is over the view

Closes #414.

## Scope

An editor's classic view took a drag from the model tree of another model (another window or tab with another model open) while the drag was over it: it showed the move cursor, and only the drop added nothing, because the drop compares the model in the drag's data. Archi refuses such a drag already then: `AbstractDiagramTransferDropTargetListener.isEnabled` checks that the dragged selection is of the view's model. A browser lets a target read a drag's data only at its drop, but its types also while the drag is over it, so the tree's drag now names its model in a type.

Comparable places, checked: a drop on a model tree from another model's tree is refused already, as the tree takes no drag that did not start in it (#428), and the touch shell has no browser drag between models (its folder view's handles drag within its own model, and it adds to a view through its own picker and "Add to Current View", with its own model).

## Changes

- **`packages/editing/src/tree-drop.ts`:** `treeDragModelFormat(modelId)`, the type that names a drag's model (`application/x-webarchi-model.` with the ID as the hexadecimal digits of its UTF-8 bytes, because the browser lowercases a type and IDs that differ only in case must stay apart), and `isTreeDragOf(types, modelId)`, whether a drag's types are the tree's objects of that model.
- **`apps/web/src/workbench/tree/move.tsx`:** `nameModelOfDrag` adds that type to a drag that carries the tree's objects. headless-tree sets one type of its own at the drag start (`createForeignDragObject`), so **`TreeRows.tsx`** calls it on the element around the rows, after the row's own drag start; a drag that the tree cancelled (a reader's, #357) carries no objects and gets no model either. Both the model tree and the filtered tree use these rows.
- **`apps/web/src/workbench/views/ViewEditor.tsx`:** the view takes a drag only when its types are this model's tree's (`isTreeDragOf`), for an editor. Any other drag of a tree, a reader's or another model's, gets the drop effect `none` while it is over the view, so the browser shows that it does not drop and sends no drop. A drop that arrives all the same is not taken, and `dropAt` still compares the model in the drag's data.
- **Tests:**
  - `packages/editing/test/tree-drop.test.ts`: the type names the model in lowercase, IDs that differ only in case get different types, and `isTreeDragOf` needs both the objects' type and the model's.
  - `apps/web/test/views.test.tsx`: a new test drags objects of another model's tree over the Layered View: the drop effect is `none`, and the drop sent all the same adds nothing; a drag of this model's tree is then taken with the move effect and its drop adds the element. The test of the tree's drag start now also expects the model's type, and the drag data of the existing drop tests carries it, as the tree's drag does.
  - `apps/web/test/readOnly.test.tsx`: the drag data of a drag of the model's tree carries the model's type, and an editor's drag start carries both types.

## Archi sources

None ported. The behaviour follows `com.archimatetool.editor.diagram.dnd.AbstractDiagramTransferDropTargetListener` (`isEnabled`, `isSelectionFromSameModel`).

## Validation

- The new tests fail without the fix: with the view's `acceptsDrag` back on the objects' type alone, the new test in `views.test.tsx` fails (the drop effect is `move`, not `none`); without `nameModelOfDrag` in `TreeRows.tsx`, the drag-start tests in `views.test.tsx` and `readOnly.test.tsx` fail (no model type).
- Targeted: `packages/editing/test/tree-drop.test.ts`, `apps/web/test/views.test.tsx`, and `apps/web/test/readOnly.test.tsx` pass.
- `pnpm check`: passed (387 test files, 5779 tests passed, 2 skipped; the scripts' 32 tests).
- Smoke stack, fresh, HealthyData at `7befee5` (`origin/main`): `pnpm smoke:integration` 169 of 169; GUI `diagram-editing.spec.ts` (an editor's drop from the tree on the view, in a real browser drag) and `read-only.spec.ts` (a reader's drag refused): 12 passed.
- Not run: the rest of the GUI suite (CI), and the comparison with Archi's images (no drawing changes). No GUI test drags between two models, since the GUI suite cannot hold a drag across two pages; the component test covers it.

## Known limitations

- A drag of objects started in an older tab, from before this change, carries no model and is refused by a view until that tab is reloaded.

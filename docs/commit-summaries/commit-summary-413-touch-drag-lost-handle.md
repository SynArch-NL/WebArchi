# Commit summary: a touch handle drag that loses its handle ends and leaves no label (#413)

Closes #413.

## Scope

In the touch shell's folder view (`apps/web/src/touch/Browse.tsx`), a drag by a row's handle captures the pointer on the handle, and ends at the handle's release, cancel, or loss of the capture. The handle shows only while the user may edit the model and the item can be moved. When the role became reader during a drag (a grant taken away, which the model's event stream reports, ADR-0019), the handle went with its pointer capture. A browser sends the loss of the capture of a removed element to the document, not to the element, so none of the handle's events reached the folder view, and `dragging` was never cleared: the drag's label under the finger and the marker of the folder under it stayed until the folder view closed. Nothing was moved or read, as the release had no handler left. A drag whose item left the list (a live update) already ended (#194).

## Changes

- **`apps/web/src/touch/Browse.tsx`:** the effect that ended a drag whose item left the list now ends every drag whose handle went: the item left the list, the user may no longer edit the model (`canEdit`, from the app-api's `access` answer), or the item can no longer be moved (`canMove`, as its row's handle). The drag ends without a move, so its label and its marker go. The web decides nothing new: the condition is the one that shows the handle.
- **`apps/web/test/touchModel.test.tsx`:** a new component test. An editor drags Client by its handle in Business ▸ Actors over the crumb of Business, which shows the label and the marker; the model is then read again with the reader's access after the event stream's `access` event. The handles go, and with them the label and the marker; the finger's release, which reaches the document only, sends no operation.

Comparable places, checked:

- **The classic tree's drag** (`apps/web/src/workbench/tree/move.tsx`) is the browser's own drag and drop: the dragged row stays for a reader, so the drag ends with its `dragend`, and its drop on a folder is refused after a role change since #357. No change.
- **The diagram's gestures** (`packages/diagram/src/dom.ts`) capture the pointer on the view's SVG, which stays; `setReadOnly` cancels a gesture under way when the role changes. No change.
- **The sheet's swipe** (`apps/web/src/touch/sheetSwipe.ts`) captures on the sheet's head, which does not depend on the role. No change.
- **The outline's pan** (`apps/web/src/workbench/views/OutlinePanel.tsx`, classic shell) captures on its thumbnail, which does not depend on the role and changes nothing in the model. No change.

## Archi sources

None ported. Archi has no touch shell and no reader.

## Validation

- The new test fails without the fix (the label stays); it also fails with the fix but without `!canEdit` in the effect's condition.
- Targeted: `touchModel.test.tsx` and `touchMenus.test.tsx` (a reader's folder view has no handles): 40 tests pass.
- `pnpm check`: passed (387 test files, 5,778 tests passed, 2 skipped; the scripts' 32 tests).
- Smoke stack, fresh, HealthyData at `7befee5` (`origin/main`): `pnpm smoke:integration` 169 of 169; GUI `touch-shell-model.spec.ts` (the folder view's handle drag onto a subfolder and out onto a view): 11 passed. Not run: the rest of the GUI suite (CI) and the comparison with Archi's images (no drawing changes). The new case is not in a GUI spec: a role change during a drag needs a second session that takes the grant away, which the component test covers.

## Known limitations

None known.

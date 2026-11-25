# Commit summary: Delete from View (keep children) and the zoom's steps shared by both shells (#200, workset 1)

## Scope

This is the first workset of #200, on the branch `feat/200-touch-menus-complete` from `main` at `391d8f6`, the merge of #199. The touch shell's menus get the entries that they still lack. Two of them are the classic view editor's own logic, which this workset moves to shared modules without a change of behaviour:

- Delete from View (keep children);
- the zoom's steps.

## Changes

- **Delete from View (keep children)** moves from `workbench/views/ViewEditor.tsx` to the shared arrangement of a view (`views/arrangeEdits.ts`, `deleteKeepChildren`), unchanged. It is Archi's DeleteContainerAction: the children of every selected container move to its container, at the same place on the canvas, and the container leaves the view, as one compound of `reparentComponents` and `delete`.
- **The zoom's levels and steps** move to `views/zoom.ts` (`ZOOM_LEVELS`, `zoomStep`), unchanged. The classic toolbar's Zoom In and Zoom Out use them.

## Behaviour

Nothing can be observed in the classic shell: the moved code is the editor's own.

## Archi sources

Nothing is newly ported. The moved code keeps its references: DeleteContainerAction in `archi-master/com.archimatetool.editor/src/com/archimatetool/editor/diagram/actions/`, and the zoom levels of the editor's zoom.

## Validation

- **`pnpm check`** passed: 3111 unit tests, with 1 skipped, and the performance tests. The classic view editor's tests (`views.test.tsx`, `viewMenu.test.ts`), with Delete from View (keep children) and the zoom, pass unchanged.
- **The smoke stack and the GUI suite** run on the next workset, which ends the pull request. The full suite there covers the classic shell's flows of these two, Delete from View (keep children) and the toolbar's zoom.

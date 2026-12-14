# Commit summary: a reader drags no row of the Properties tab

Closes #412.

## Scope

A user who may only read a model could still drag a row of the Properties tab's user properties; the drop then ran the move, and the command stack refused it with the read-only message. That is the symptom that #357 removed from the model tree and the classic view: a gesture that the app-api's `access` answer already says cannot succeed was offered, tried, and refused. The web follows the workbench context's `canEdit`, which comes from that answer, and decides nothing itself.

Not included: other gestures of a reader in the Properties tab (a double click on a cell, the Name header's sort), which the panel's disabled fieldset already holds for a reader (#300), and the comparable drags named below, which needed no change.

## Changes

- **`apps/web/src/workbench/properties/PropertiesTab.tsx`:** a reader's rows are not draggable; a drag start that arrives all the same is cancelled and carries no data; a drag of rows over the table is not taken and gets the drop effect `none`, as #357 does for the view; and the drop moves nothing for a reader, checked at the drop, so a drag that an editor started and that ends after the role became `reader` (the model's event stream, ADR-0019) sends nothing and shows no message. An editor's drag is unchanged. The header comment says so.
- **`apps/web/test/propertiesTab.test.tsx`:**
  - "drags no row for a reader": the rows are not draggable, a drag start is cancelled and sets no data, a drag of rows is not taken (drop effect `none`, no drop marker), and a drop sends no operation and shows no message.
  - "moves nothing when the user becomes a reader during the drag": an editor's row is draggable and the drag starts; the user is made a reader before the drop; the drop sends nothing and shows no message.
  - The editor's existing drag test also checks that the row is draggable.
- **Comparable drags that reorder or move, checked and unchanged:** the classic shell's model tree and the view's drop of it (#357, `apps/web/src/workbench/tree/move.tsx`, `apps/web/src/workbench/views/ViewEditor.tsx`); the palette, which a reader is not shown (`apps/web/src/workbench/views/ViewEditor.tsx`); the outline, whose drag pans the view and edits nothing (`apps/web/src/workbench/views/OutlinePanel.tsx`); and the touch shell's folder view, which shows a reader no drag handles (`apps/web/src/touch/Browse.tsx`; its handle drag itself is #413).

## Archi sources

None ported. Archi has no reader; its UserPropertiesSection's row drag is unchanged for an editor.

## Validation

- The new tests fail without the fix, one mutation at a time: without `canEdit` in the row's `draggable`, without the cancelled drag start, or without the drop effect `none` over the table, the reader's test fails; without the check at the drop, both new tests fail (the drop shows the read-only message).
- Targeted: `apps/web/test/propertiesTab.test.tsx`, 18 of 18.
- `pnpm check`: 5,779 unit tests passed and 2 skipped, and the scripts' 32 tests passed.
- Smoke on a fresh stack, HealthyData `7befee5` (`origin/main`): the integration smoke passed 169 of 169 steps, and the GUI specs `editing` and `read-only` passed.

## Known limitations

- Outside this issue's scope, which names the drags that reorder or move: the image preview of the Properties panel (`apps/web/src/workbench/properties/figureImageSections.tsx`, `ImageChooser`) takes a dropped image file and opens the gallery with a double click without following `canEdit`, so a reader's drop there reads the file, sends a dry run of its `addImage`, and is refused. It is reported for an issue of its own.

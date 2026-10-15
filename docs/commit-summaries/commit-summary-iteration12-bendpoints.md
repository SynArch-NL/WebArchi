# Commit summary: iteration 12, bendpoints

## Scope

Workset 7 of iteration 12 adds the editing of a selected connection's bendpoints in a view:

- the handles of a selected connection as Archi draws them;
- creating and moving a bendpoint by a drag, snapped to the grid;
- deleting a bendpoint by dragging it into line with its neighbours;
- Delete Bendpoints in the context menu.

Each change is one `setBendpoints` (workset 3) with Archi's label. There are no handles under Manhattan. The workset also fixes the order of the delete group of the view menu, which iteration 11 had wrong.

## GUI slice

- **Screen intent:** the modeller bends a connection to route it around objects, and straightens it again, as in Archi.
- **Archi's behaviour** (Archi's own code, MIT; GEF's `BendpointEditPolicy` and `ConnectionBendpointTracker` are EPL, and only their behaviour is rebuilt):
  - **the handles** (`ExtendedBendpointEditPolicy`, Archi's circles of September 2025): a selected connection along its bendpoints shows a creation handle in the middle of every segment and a move handle at every bendpoint.
    - A creation handle has a diameter of 6: white, with a black border for the primary selection and a grey one otherwise.
    - A move handle has a diameter of 9, black with a white border, for the primary selection, and of 8, white with a grey border, otherwise.
    - The ends keep the square handles of GEF's connection endpoints.
    - Under Manhattan there are no bendpoint handles (`DiagramConnectionEditPart.refreshBendpointEditPolicy`).
  - **a drag of a creation handle** inserts a bendpoint at its place in the list (`CreateBendpointCommand`, "Create Bendpoint"). **A drag of a move handle** moves the bendpoint (`MoveBendpointCommand`, "Move Bendpoint"). A click without a drag changes nothing.
  - **a bendpoint is stored as offsets** from the reference points of the ends: the centre of an object, the middle of a connection (`ManualBendpointEditPolicy`).
  - **snapping:** the bendpoint snaps to the grid when snapping is on, unless Alt is held (`ExtendedConnectionBendpointTracker`).
  - **a moved bendpoint goes** (`DeleteBendpointCommand`, "Delete Bendpoint") when it comes within 7 pixels of the line between its neighbours, inside their box widened by 7. When the neighbours line up horizontally or vertically, the box alone decides (GEF's `BendpointEditPolicy`).
  - **Delete Bendpoints** (`DeleteBendpointsAction`) appears in the context menu only when a selected connection has bendpoints, also under Manhattan.
  - **the delete group** of the context menu is Delete, Delete from Model, Delete from View (keep children), and Delete Bendpoints (`AbstractDiagramEditorContextMenuProvider`, `ArchimateDiagramEditorContextMenuProvider`). Archi inserts Delete from Model after Delete once the container action is there, so it comes before it.
- **Contract matrix:** every change is `setBendpoints` with the connection's version as read. A conflict answers 409 and the view is read again, as for a move.

## Deviations from Archi

- **No change is stored during the drag.** The drag changes the local scene, and its release is one operation, as every gesture is (ADR-0008). A read of the view that comes during it waits for its end.
- **The pointer is the browser's** `move` cursor over a bendpoint handle.

## Main changes

- **`packages/notation`:**
  - `endReferences`: the reference points of a connection's ends;
  - `bendpointFrom`: a bendpoint at a point, in whole offsets;
  - `withBendpoints`: the scene with a connection's new bendpoints, routed again with what is attached to it.
- **`packages/diagram`:**
  - `bendpointHandles` and `bendpointHandleAt`, and `straightens`;
  - the bend gesture in `dom.ts`, reported through `onChange` as a move is;
  - the handles of a selected connection in an editable view: its ends and its bendpoint handles (`data-bendpoint`);
  - a read-only view keeps a handle at every point.
- **`apps/web`:**
  - `ViewEditor.tsx`: the connections whose bendpoints a gesture changed are one `setBendpoints`, labelled Create, Move, or Delete Bendpoint for one bendpoint, and the context menu's Delete Bendpoints;
  - `viewMenu.ts`: Delete Bendpoints, and the delete group in Archi's order;
  - `i18n/en.ts`: the labels.

## Tests

- **`packages/diagram/test/interactions.test.ts`:** the handles of a bent connection, none under Manhattan or on a hidden connection, the handle at a point, and the straightening with its box, its line, and the neighbours in a row.
- **`packages/diagram/test/dom.test.ts`:**
  - a drag of the middle of a segment adds a bendpoint at the pointer, and a drag of it back into line takes it away again;
  - a click on a handle adds nothing;
  - an editable view shows the ends with square handles.
- **`packages/notation/test/scene.test.ts`:** the references of an object's and a connection's ends, a bendpoint in whole offsets, and a route along it that the connection attached to it follows.
- **`apps/web/test/viewMenu.test.ts`:** the delete group in Archi's order, and Delete Bendpoints only for a connection with bendpoints.
- **`tests/gui/specs/connections.spec.ts`:**
  - a new connection's creation handle dragged adds a bendpoint ("Undo Create Bendpoint");
  - the move handle dragged moves it ("Undo Move Bendpoint");
  - Delete Bendpoints in the menu removes it, and the undo restores it;
  - the export passes Archi's checker;
  - the loop of workset 5 shows its ends and three move handles.

## Validation

- **Checks:** `pnpm check` passed in full: `pnpm test` (1484 tests in 125 files), `pnpm test:performance` (6 tests), and the generators, typecheck, lint, format, and dependency rules.
- **GUI:** the connections spec passed (6 flows) on the smoke stack rebuilt with this workset.
- **Specs not run:** the other GUI specs count the handles of objects only, which did not change. They were not run for this workset; the full suite runs at the close.
- **Smoke tests:** not affected. `setBendpoints` has its smoke step since workset 3.
- **Preview:** rolled out with `pnpm stack:preview:update`, on HealthyData `main` `a7c0f3a`.

## Known limitations and follow-up

- **The bends of draw2d's FanRouter,** which are not user bendpoints, come with the router in workset 9. Archi gives every segment of such a bend a creation handle that inserts at the start.
- **The end handles of a selected connection** take a gesture in workset 8 (reconnect).

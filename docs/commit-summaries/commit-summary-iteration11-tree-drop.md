# Commit summary: iteration 11, dragging from the model tree into a view

## Scope

Workset 8 of iteration 11 (basic diagram editing), on the branch `iteration11`: the objects of the model tree can be dragged onto an open view of the same model. Elements become objects, relationships become connections (bringing the ends the view lacks), and views become references, placed as Archi places them and with the connections of the dropped elements to the shown objects, as one `addComponents` (workset 3) under Archi's label "Add Elements".

## GUI slice

- **Screen intent:** the modeller drags a selection of the tree onto the canvas, also into a group or an element, and the view shows the dropped objects where they landed, connected to what the view already shows; with Ctrl held the drop is a copy and brings no connections to the dropped elements (Archi's help `view_addexisting`); the dropped objects are selected; Undo removes them again. Archi's behaviour (below) is the reference.
- **Information architecture:** the same drag as the moves within the tree (iteration 10): headless-tree's drag keeps the drop on a folder, and the browser's drag data carries the objects under the app's own type `application/x-webarchi-objects` (the model ID, and the ID, kind, and class of every object); the canvas accepts the drag of its own model and shows the move or copy cursor of the browser.
- **Contract matrix:** one `addComponents` with the objects in the container under the pointer (`ComponentContainer`, bounds relative to it), the references, and the connections in the component of their source; no versions, since nothing existing changes. The relationships of a dropped element come from the "Model Relations" read model (`/concepts/:id/relations`), the ends of a dropped relationship from the concept read model; both are GET requests, read before the operation.

## Archi sources

Archi's own code (MIT), whose behaviour is rebuilt, and GEF's (EPL), described only:

- `diagram/policies/ArchimateDNDEditPolicy`: `getElementsToAdd` (the elements; a relationship between elements with its missing ends, `addRelationshipConcepts`; a relationship to or from a relationship only when that relationship's connection is shown and not hidden; a view other than the target as a reference; folders and the objects of another model left out), the placement (150 apart, wrapped after 400 from the drop point into rows 100 apart, the references after the elements), the connections of the dropped relationships between every shown source and target that lack one, and the connections of the added components for all their relationships to shown components, unless the drop is a copy (`ADD_ELEMENT_CONNECTIONS`, set by `dnd/ArchimateDiagramTransferDropTargetListener` from `DND.DROP_COPY`); `Messages.ArchimateDNDEditPolicy_0` "Add Elements".
- `diagram/ArchimateDiagramModelFactory.createDiagramModelArchimateObject`: a dropped element's object has the default size of its figure.
- `views/tree/TreeModelViewerDragDropHandler`: the drag of the tree carries its selection (`LocalSelectionTransfer`); the moves within the tree are iteration 10.
- GEF's `AbstractTransferDropTargetListener` and the container's `getTargetEditPart` (EPL): the drop lands in the container under the pointer.

## Main changes

**`apps/web/src/workbench/views/treeDrop.ts` (new):** `TREE_DRAG_FORMAT` and `draggedObjects` (the drag data, or nothing for another drag), and `dropPlan`, a pure function of the dragged objects, the scene, the container under the pointer, the drop point, the known relationships, and whether the drop is a copy, to the `addComponents` and the IDs of the new objects; nothing when the drop adds nothing (a folder, a relationship whose connection is shown already, the view itself).

**`apps/web/src/workbench/tree/move.tsx`:** `draggedData`, and headless-tree's `createForeignDragObject` in `useTreeDrag`: the drag of the tree also puts the objects in the browser's drag data, as a move or a copy (`effectAllowed: 'copyMove'`).

**`apps/web/src/workbench/views/ViewEditor.tsx`:** the canvas accepts the tree's drag (`dragover` with the move or copy effect) and, at the drop, reads the relationships of the dropped elements and the ends of the dropped relationships through the query client, plans the drop at the point and in the container under the pointer, and runs it under "Add Elements"; the new objects are selected once the view is read again, also after a redo (`pendingSelect` holds several now).

**`packages/diagram/src/dom.ts`:** `pointAt` (a point of the window in the model's coordinates) and `containerAt` (the container that takes a drop there) on the engine's API, for the editor.

**`apps/web/src/i18n/en.ts`:** "Add Elements".

**Tests:**

- `apps/web/test/treeDrop.test.ts` (new): the plan on the Layered View of the fixtures: an element at the drop point with its default size and its connections to the shown objects; none as a copy; the placement of several, wrapped; a relationship with its missing end, also as a copy; nothing for a shown relationship or a folder; a view as a reference but never the view itself; into a container with relative bounds; and the drag data read, with other drags refused.
- `apps/web/test/views.test.tsx`: a drop of Customer on the Layered View sends one `addComponents` with the object and five connections and offers "Undo Add Elements"; a copy sends the object alone, and a drag of another model is ignored; a drag of a tree row puts the objects of the model in the drag data. The drag events are dispatched natively, since testing-library copies the drag data into a read-only `DataTransfer`.
- `tests/gui/specs/diagram-editing.spec.ts`: Customer dragged from the tree onto the Layered View of an imported copy, shown and selected with new connections, and undone.

## Deviations from Archi

- **The ARM question** on a drop into an element (`createRelationWhenAddingModelTreeElement`, `CreateNestedArchimateConnectionsWithDialogCommand`) is iteration 12 with the other relationship dialogs.
- **A selection with a folder** drags in Archi too, but the folder adds nothing to a view; WebArchi does the same. The model and the top-level folders cannot be dragged at all (iteration 10).
- **The drop between browser windows:** the drag data names the model, so a drop on a view of another model, or from another window of the same model, is refused or accepted by the model ID alone; Archi compares the model objects.

## Validation

- **`pnpm check`:** passed: generation, typecheck, lint, formatting, architecture, 1340 unit tests in 114 files (the 8 of the drop plan and the 27 of the views among them), and the 6 performance budgets.
- **GUI tests:** the five flows of `diagram-editing.spec.ts` (5 of 5) on the smoke stack, rebuilt with this web app (`pnpm stack:test:up`), with the Chromium of Playwright's cache (`WEBARCHI_CHROMIUM`); the full run was last done in workset 7 and nothing else of the GUI changed.
- **Integration smoke:** not run again: no app-api, contract, fixture, or semantic change since workset 3.
- **Visual check:** Customer dropped from the tree on the Layered View of an imported copy on the smoke stack: the object at the drop point with the default size of a business role, its connections to the shown services and applications, and the object selected (the copy deleted again).
- **Preview:** updated with `pnpm stack:preview:update`, install profile `demo` and its data kept.
- **HealthyData:** `main` `a7c0f3a`.

## Known limitations and follow-up

- The drag shows the browser's default drag image of the row, not Archi's icons of the selection.
- A relationship dropped alone whose connection cannot be drawn because an end is a relationship without a shown connection is silently left out, as Archi leaves it out.

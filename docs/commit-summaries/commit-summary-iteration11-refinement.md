# Commit summary: iteration 11, refinement

## Scope

Workset 1 of iteration 11 (basic diagram editing, phase C, milestone M2), on the branch `iteration11` from `main` at `25c0bea`, which the user asked for on 2026-10-13 after the merge of iteration 10. The iteration is refined into thirteen worksets. Documentation only.

## Sources studied

- **The agreements:**
  - `AGENTS.md` and `docs/development-agreements.md`: the GUI slice protocol (§11), mutations and undo (§7), the budgets (§9), and the GUI tests on the smoke stack;
  - ADR-0008 (diagrams as triples; a drag or resize is one operation when the gesture ends), ADR-0012 (the own engine; editing as pure transitions with DOM tests), and ADR-0014 (one operation route, conflicts per object, the inverse of every operation);
  - `docs/archi-analysis.md` §3.3, §4.3, §4.4, §4.7, §4.12, and §4.13, and the iteration 11 entry of the development plan.
- **WebArchi today:**
  - `packages/diagram` (`dom.ts`, `interactions.ts`, `viewport.ts`): a read-only mount with d3-zoom, linear hit testing, a selection layer with GEF-like handles, and the drag and connect gestures of the iteration 6 spike, unused by the web app;
  - `packages/notation` (`scene.ts`, `geometry.ts`, `figures.ts`): absolute bounds from Archi's integer geometry, `defaultSize` per kind, `moveObject` with incremental routing, `containsBounds`;
  - `apps/web`: `ViewEditor.tsx` remounts the engine on every new scene and loses the viewport; the command stack, `EditingContext`, `operations.ts`, `ownVersions.ts`, and `targets.ts` (model, folder, concept, and view targets only); the tree's drag-and-drop stays inside the tree;
  - `apps/app-api`: the operations contract and handlers, `versions.ts` (a version per folder, concept, and view; a component has an Archi ID of its own and is therefore outside its view's version), `deletion.ts` (the cascade to components and `restore` with `container.kind: 'component'`), the view read model (`ViewContent`, without component versions), and the tests (`round-trip.test.ts` enumerates every operation type).
- **Archi sources** (Archi's own code, MIT; `com.archimatetool.editor`):
  - `diagram/ArchimateDiagramEditorPalette`, `AbstractPaletteRoot`, `AbstractDiagramEditor` (the grid, snap, zoom, and action registration), `AbstractDiagramEditorContextMenuProvider`, `ArchimateDiagramEditorContextMenuProvider`;
  - `diagram/policies/**` (`DiagramLayoutPolicy` with its `AddObjectCommand`, `ArchimateDiagramLayoutPolicy`, `ArchimateContainerLayoutPolicy`, `ConstrainedResizableEditPolicy`, `LockedResizableEditPolicy`, `PartComponentEditPolicy`, `PartDirectEditTitlePolicy`, `ArchimateDNDEditPolicy`), `diagram/dnd/**` (`AbstractDNDEditPolicy`, `ArchimateDiagramTransferDropTargetListener`);
  - `diagram/commands/**` (`CreateDiagramObjectCommand`, `CreateDiagramArchimateObjectCommand`, `AddDiagramObjectCommand`, `AddDiagramModelReferenceCommand`, `SetConstraintObjectCommand`, `DeleteDiagramObjectCommand`, `DiagramCommandFactory`, `LockObjectCommand`);
  - `diagram/actions/**` (`DeleteFromModelAction`, `DeleteContainerAction`, `DefaultEditPartSizeAction`, `ObjectPositionAction`, `ResetAspectRatioAction`, `LockObjectAction`, `SelectAllAction`, `ToggleGridEnabledAction`, `ToggleGridVisibleAction`, `ToggleSnapToAlignmentGuidesAction`);
  - `diagram/editparts/ArchimateElementEditPart`, `DiagramModelReferenceEditPart`, `LeafEditPart`, `diagram/directedit/**`, `ui/factory/**` (the default sizes), `preferences/PreferenceInitializer`, `plugin.xml` (the key bindings), `model/archimate.ecore` and `canvas.ecore` (`Lockable`);
  - the help pages `views_working`, `view_addnew`, `view_addexisting`, `view_palette_tools`, `view_palette_creation_tools`, `view_container_nested`, `view_copy_paste_delete`, `view_align_grid`, `view_z_order`, and `view_nav`.
  - **The reference tests:** `SelectAllActionTests`, `DiagramUtilsTests`, and the figure tests. Archi has no tests of its layout policies or of `SetConstraintObjectCommand`; `ArchimateDiagramConnectionPolicyTests` belongs to iteration 12.
- **GEF and draw2d** (`XYLayoutEditPolicy`, `ResizableEditPolicy`, `MarqueeDragTracker`, `SnapToGrid`, `SnapToGeometry`, `AlignmentAction`, `MatchSizeAction`, `GraphicalViewerKeyHandler`) are EPL. Their behaviour is described and rebuilt, not their code.

## Findings

- **Nothing edits a diagram yet, in any layer.** The engine is mounted read-only, the app-api has no operation that addresses a diagram component, and a component has no version of its own. What exists to build on: Archi's geometry is ported, the spike's drag gesture works on a local scene, `delete` already cascades to components, and `restore` already puts components and connections back.
- **Components need targets and versions.** ADR-0014 decides conflicts per object. A component is a resource of its own (`<model>/component/<id>`), so its view's version does not change when it moves. Every view operation therefore names component targets with their expected versions, and the view read model answers the version of every component with the view, so that a drag needs no read before it starts. A component's version covers its own resource and the resources it owns without an Archi ID (its bendpoints and features).
- **Five operations cover Archi's diagram commands of this iteration,** each with its inverse:
  - `addComponents` (`AddDiagramObjectCommand`, `AddDiagramModelReferenceCommand`, `CreateDiagramObjectCommand`): new objects for existing elements, groups, notes, and view references, and connections for existing relationships between shown objects, each in its container with its bounds; inverse `removeComponents`. A new element from the palette is a compound of `createElement` and `addComponents`, as `CreateDiagramArchimateObjectCommand` creates both;
  - `setBounds` ("Move/Resize", `SetConstraintObjectCommand`): the bounds of a selection in one operation, refused when x or y would be negative inside a container; inverse the old bounds;
  - `reparentComponents` (the layout policy's `AddObjectCommand`, "Reparent"): a component into another container with its new relative bounds and position; inverse the reverse;
  - `removeComponents` ("Delete from View", `DiagramCommandFactory.createDeleteDiagramObjectCommand`, `DeleteContainerAction`): with the attached connections and the nested children, or with `keepChildren`, which moves the children to the parent with their absolute offset; the dry run gives the impact; inverse `restore`;
  - `reorderComponents` (`ObjectPositionAction`): the position among the siblings; inverse the old positions.
  - "Delete from Model" from a view is the existing `delete` of the concepts; alignment, same size, and default size are `setBounds`; the name of a group and the text of a note are `rename` and `setContent` on a component target, and the properties of components without a concept are the property operations on a component target.
- **A gesture is one operation when it ends** (ADR-0008): the engine moves the local scene while the pointer moves, sends the operation on release, and the view is read again. The engine must stay mounted across reads, keeping its viewport and selection; today a new scene remounts it.
- **Archi's behaviour, as the worksets will follow it:**
  - **selection:** click selects; Ctrl+click adds or removes; the last selected is the primary selection with dark handles, and Shift+click makes another one primary; two marquee tools: objects only, or objects and connections; Ctrl+A selects all; the background pans with the space bar or the middle button;
  - **the palette:** the selection tools; Relations (the Magic Connector, the relationships, and the Junction); View (Note, Group, Legend, Connection); Specializations; then Other, Strategy, Business, Application, Technology, Physical, Motivation, and Implementation and Migration, each limited to the viewpoint (`VIEWPOINTS_HIDE_PALETTE_ELEMENTS`, on). A click adds at the default size, a drag at the drawn size; a new object is named inline (`EDIT_NAME_ON_NEW_OBJECT`); the tool returns to selection unless chosen with Shift or a double click;
  - **default sizes:** 120 × 55 for elements and view references (`DEFAULT_ARCHIMATE_FIGURE_WIDTH/HEIGHT`), a square of 55 for functions drawn as figure 1, 400 × 140 for groups and grouping, 185 × 80 for notes, 15 × 15 for junctions, which are not resizable (`LeafEditPart`);
  - **moving and resizing:** eight handles; a drag of several objects moves them together; a resize at the north or west edge shifts the children so that none gets a negative offset (`DIAGRAM_OBJECT_RESIZE_BEHAVIOUR` 0); inside a container, x and y stay at or above 0; the grid is 12 px, snapping to it is on, the grid is hidden, and the alignment guides are on (`GRID_SIZE`, `GRID_SNAP`, `GRID_VISIBLE`, `GRID_SHOW_GUIDELINES`);
  - **nesting:** every object except notes and junctions is a container; a drop into one is shown with a highlight and makes the object its child with relative bounds; hidden nested connections follow the ARM rules of §4.4;
  - **dragging from the tree** (`ArchimateDNDEditPolicy`): elements of the same model become objects, placed 150 px apart and wrapped after 400 px with rows 100 px apart; a relationship becomes a connection and brings its missing ends; the connections of a dropped element to shown objects come along unless the drop is a copy (Ctrl on Windows); a view becomes a reference, never of the view itself;
  - **deleting:** Delete from View (Delete) removes the objects with their connections and children, without a question; Delete from View (keep children) re-parents the children; Delete from Model (Shift+Delete) deletes the concepts, after a question when an element is shown elsewhere;
  - **order and position:** Order ▸ Bring to Front, Bring Forward, Send to Back, Send Backward; Position ▸ Align Left, Center, Right, Top, Middle, Bottom, Match Width, Height, Size, each to the primary selection, and Default Size (Ctrl+/);
  - **direct editing:** a single click on the label of a selected object, or F2 or Rename, edits the name; an element's name is the concept's name, so it changes in every view; a double click opens the Properties, and on a view reference the referenced view;
  - **the context menu:** Undo and Redo; Cut, Copy, Paste, Delete, Delete from View (keep children), Delete from Model; Rename, Select in Model Tree, Select Objects of Same Type; Order ▸; Position ▸; the connection router; the viewpoint; Properties.
- **Where WebArchi differs from Archi's desktop:**
  - every gesture is stored when it ends, and another user can move the same object in between: a `setBounds` that meets a changed component gets 409 `ConflictingChange`, which the GUI shows before it reads the view again;
  - the grid, snap, and guide settings live per browser, since WebArchi has no preferences dialog yet;
  - Archi moves and resizes by keyboard through the "." mode of GEF; WebArchi moves a selection with the arrow keys by one pixel, or one grid step with Shift, and stores the move when the keys rest.

## Choices, with a default until the user decides otherwise

- Conflicts are per component, and the view read model carries the version of every component.
- **Locking** is not part of this iteration: in Archi only the canvas classes are `Lockable` (`canvas.ecore`); ArchiMate views have no Lock. It moves to iteration 19 with the canvas.
- **Reset Image Aspect Ratio** applies to images and image fills only; it moves to iteration 13 (the Image tab) with the images.
- **The Legend tool** of the palette waits for the legends (backlog); **the Connection tool** (plain connections to notes and groups), the Magic Connector, the relationship tools, bendpoints, and the ARM dialog on nesting or on a new element in a container are iteration 12.
- Delete from View shows no question, as Archi; Delete from Model shows the impact of the dry run, as iteration 10 does in the tree.
- Keyboard moving uses the arrow keys, not GEF's "." mode.

## Worksets

1. this refinement;
2. the contracts for components: targets, versions in the view read model and `GET .../versions`, and the object operations on component targets (`rename`, `setDocumentation`, `setContent`, the property operations);
3. the view operations: `addComponents`, `setBounds`, `reparentComponents`, `removeComponents`, `reorderComponents`;
4. the editing foundation of the view: the engine kept across reads, component versions in the client, selection with the primary selection, the marquee tools, Select All, the context menu;
5. moving and resizing, with the grid, snapping, and guides, and the arrow keys;
6. nesting and un-nesting;
7. the palette and creating from it;
8. dragging from the model tree;
9. deleting from the view and from the model;
10. order, alignment, same size, and default size;
11. direct editing of labels, and the properties of components without a concept;
12. the acceptance flows, the round trip after the flows, the conflict of two sessions on one object, and the mutation measurements;
13. the close.

## Main changes

- **`docs/todo.md`:** iteration 11 with its worksets and the choices of the refinement; the next step.
- **`docs/development-plan.md`:** the refinement of iteration 11.

## Validation

- **`pnpm format:check` and `git diff --check`:** passed. Documentation only, so no tests were run.
- **Smoke tests:** not affected.
- **Preview:** no update needed for this workset; both stacks were brought to HealthyData `main` `a7c0f3a` in the previous commit.
- **HealthyData:** `main` `a7c0f3a` (`pnpm healthydata:check`: both stacks run it).

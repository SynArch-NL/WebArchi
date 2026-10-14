# Commit summary: iteration 11, nesting and un-nesting

## Scope

Workset 6 of iteration 11 (basic diagram editing), on the branch `iteration11`: a drag drops the selected objects into another object of the view, or out of one onto the view, as Archi nests (`view_container_nested`); the drop ends as a `reparentComponents` of workset 3, with the bounds relative to the new container by Archi's geometry.

## GUI slice

- **Screen intent:** the modeller drags objects into a group or an element to nest them, or out again; the container under the pointer shows as the drop target; Undo puts them back. Archi's behaviour (below) is the reference. The relationship that Archi offers to create on a nesting (ARM) is iteration 12.
- **Information architecture:** the drop target is drawn with a blue line of 2 inside its bounds while the pointer is over it, as Archi's figures show target feedback; a nested object is drawn after its new container, with the container's other objects; a connection between a container and an object nested in it is hidden, as Archi hides it.
- **Contract matrix:** `reparentComponents` (workset 3) for the objects whose container changed, `setBounds` for the others that moved in the same gesture, as one compound when both; the versions of the view read (workset 2).

## Archi sources

Archi's own code (MIT), whose behaviour is rebuilt, and GEF's (EPL), described only:

- `diagram/policies/DiagramLayoutPolicy.createAddCommand` and `ArchimateContainerLayoutPolicy.getAddCommand`: a drop into another container is an add with the bounds relative to it, a negative place put at 0; the nested connections of ARM come with iteration 12.
- `diagram/policies/ContainerHighlightEditPolicy` and `figures/AbstractContainerFigure.drawTargetFeedback`: the container under the pointer shows a blue line of 2 inside its bounds while a move, add, create, or drop is over it.
- GEF's target lookup (EPL): the part under the pointer takes the request, or the nearest ancestor that does; the dragged parts are left out. Notes, view references, and images are no containers (`IDiagramModelContainer`); a junction holds nothing (`LeafEditPart`).
- `model/DiagramModelUtils.shouldBeHiddenConnection`: a connection between a container and an object nested in it is hidden (the notation's `hiddenConnections`, ported in iteration 7).

## Main changes

**`packages/diagram/src/interactions.ts`:** `canHold` (a group, or an object that shows an element other than a junction), `withNested`, `containerAt` (the drop target at a point, leaving the dragged objects out and climbing to the nearest container), and `reparentObjects` (the objects into another container or the view, after the container's objects in the paint order, kept within it, their nested objects along; the hidden connections found again and the connections of the moved objects routed again).

**`packages/diagram/src/dom.ts`:** while dragging, the container under the pointer is the drop target, shown with Archi's highlight (`data-drop-target`); an object stays within its own container only while the pointer is over it, so that it can be dragged out; on the release into another container the objects are reparented before the scene is reported.

**`packages/notation/src/scene.ts`:** `hiddenConnections` exported (workset 5).

**`apps/web/src/workbench/views/ViewEditor.tsx`:** a gesture that changed the container of objects becomes a `reparentComponents` of them with their bounds relative to the new container, with a `setBounds` of the other moved objects in a compound when both; the objects nested in a moved object are compared by their relative bounds, so they are not sent along.

**Tests:**

- `packages/diagram/test/dom.test.ts`: a drag into an object with the drop target shown, the paint order, the hidden nested connection, and the drag out onto the view; the clamp within the own container while dragging inside it, and at the edge of a new one; `containerAt` past a note, a nested object, and the dragged objects; `reparentObjects` into itself changes nothing.
- `apps/web/test/views.test.tsx`: a drag out of a group onto the background as a reparent to the view, with the bounds relative to the view and the version of the view read.
- `tests/gui/specs/diagram-editing.spec.ts`: a drag into another group with the drop target shown and the paint order after it, undo, a drag out to the view, and undo, on an imported copy of Archisurance.

## Deviations from Archi

- **The ARM dialog on a nesting** (a new relationship, or a missing connection) is iteration 12; a nesting moves the object only.
- **A drag out of a container through its edge:** the dragged object follows the pointer out, where GEF also lets it (the drop target is what lies under the pointer).

## Validation

- **`pnpm check`:** passed: generation, typecheck, lint, formatting, architecture, 1324 unit tests in 113 files (the 44 of the engine and the 21 of the views among them), and the 6 performance budgets.
- **GUI tests:** 41 of 41 on the smoke stack, rebuilt with this web app (`pnpm stack:test:up`), with the Chromium of Playwright's cache (`WEBARCHI_CHROMIUM`); the new flow nests a figure in another group with the drop target shown, undoes it, drags it out to the view, and undoes that.
- **Integration smoke:** not run again: no app-api, contract, fixture, or semantic change since workset 3.
- **Visual check:** the drop target's blue line on the preview while a figure is dragged over a group.
- **Preview:** updated with `pnpm stack:preview:update`, install profile `demo` and its data kept.
- **HealthyData:** `main` `a7c0f3a`.

## Known limitations and follow-up

- The drop target follows the pointer, not the dragged object's bounds; GEF does the same.
- A drag that nests some objects and moves others sends a compound: the engine shows them all at once, the undo is one step.

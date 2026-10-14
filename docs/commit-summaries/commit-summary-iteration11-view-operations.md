# Commit summary: iteration 11, the view operations

## Scope

Workset 3 of iteration 11 (basic diagram editing), on the branch `iteration11`: the operations that change the objects of a view, each with its inverse (ADR-0014) and at the granularity of ADR-0008 (a gesture is one operation when it ends): adding objects and connections, moving and resizing, moving into another container, changing the order, and deleting from the view. The GUI follows from workset 4 on.

## Decisions of this workset

- **Delete from View is `delete` with component targets,** not a `removeComponents` of its own as the refinement named it. `gatherDeletion` already takes a component with the objects nested in it and the connections attached to it, as `DiagramCommandFactory.createDeleteDiagramObjectCommand` does; its dry run reports the components as its impact, and its inverse is the `restore` that already puts components back at their places. One operation fewer, with the same behaviour. The refusal of a component in `delete` of workset 2 is lifted; `move` still refuses one.
- **Delete from View (keep children) is a compound** of `reparentComponents` of the children to the parent, with their bounds offset by the deleted object's, and `delete` of the object, as `DeleteContainerAction` chains its commands.
- **`addComponents` is built on the restore builder:** adding is putting new components in a view, as a restore puts deleted ones back, with the same placement, `ObjectExists`, and reference checks. The add builder checks the shape of each component and the rules of the view first, and names the operation in the model's last change.
- **The client gives the places of a reorder** as Archi's `ObjectPositionAction` computes them from the list, since a place is part of a component's version: an edit that renumbers every sibling would conflict on each of them, so the client chooses places that touch as few objects as possible (to the front: after the last; forward: a swap of two).

## Main changes

### app-api

- **The contract** (`operations-contract.ts`): `ComponentContainer` (a view or a diagram object), `Bounds` (relative to the container; -1 is the default size; 0 is refused), and four operations:
  - `addComponents`: components with their container, position, and object (an archimate object with its element, a group, a note, a view reference, or a connection with its relationship, source, and target, whose container is its source), and the places of added connections at their targets; inverse `delete`;
  - `setBounds`: the bounds of several objects in one edit ("Move/Resize", `SetConstraintObjectCommand`; also Default Size, the alignment and Match actions); inverse the old bounds;
  - `reparentComponents`: objects into another container of the same view with their new bounds and place (the layout policy's `AddObjectCommand`); inverse back;
  - `reorderComponents`: the places of objects among their siblings (`ObjectPositionAction`); inverse the old places.
  - `delete` describes Delete from View; a new error code `WrongContainer` (400) for a container that cannot hold an object: a note, a junction, a reference, an image, or another view.
- **The builders** (`operations.ts`):
  - `buildAddComponents`: the shape of every component (a diagram object or connection of the mapping, with an ID, without children or connections of its own, with its `archimateElement`, `archimateRelationship`, or `referencedModel`; bounds in the form of the model, checked), the stored containers and the ends of connections read at once (`byIds`, `ancestry`), the view of each component through added containers (a component nested in itself is `IntoOwnSubtree`), the container able to hold objects (`assertCanHold`: a view, a group, or an object that shows an element other than a junction; Archi's `IDiagramModelContainer` and `LeafEditPart`), the referenced concept or view present and of the right kind (404 `ObjectNotFound`; a reference to its own view is `InvalidObject`), a connection between two components of the same view (`WrongContainer`) that shows a relationship between the concepts they show (`InvalidRelationship`, as `ArchimateDNDEditPolicy` adds connections only between them); then `buildRestore` with `addComponents` as the name of the last change;
  - `buildComponentEdits` for `setBounds`, `reparentComponents`, and `reorderComponents`: every object read with its version (409 with every conflict), connections refused (`NotApplicable`), then per type: bounds checked (no size of 0; x and y at or above 0 in an object, as `SetConstraintObjectCommand.canExecute`); a destination read with its chain up to the view (same view, not into itself or an object nested in it through the moves of the same edit, able to hold), a free place at the end unless the given one is free (the object's own place counts as free when it stays in its container); places unique among the siblings that the edit does not name (`InvalidIndex`). Each object is written as a text operation writes it, with one last change of the model, and the inverse expects the versions produced.
- The OpenAPI snapshot and the generated client are regenerated.

### web

- `ownVersions.ts`: the versions that `setBounds`, `reparentComponents`, and `reorderComponents` expect are found and rebased as those of a field change are; two gestures on one object in a row do not conflict on the client's own first one.

### Tests

- **`apps/app-api/test/view-operations.test.ts`,** new, on the "Goal and Principle View" of Archisurance with a note and a plain connection added:
  - `addComponents`: an object for an element, a group with a note in it, and a view reference in one edit, their versions with the view, the view's own version unchanged, the inverse delete and the redo; a connection for a relationship between two shown objects, and the refusals (a relationship whose ends are not the shown concepts, a target in another view, a container that is not the source); what the view cannot take (`ObjectExists`, a missing element or container, a note as container, children within an object, a reference to its own view, a class that is no component, an ID named twice);
  - `setBounds`: two objects in one edit, the nested objects' versions unchanged, the inverse; a negative place in an object, a size of 0, a connection, an outdated version; a negative place in the view allowed;
  - `reparentComponents`: into another group and back with the connection kept, out to the view with the default size; into itself or below it, into a note, into another view or a component of it, a missing container, an outdated version, and two moves that would nest the groups in each other;
  - `reorderComponents`: to the front and back, a taken place, a connection, and a swap of two in one edit;
  - Delete from View: the dry-run impact with the nested objects and the connection to one of them, the element kept, the restore at the old places; and keep children as a compound, with the children at their absolute bounds and the inverse.
- `round-trip.test.ts`: the four operations among those of every type before the export.
- `tests/integration/operations-smoke.mjs`: a step that adds an object to a view on the smoke stack, moves, resizes, nests, reorders, and deletes it from the view, and undoes it all, with the view as it was.
- `tests/integration/measure-mutations.mjs`: `addComponents`, `setBounds`, `reparentComponents`, `reorderComponents`, and Delete from View among the measured mutations.

## Archi sources

`diagram/commands/{AddDiagramObjectCommand,AddDiagramModelReferenceCommand,CreateDiagramObjectCommand,SetConstraintObjectCommand,DeleteDiagramObjectCommand,DiagramCommandFactory}`, `diagram/policies/{DiagramLayoutPolicy,ArchimateDNDEditPolicy}`, `diagram/actions/{ObjectPositionAction,DeleteContainerAction}`, `diagram/editparts/LeafEditPart`, and `model/archimate.ecore` (`DiagramModelContainer`). Behaviour only; nothing is ported.

## Deviations from Archi

- Archi's `SetConstraintObjectCommand` shifts the children of a container on a resize at its north or west edge (`DIAGRAM_OBJECT_RESIZE_BEHAVIOUR` 0); here that is the client's: it sends the children's new bounds in the same `setBounds`.
- Archi creates the ARM connections on a nesting (`CreateNestedArchimateConnectionsWithDialogCommand`); that dialog is iteration 12, and `reparentComponents` moves the object only.
- Archi's "Delete from View" asks nothing; neither does `delete` of a component, whose dry run the GUI need not show.

## Validation

- **`pnpm check`** (generate check, typecheck, lint, format check, dependency rules, unit and contract tests, performance budgets): passed, apart from one run in which an unrelated web test (`search.test.tsx`, the viewpoint filter) hit its 5 s timeout while the smoke stack was being rebuilt alongside; alone it passes in a fraction of that. The app-api suite has 1297 tests, the ten of `view-operations.test.ts` among them.
- **The smoke suite on the smoke stack** (`pnpm stack:test:up`, then `pnpm smoke:integration`; HealthyData `main` `a7c0f3a`): 75 of 75 steps passed. The new step took `addComponents` 448 ms, `setBounds` 381 ms, `reparentComponents` 396 ms, `reorderComponents` 384 ms, and the delete from the view 506 ms, all within the mutation budget of 1 s.
- **The mutation measurements** (`pnpm measure:mutations`, ten runs each on a fresh import of Archisurance, the largest view of 37 objects and 28 connections), all within the budget of 1 s:

  | Operation | Median | p95 | Inverse median | HealthyData median | Calls |
  | --- | --- | --- | --- | --- | --- |
  | `addComponents` of one object | 429 ms | 522 ms | 410 ms | 420 ms | 9 |
  | `setBounds` of one object | 387 ms | 488 ms | 397 ms | 374 ms | 5 |
  | `reparentComponents` into another object | 365 ms | 565 ms | 380 ms | 354 ms | 9 |
  | `reorderComponents` to the back | 331 ms | 452 ms | 363 ms | 322 ms | 6 |
  | Delete from View of the first object, with its connections and nested objects | 370 ms | 440 ms | 554 ms (the restore) | 360 ms | 10 |

  The script then failed on the large model: its import did not complete within the script's timeout, as the measurement of iteration 9 already found (the import of the large model runs close to the app-api's write timeout; backlog). The view operations of the large model are therefore not measured; the operations on one object of Archisurance are 1.5 to 2 times the 0.21 to 0.29 s of a rename, because they read the container chain and the siblings as well. The two models the script left on the smoke stack were deleted by hand.
- **GUI tests:** not run; the GUI does not change in this workset.
- **Preview:** not updated in this workset; the GUI slices update it from workset 4 on.

## Known limitations and follow-up

- A connection has no operation of its own yet (its bendpoints, its ends, its router): iteration 12. `addComponents` adds connections for existing relationships only, as a drop from the tree does.
- Hidden nested connections (ARM) are the engine's to hide; a nesting stores nothing about them.

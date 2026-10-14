# Commit summary: iteration 11, deleting in a view

## Scope

Workset 9 of iteration 11 (basic diagram editing), on the branch `iteration11`: the selection of a view can be deleted from the view (Delete), deleted from the view with its children kept (the menu), and deleted from the model (Shift+Delete), with the operations of workset 3 (`delete` with component targets, its inverse `restore`, and `reparentComponents`).

## GUI slice

- **Screen intent:** the modeller presses Delete or chooses "Delete from View", and the selected objects and connections leave the view at once, with what is nested in or attached to them; "Delete from View (keep children)" on a container leaves its children on the canvas where they were; "Delete from Model" asks first, shows what the delete takes along, and removes the concepts from the model and from every view. After a delete the view is selected; Undo brings everything back where it was. Archi's behaviour (below) is the reference.
- **Information architecture:** the three items of the menu's delete group (workset 5) are enabled now, with their keys Delete and Shift+Delete on the canvas; the question of Delete from Model is the dialog of the model tree (iteration 10), with Archi's warning when the concepts are shown in views and the impact of the dry run.
- **Contract matrix:** Delete from View is one `delete` with the selected components as targets and the versions of the view as read (the app-api cascades to the nested objects and the attached connections, and the inverse is a `restore` with their places); keep children is a compound of `reparentComponents` (the children to the container's container, at their place on the canvas, a default size kept) and `delete`; Delete from Model is a `delete` with the concepts as targets and the versions read when it starts, after a dry run for the impact.

## Archi sources

Archi's own code (MIT), whose behaviour is rebuilt, and GEF's (EPL), described only:

- `diagram/commands/DiagramCommandFactory` and `DeleteDiagramObjectCommand`, `DeleteDiagramConnectionCommand`, `diagram/policies/PartComponentEditPolicy`: a deleted object takes its source and target connections and its children with it, a deleted connection the connections attached to it; the undo puts them back at their index.
- `diagram/actions/DeleteContainerAction`: "Delete from View (keep children)" for a selected container with children whose parent is a container; the children move to the parent with the container's bounds added, and the container is deleted without its children.
- `diagram/actions/DeleteFromModelAction`: "Delete from Model" for a selection that shows concepts: the concepts with all their relationships (recursively) and every component that shows them in any view; a question when a concept is shown in more than one view.
- GEF's `DeleteAction` and `SelectionAction` (EPL): Delete on the selection, the label "Delete"; the viewer drops the deleted parts from the selection.

## Main changes

**`apps/web/src/workbench/views/ViewEditor.tsx`:** `deleteFromView` (one `delete` of the selected components, label "Delete from View"), `deleteKeepChildren` (a compound of `reparentComponents` of the children of the selected containers to the container above, with the bounds relative to it and a default size kept, and `delete` of the containers; label "Delete from View (keep children)"), `deleteFromModel` (the concepts of the selection to the delete of the model tree, with the label "Delete from Model"); the keys Delete and Shift+Delete; the dialog of the delete rendered in the editor.

**`apps/web/src/workbench/tree/removeAndDuplicate.tsx`:** `useDelete().start` takes a label, for Delete from Model in a view.

**`apps/web/src/workbench/views/viewMenu.ts`:** `delete`, `deleteKeepChildren`, and `deleteFromModel` are available.

**`apps/web/src/i18n/en.ts`:** the three labels.

**Tests:**

- `apps/web/test/views.test.tsx`: Delete on Client sends one `delete` with its component and the version of the view, and offers "Undo Delete from View"; Delete from View (keep children) on the group External Business Services sends a compound of `reparentComponents` (Customer Information Service to the view at its place on the canvas) and `delete` of the group; Shift+Delete on Client asks with the impact of the dry run, then deletes the concept; the menu's "Delete from View" is enabled for a selection.
- `tests/gui/specs/diagram-editing.spec.ts`: on an imported copy of Archisurance, Client deleted from the view and undone, the group deleted with its services kept and undone, and Client deleted from the model with the question, gone from the tree, and undone.
- `tests/gui/specs/views.spec.ts`: "Delete from View" is no longer expected disabled.
- `apps/web/test/views.test.tsx` also gets its `▸` characters back, which the commit of workset 8 (`4e14e43`) had broken through an edit with PowerShell; its menu test failed in the full check of this workset until then.

## Deviations from Archi

- **Delete from Model always asks,** with the impact of the dry run, as the model tree does; Archi asks only when a concept is shown in more than one view (chosen in the refinement of iteration 11).
- **The place of a restored object** is where the app-api's restore puts it (its stored position, workset 3); Archi puts it back at its index in the container.
- **The lock of a canvas object** (`ILockable`) has no counterpart; canvas views are later.

## Validation

- **`pnpm check`:** passed: generation, typecheck, lint, formatting, architecture, 1343 unit tests in 114 files (the 30 of the views among them), and the 6 performance budgets. Two earlier runs failed on the broken characters above and on a 5 s timeout of an existing view test under the load of the full check; that describe now has the 30 s timeout of the others.
- **GUI tests:** `diagram-editing.spec.ts` (6 of 6) and `views.spec.ts` (9 of 9) on the smoke stack, rebuilt with this web app (`pnpm stack:test:up`), with the Chromium of Playwright's cache (`WEBARCHI_CHROMIUM`); the new flow needed two locator fixes (the heading of the view scoped to the Properties panel, a wrapped label found by a word) and then passed.
- **Integration smoke:** not run again: no app-api, contract, fixture, or semantic change since workset 3; the smoke step that deletes components (workset 3) is unchanged.
- **Preview:** updated with `pnpm stack:preview:update`, install profile `demo` and its data kept.
- **HealthyData:** `main` `a7c0f3a`.

## Known limitations and follow-up

- After an undo of a delete the view is selected, not the restored objects; Archi's viewer selects the restored parts.
- The toolbar has no Delete button; Archi's is the global Edit ▸ Delete.

# Commit summary: iteration 11, the contracts for components

## Scope

Workset 2 of iteration 11 (basic diagram editing), on the branch `iteration11`: the diagram components (the objects and connections of a view) become targets of the operations API, with a version of their own (ADR-0014), and the object operations of iteration 9 and 10 apply to the components that have the attribute of their own. The view operations themselves (add, move, nest, remove, reorder) are workset 3.

## Main changes

### app-api

- **`component` is a target kind** (`ObjectKind` in `operations-contract.ts`). An operation names a component by its Archi ID as it names a folder, concept, or view; `snapshot` reads it by its IRI (`<model>/component/<id>`), and its version covers its own resource with what it owns without an Archi ID: its bendpoints, features, and properties (`versions.ts`, unchanged).
- **The view read model answers the version of every component** (`ViewContent.versions`, by component ID), computed from the graphs the view read already fetches (`componentVersions` in `reader.ts`: the owner of an owned resource is the nearest IRI above it with an Archi ID). The view's own version stays what it was: the direct contents of the view that have no Archi ID. `GET .../versions` answers components too (`versionKindOf`).
- **The object operations on a component,** as Archi's interfaces give the attribute (`changeText` in `operations.ts`, `requireInterface`):
  - `rename`: a group, a note, or a plain connection (`PartDirectEditTitlePolicy` renames a diagram object in place). A component that shows a concept (`DiagramModelArchimateComponent`) or a view (`DiagramModelReference`) takes its name from it: 400 `NotApplicable`;
  - `setDocumentation`: `Documentable` objects only (a group, an image, a plain connection, and as before the folders, concepts, and views);
  - **`setContent`,** new: the text of a note (`TextContent.content`), as the direct edit of a note and its Main tab change it;
  - `addProperty`, `setProperty`, `removeProperty`, `moveProperty`, `sortProperties`, `setProperties`: `Properties` objects only (a group, a note, an image, a plain connection); a component that shows a concept has the concept's properties.
- **A connection keeps its place at its target through a text operation:** the partial write of the changed connection alone cannot tell its `mdl:targetPosition`, so `buildText` passes the stored one (`targetPositions`). Without it, a rename of a plain connection moved it to the first place among the connections of its target.
- **`delete` and `move` refuse a component** (400 `NotApplicable`, `refuseComponents`): a component is removed from and moved within its view by the view operations of workset 3. Before, a `move` of a component failed with a misleading `FixedFolder`, and a `delete` would have removed it without the rules of Delete from View.
- The OpenAPI descriptions of the operations and of the versions and view routes name components; the snapshot and the generated client are regenerated (`pnpm generate:app-api-client`).

### web

- `targets.ts`: a selected object or connection of a view without a concept (`kind: 'component'`) is a component target. `ownVersions.ts`: `setContent` changes a field, as `rename` does.
- The fixtures are recorded again from the smoke stack (`scripts/record-web-fixtures.mjs`), deliberately, after the contract change: the view of Archisurance gains its `versions`, and the operation answers have the versions and times of the new copy. No test changed.

### Tests

- **`apps/app-api/test/components.test.ts`,** new: the versions of components with the view and by ID, apart from the view's own version; 409 for an outdated component version and 404 for a component the model has not; rename of a group, a note, and a plain connection with their inverses, and not of a component that shows a concept or a view; the place of a connection at its target through an edit; documentation and text where Archi has them; the properties of a group, and not of a component that shows a concept or a view; `delete` and `move` refused. The test adds a note with a plain connection to the "Goal and Principle View" of Archisurance (`withChildOfView` in `operations-app.ts`).
- `round-trip.test.ts`: a rename and a property of a group, and `setContent` on a note, among the operations of every type before the export (a new type fails the test until it is added).
- `read-routes.test.ts`: the versions route answers a component as the view read does.
- `tests/integration/operations-smoke.mjs`: a step on the smoke stack: the versions of a group and a diagram object with the view and by ID, a rename, a property, and documentation of the group with their inverses, the view's version unchanged, and the refusals (`NotApplicable`, `ConflictingChange`).

### Documentation

- ADR-0014: the view read model answers the versions of its components, and the versions route answers components.

## Archi sources

`diagram/policies/PartDirectEditTitlePolicy` (rename in place), `propertysections/{TextContentSection,UserPropertiesSection}` (the text of a note, the properties), and `model/archimate.ecore` for the interfaces (`Documentable`, `TextContent`, `Properties`, `DiagramModelArchimateComponent`). Nothing is ported; the rules follow the interfaces of the metamodel.

## Deviations from Archi

- Archi edits a component's name, documentation, text, and properties through its command stack without versions; WebArchi names the component's version, as ADR-0014 does for every object.

## Validation

- **`pnpm check`** (generate check, typecheck, lint, format check, dependency rules, unit and contract tests, performance budgets): passed.
- **The smoke suite on the smoke stack** (`pnpm smoke:integration`, HealthyData `main` `a7c0f3a`, the stack rebuilt with this app-api by `pnpm stack:test:up`): 74 of 74 steps passed, the new component step among them (3 operations on a group and their inverses, the view's version unchanged, the refusals as expected).
- **The web tests** (`vitest run apps/web`): 169 tests in 22 files pass with the recorded fixtures.
- **GUI tests:** not run; the GUI does not change in this workset.
- **Preview:** to be updated with the GUI slice of the components (workset 11); the preview's app-api gains the contract with the next `pnpm stack:preview:update`.

## Known limitations and follow-up

- The view operations (workset 3) decide whether Delete from View is `removeComponents` or `delete` with component targets; `gatherDeletion` already cascades from a component to its children and connections, so the refusal of a component in `delete` may give way to that.
- A connection's `targetPosition` is passed on every text operation of a component; the view operations will need the same for a moved or re-parented connection.

# Commit summary: iteration 12, the connection rules

## Scope

Workset 2 of iteration 12: the pure rules of connections, the Magic Connector, bendpoints, and ARM, ported from Archi with its reference tests, so that the app-api (worksets 3 and 4) and the GUI (worksets 5 to 10) apply the same rules. Nothing visible changes yet: the scene hides the same nested connections as before, under Archi's default settings.

## Archi sources and strategy

All are Archi's own code (MIT), ported. The tests are translated first.

- **The connection rules** (`ArchimateDiagramConnectionPolicy.isValidConnectionSource`, `isValidConnection`, and the check of `getConnectionCreateCommand`):
  - a plain connection may start anywhere, and needs a note, a group, or a view reference at one end;
  - a relationship and the Magic Connector start at a concept only;
  - a relationship joins two concepts that are not both relationships, under the relationship rules with the junction rules.
- **The existing relationships of a type** (`CreateDiagramArchimateConnectionWithDialogCommand.getExistingRelationshipsOfType`): from the source to the target, of exactly the type. This drives the "Select or New" dialog of workset 5.
- **The Magic Connector's menus** (`MagicConnectionCreationTool`):
  - which targets it takes: none attached directly to the source;
  - on an existing target: the valid types forward, then in reverse;
  - on empty space, relationships first: the relationship types the source may start, each with its layers of element types;
  - on empty space, elements first: the layers with their element types, each with its relationship types;
  - the layers in the connector's order, Other last with Location, Grouping, and Junction;
  - empty entries are left out, and the view's viewpoint filters every entry.
- **ARM** (`ConnectionPreferences`, `PreferenceInitializer`, `DiagramModelUtils`, `CreateNestedArchimateConnectionsWithDialogCommand`, `NewNestedRelationDialog`, `NestedConnectionInfo`):
  - the settings with Archi's defaults, the order of ARM's relationship types, and the offers under the main switch;
  - `canAddNewRelationship`;
  - the relationships the dialog offers, a specialization from the child to the parent;
  - the connections ARM adds for hidden relationships between a parent and its children, and between a parent and a relationship's connection.
- **The hidden nested connections** (`DiagramModelUtils.shouldBeHiddenConnection`): `hiddenConnections` in the notation package takes the ARM settings.
  - Between a parent and its direct child, a plain connection is always hidden, and a relationship's connection when its type is hidden.
  - Nothing is hidden when nested connections are off.
  - The scene keeps the settings for the incremental updates (`addConnection`, `reparentObjects`).
- **Bendpoints:**
  - the three bendpoints of a circular connection (`CreateDiagramConnectionCommand.createBendPointsForCircularConnectionCommand`);
  - the bendpoints of an inverted connection (`InvertConnectionCommand.doInvert`);
  - the grid snap of a bendpoint (`ExtendedConnectionBendpointTracker.setNearestSnapPoint`).

## Deviations from Archi

- **Plain values, not EMF objects.** The ends of a connection are values that say what a component is. A plain connection, an image, or an object without its concept is never an end; Archi gets that from the edit parts that have no node policy.
- **The Magic Connector's type** is `undefined` where Archi has `null`. `isValidConnectionSource` also holds the check of `getConnectionCreateCommand` that only a concept starts a relationship or the Magic Connector.
- **The ARM settings are a value the caller passes,** with lists of types instead of bit masks: the model's settings in WebArchi (refinement, archi-analysis §4.4).
- **Archi turns a relationship round in ARM.** For a relationship from another relationship to the parent, Archi adds a connection from the parent to that relationship's connection, which reverses the relationship in the model. WebArchi adds the connection in the relationship's own direction (refinement).
- **The menus are data,** not SWT menus. The web draws them with Archi's phrases and icons in workset 6.

## Main changes

- **`packages/core`:**
  - `connection-rules.ts`: `connectionEndOf`, `isValidConnectionSource`, `isValidConnection`, `existingRelationshipsOfType`, and `PLAIN_CONNECTION`;
  - `magic-connector.ts`: `MAGIC_CONNECTOR_LAYERS`, `isMagicConnectorTarget`, `magicConnectorTargetMenu`, `magicConnectorRelationshipsFirst`, and `magicConnectorElementsFirst`;
  - `nested-relations.ts`: `ArmSettings`, `DEFAULT_ARM_SETTINGS`, `ARM_RELATIONSHIP_ORDER`, `inArmOrder`, `offersNewRelationship`, `isNestedConnectionTypeRelationship`, `hidesNestedConnection`, `canAddNewRelationship`, `nestedRelationshipOptions`, `hasRelationshipConnection`, and `missingNestedConnections`;
  - `bendpoints.ts`: `circularConnectionBendpoints` and `invertedBendpoints`.
- **`packages/notation`:**
  - `hiddenConnections` takes the ARM settings;
  - `buildScene` takes them as a resource and keeps them in the scene;
  - `addConnection` uses them.
- **`packages/diagram`:** `snappedPoint`, and `reparentObjects` hides with the scene's settings.
- **`THIRD_PARTY_NOTICES.md`:** the new ported parts and their translated tests.

## Tests

The translated reference tests:

- `ArchimateDiagramConnectionPolicyTests` (`packages/core/test/connection-rules.test.ts`): the start and complete commands as the validity of the start and the end, `isValidConnectionSource`, and `isValidConnection` for plain connections, ArchiMate connections, and connections to connections. Archi's reconnect tests are TODO stubs and have nothing to translate.
- `CreateDiagramArchimateConnectionWithDialogCommandTests.testGetExistingRelationshipOfType`. Its tests of the command's execute and of swapping the ends belong to the operations of worksets 5 and 6.
- `InvertConnectionCommandTests` (`packages/core/test/bendpoints.test.ts`), for the bendpoints. The swapped ends follow with `invertRelationships` in workset 4.
- `DiagramModelUtilsNestedRelationsTests`:
  - `testIsNestedConnectionTypeRelationship` in `packages/core/test/nested-relations.test.ts`;
  - `testShouldBeHiddenConnection` in `packages/notation/test/scene.test.ts`.
- `DiagramModelUtilsTests.hasDiagramModelArchimateConnection` (`packages/core/test/nested-relations.test.ts`).
- `ExtendedConnectionBendpointTrackerTests` (`packages/diagram/test/interactions.test.ts`).

Beyond Archi's tests:

- junctions, circular relationships, and the ends that are never ends;
- the Magic Connector's menus, with the viewpoint filter and a junction's single type (Archi has no tests of the tool);
- `canAddNewRelationship`, the dialog's options, and the missing connections (Archi has no tests of the command);
- the circular bendpoints;
- a hidden type that the settings keep visible, a grandchild, and a plain connection with the settings off.

## Validation

- **Checks:** `pnpm generate:check`, `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, and `pnpm depcruise` passed.
- **Tests:** `pnpm test` passed (1426 tests in 119 files), as did `pnpm test:performance` (6 tests).
- **Smoke tests:** not affected. No contract, fixture, or flow changed, and the scene hides the same connections under the default settings. No smoke run was needed.
- **Golden images:** not affected, for the same reason.
- **Preview:** rolled out with `pnpm stack:preview:update` on HealthyData `main` `a7c0f3a`. Nothing visible changes.

## Known limitations and follow-up

- The rules are not used yet:
  - the app-api applies them from workset 3;
  - the GUI from workset 5;
  - the model's ARM settings come with workset 4, and until then the scene uses Archi's defaults.

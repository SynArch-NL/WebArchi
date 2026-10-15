# Commit summary: iteration 12, refinement

## Scope

Workset 1 of iteration 12 (connections, the Magic Connector, and ARM; phase C, milestone M2). It is on the branch `iteration12`, made from `main` at `fef021e`, which the user asked for on 2026-10-14 after the merge of iteration 11. The iteration is refined into twelve worksets. This workset changes documentation only.

## Sources studied

- **The agreements:**
  - `AGENTS.md` and `docs/development-agreements.md`: the GUI slice protocol (§11), mutations and undo (§7), and the budgets (§9);
  - ADR-0008: a gesture is one operation when it ends; a read that comes during a gesture waits for its end;
  - ADR-0014: one operation route, versions per object, and the inverse of every operation;
  - `docs/archi-analysis.md` §4.1, §4.3, §4.4, §4.12, and §4.13, and the iteration 12 entry of the development plan.
- **WebArchi today:**
  - `packages/core`:
    - `relationship-rules.ts` has `isValidRelationship`, `isValidRelationshipStart`, `hasDirectRelationship`, and `getValidRelationships` with the junction rules;
    - `relationships-matrix.ts` builds the matrix from a table;
    - `viewpoints.ts` decides which concepts a view allows;
    - there are no rules yet for diagram connections, the Magic Connector, or ARM.
  - `packages/notation`:
    - relative bendpoints and their absolute positions (`geometry.ts`);
    - the anchors, including the middle of a connection for a connection to a connection (`anchors.ts`);
    - Manhattan routing (`manhattan.ts`);
    - the router per view, incremental routing, and the hidden nested connections, which always hide all eleven types (`scene.ts`).
  - `packages/diagram`:
    - the connect gesture of the iteration 6 spike (press, drag, release, the first allowed type);
    - the handles of a selected connection are drawn, but take no gesture.
  - `apps/app-api`:
    - `createRelationship` checks the installed rules with the junction rules;
    - `addComponents` adds connections for existing relationships, and refuses a connection from an object to itself;
    - no operation changes a bendpoint, an end, a direction, or the router;
    - the storage keeps bendpoints as resources and `connectionRouterType` on the view;
    - `delete` cascades to the connections attached to a deleted connection;
    - the model can hold features, which its read model does not answer yet;
    - `GET /api/metamodel` answers the installed rules.
  - `apps/web`:
    - the palette's Relations group holds the Junction alone, and the View group holds Note and Group;
    - the view menu has no connection actions;
    - the web never reads `GET /api/metamodel`.
- **Archi sources** (Archi's own code, MIT; `com.archimatetool.editor` unless named otherwise):
  - `diagram/tools/MagicConnectionCreationTool`, `MagicConnectionModelFactory`, and `ExtConnectionCreationToolEntry`;
  - `diagram/ArchimateDiagramEditorPalette`;
  - `diagram/policies/ArchimateDiagramConnectionPolicy`, `ManualBendpointEditPolicy`, and `snaptogrid/Extended*`;
  - `diagram/commands/CreateDiagramConnectionCommand`, `CreateDiagramArchimateConnectionWithDialogCommand`, `ReconnectDiagramConnectionCommand`, `InvertConnectionCommand`, `CreateNestedArchimateConnectionsWithDialogCommand`, the bendpoint commands, and `ConnectionRouterTypeCommand`;
  - `diagram/actions/DeleteBendpointsAction`, `InvertConnectionAction`, and `ConnectionRouterAction`;
  - `diagram/dialog/NewNestedRelationDialog` and `NewNestedRelationsDialog`;
  - `diagram/editparts/DiagramConnectionEditPart`, `ArchimateRelationshipEditPart`, `AbstractConnectedEditPart`, and `LineConnectionAnchor`;
  - `diagram/policies/ArchimateContainerLayoutPolicy`, `ArchimateDNDEditPolicy`, and `diagram/commands/CreateDiagramArchimateObjectCommand`, which run ARM;
  - `model/DiagramModelUtils` (the bendpoint positions, and the nested and hidden connections);
  - `preferences/IPreferenceConstants`, `PreferenceInitializer`, `ConnectionPreferences`, `ConnectionsPreferencePage`, and `ConnectionsARMPreferencePage`;
  - `com.archimatetool.model`: `ArchimateModelUtils`, `RelationshipsMatrix`, and `DiagramModelArchimateConnection.reconnect`;
  - the help pages `view_magic_connector`, `view_palette_creation_tools`, `view_addnew`, `view_conn_bendpoints`, `view_conn_router`, `view_container_nested`, `view_copy_paste_delete`, `view_junction`, and `prefs_connections`.
- **The reference tests:**
  - `ArchimateDiagramConnectionPolicyTests`;
  - `CreateDiagramArchimateConnectionWithDialogCommandTests`;
  - `InvertConnectionCommandTests`;
  - `DiagramModelUtilsNestedRelationsTests`;
  - the connection and nesting tests of `DiagramModelUtilsTests`;
  - `ExtendedConnectionBendpointTrackerTests`.

  Archi has no tests of the Magic Connector, the bendpoint commands, the router, or the ARM command.
- **GEF and draw2d** are EPL. Their behaviour is described and rebuilt here, not their code:
  - `ConnectionCreationTool`, `ConnectionBendpointTracker`, `BendpointEditPolicy` (deleting a bendpoint by straightening the line);
  - `RelativeBendpoint`, `FanRouter`, `ManhattanConnectionRouter`, and `PointList.getMidpoint`.

## Findings

- **Reading and drawing connections is done; writing them is not.** The notation package already has Archi's integer bendpoint arithmetic, the anchor on a connection, and the Manhattan router. No operation writes a bendpoint, an end, a direction, or the router.
- **`addComponents` is stricter than Archi.** It refuses a connection from an object to itself. Archi allows circular connections and gives a new one three bendpoints (`CreateDiagramConnectionCommand.createBendPointsForCircularConnectionCommand`). It also has no rule for plain connections. Archi allows a plain connection only when a note, a group, or a view reference is at one of its ends.
- **Reconnecting changes the model, not just the view.** `DiagramModelArchimateConnection.reconnect` sets the relationship's source or target, and `ArchimateDiagramConnectionPolicy` carries the change through:
  - in this view, the other connections of the relationship follow when the concept differs;
  - in other views, a connection moves to the first object of the new concept, or is deleted, together with what is attached to it.

  A reconnect in the other direction does not restore this exactly, because objects may occur more than once. So the inverse names every end it puts back and restores what was deleted.
- **Inverting is its own inverse.** `InvertConnectionCommand` swaps the ends of the relationship and of every connection in every view. It reverses each connection's bendpoints and swaps their start and end offsets (`InvertConnectionCommandTests`). Applying it again restores the state exactly.
- **ARM:**
  - The dialog appears when the parent is an element's object:
    - on a move into it (`ArchimateContainerLayoutPolicy`);
    - on a new element of the palette in it (`CreateDiagramArchimateObjectCommand`);
    - on a drop from the tree into it (`ArchimateDNDEditPolicy`).
  - It offers the valid types of the "new" set from the parent to the child, and of the "reverse" set from the child to the parent. A specialization is created from the child to the parent.
  - It does not appear when such a relationship already exists.
  - Afterwards, the connections of hidden relationships between parent and child that the view lacks are added.
  - Archi also creates a connection from the parent to a relationship's connection. For a relationship to the parent, that reverses the relationship in the model. This looks like a defect and is not repeated.
- **Archi keeps the ARM settings as workspace preferences.** The development plan and archi-analysis §4.4 make them model-wide in WebArchi, because they decide which connections every user sees.
- **The client can apply the rules without its own truth.** `GET /api/metamodel` answers the installed matrix, and the relations route answers the relationships of an end. With these, `core`'s functions give the same answer as the app-api, which still checks every operation.
- **draw2d's FanRouter** spreads straight connections between the same ends; WebArchi draws them on top of each other. With connections drawn by hand this shows quickly, so it comes with the router (workset 9), checked against Archi's images.

## Choices, with a default until the user decides otherwise

- **The ARM settings are the model's.** They are stored as features of the model, which an `.archimate` file keeps and Archi ignores. All of them sit in one place: the implicit connections, the three offers, and the offered, reverse, and hidden types, with Archi's defaults.
- **The reconnect warning comes from the dry run, before the change.** Archi undoes the change when the user answers No. WebArchi shows the warning whenever other views are affected, since it has no preferences dialog.
- **The Magic Connector shows the relationships first,** and the elements first with Ctrl, as Archi's default. The other connection preferences wait for a preferences dialog (backlog).
- **Archi's reversal of a relationship to the parent in ARM is not repeated.**

## Worksets

1. this refinement;
2. the connection rules in `core`, with Archi's tests;
3. the connection operations of a view: `addComponents` under the connection rules, `setBendpoints`, and `setConnectionRouter`;
4. the connection operations of the model: `reconnect`, `invertRelationships`, and the ARM settings;
5. drawing connections from the palette;
6. the Magic Connector;
7. bendpoints;
8. reconnecting and inverting;
9. the router and the fan of straight connections;
10. ARM;
11. the acceptance flows;
12. the close.

## Main changes

- **`docs/todo.md`:**
  - iteration 12, with its worksets and the choices of the refinement;
  - a preferences dialog in the backlog;
  - the next step.
- **`docs/development-plan.md`:** the refinement of iteration 12.

## Validation

- **`pnpm format:check` and `git diff --check`:** passed. This workset changes documentation only, so no tests were run.
- **Smoke tests:** not affected.
- **Preview:** no update needed for this workset.
- **HealthyData:** `main` `a7c0f3a`. `pnpm healthydata:check` was not run for this documentation-only workset; the clone `.cache/healthydata` is at `origin/main` `a7c0f3a`.

## Known limitations and follow-up

- The user can revise the choices above at the iteration's check-in; until then the worksets follow them.

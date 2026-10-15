# Commit summary: iteration 12, ARM

## Scope

Workset 10 of iteration 12 brings Archi's Automatic Relationship Management (ARM) to the views, and its settings to the model. When element objects are nested in an element's object, ARM can offer new relationships and add missing connections:

- **When:** on a move into the element, on a new element of the palette in it, or on a drop of elements from the model tree into it.
- **The dialog:** it offers new relationships from the parent to each child.
- **The connections:** ARM adds the connections of hidden relationships that the view lacks.
- **One edit:** all of it goes into the edit of the nesting, which one undo takes back.
- **The settings:** the model's ARM settings (workset 4) can be changed in a new ARM tab of the model's properties.

## GUI slice

- **Screen intent:** the modeller nests an element in another, and decides at once whether the nesting stands for a relationship, as in Archi. A model's team sets once which relationships a nesting offers and hides.
- **Archi's behaviour** (Archi's own code, MIT):
  - **when ARM runs** (`ArchimateContainerLayoutPolicy`, `CreateDiagramArchimateObjectCommand`, `ArchimateDNDEditPolicy`, `ConnectionPreferences.createRelationWhen*`):
    - only when the parent is an element's object;
    - only when the setting for that kind of nesting is on, under "Enable implicit connections in Views for nested elements";
    - otherwise neither the dialog nor the missing connections come.
  - **the dialog** (`CreateNestedArchimateConnectionsWithDialogCommand`, `canAddNewRelationship`):
    - A child gets a row when the model has no relationship of an offered type between it and the parent, and an offered type is valid. A junction never gets one.
    - The options are the offered types valid from the parent to the child, then the reverse types valid from the child to the parent. The viewpoint of the view must allow them (`VIEWPOINTS_HIDE_PALETTE_ELEMENTS`, on by default). A specialization goes from the child to the parent (`NestedConnectionInfo`).
  - **one child** (`NewNestedRelationDialog`):
    - "New Relationship", "Nested Elements Relationship", and "Select a relationship type if you wish to create a new relationship between '…' and '…'.";
    - the options as a list, the first chosen, a double click or OK to create it, and "None" to create nothing.
  - **several children** (`NewNestedRelationsDialog`):
    - "New Relationships", and a row per child under "Child Element" and "Relationship";
    - "(none)" comes first, and the first offered relationship is chosen;
    - a choice made with Ctrl held goes to the other rows that offer the same type in the same direction (`Mapping.setSelected`).
  - **an option** reads "<type name>[ (reverse)]: <sentence>", with Archi's sentences (`ArchiLabelProvider.getRelationshipSentence`), for example "Realization relation: Handle Claim realizes Customer Information Service".
  - **the missing connections** (`createNewConnectionCommands`): core's `missingNestedConnections` (workset 2).
    - The connections of hidden relationships between the parent and each child that the view lacks.
    - The connections between the parent and a relationship whose connection is attached to a child.
    - The connections that a drop adds itself count as present.
  - **the settings** (`ConnectionsARMPreferencePage`, "Automatic Relationship Management"):
    - the four check boxes and the three lists of relationship types, in ARM's order, with Archi's texts;
    - the offers need the first check box; the offered and reverse types need an offer as well; the hidden types need the first check box (`enableNestedConnectionComponents`).
- **Contract matrix:**
  - The nesting edit becomes a compound. It holds `reparentComponents`, `setBounds`, `createElement` with `addComponents`, or a drop's `addComponents`, followed by a `createRelationship` and an `addComponents` for each chosen relationship, and an `addComponents` for each missing connection.
  - The edit keeps its label: "Move/Resize", "Create Element", or "Add Elements".
  - A setting is one `setArmSettings` expecting the model's version ("ARM Settings").
  - The app-api checks every relationship and connection as usual (400 `InvalidRelationship` or `InvalidConnection`). A conflict answers 409.

## Deviations from Archi

- **The settings are the model's,** stored as features of the model, as the refinement decided (archi-analysis §4.4). Archi keeps them as workspace preferences. A change can be undone, and there is no OK of a preferences dialog.
- **A new element of the palette appears once the dialog is answered.** Archi adds it first and asks after. The element, its relationship, and the name editor still come in Archi's order, as one "Create Element".
- **The "Child Element" column always names the child.** Archi shows the target of the chosen relationship there, which is the parent for a reverse type or a specialization.
- **A child whose valid types the viewpoint all hides gets no row.** Archi would show it with an empty list.
- **The connection between the parent and a relationship goes in the relationship's direction.** Archi creates it from the parent even for a relationship to the parent (decided in the refinement).
- **Relationships that cannot be read skip ARM.** The nesting itself is still saved.

## Main changes

- **`apps/web/src/workbench/views`:**
  - `arm.ts`:
    - `armPlan`: the rows of the dialog and the missing connections of a nesting, from core's rules, the model's settings, the viewpoint, and the relationships of the parent and the children;
    - `armOperations`: the operations after the dialog;
    - `sameChoice`: the Ctrl copy.
  - `ArmDialog.tsx`: the dialog for one child and for several.
  - `ViewEditor.tsx`:
    - `armFor`: it reads the relationships, asks, and gives the operations;
    - `armOfMoves`: a dialog for each parent of a move;
    - ARM in the move, the palette create, and the tree drop;
    - the dialog.
- **`apps/web/src/workbench/properties`:** `ArmSettingsTab.tsx`, and the ARM tab of the model in `PropertiesPanel.tsx`.
- **`apps/web/src/i18n/en.ts`:** the dialog, the sentences, the settings, and the label "ARM Settings".
- **`docs/testing.md`:** the GUI specs of connections and ARM, which lagged behind worksets 6 to 9.

## Tests

- **`apps/web/test/arm.test.tsx`:**
  - the plan: the valid offered types; nothing without the offer or the main setting; no row but a missing connection for an existing relationship, none when the view has it; no row for a junction or for types that the viewpoint hides; a specialization from the child;
  - the operations: a chosen specialization with its connection from the child, then a missing connection;
  - the Ctrl copy;
  - the dialog: one child with Archi's message and sentence, the first chosen, OK and None; several children with a row each, and a "(none)" made with Ctrl copied to the other row.
- **`apps/web/test/mainTab.test.tsx`:** the ARM tab of the model shows Archi's defaults, a checked type sends `setArmSettings` with the types in ARM's order, and the main setting is sent too.
- **`tests/gui/specs/arm.spec.ts`,** on Archisurance's Layered View, with the export checked by Archi's checker after each flow:
  - Customer Information Service moved into Handle Claim offers "Realization relation: Handle Claim realizes Customer Information Service". OK creates it in the move's edit, and "Undo Move/Resize" takes both back. With the move offer off in the model's ARM tab, the same move asks nothing.
  - A Business Service of the palette in Handle Claim offers its realization before its name is edited, and "Undo Create Element" takes both back.
  - Customer File and Insurance Policy dropped from the tree into Handle Claim give "New Relationships" with a row each. "(none)" with Ctrl goes to both rows, Access is chosen again for the policy alone, and only that relationship is created.

## Validation

- **Checks:** `pnpm check` passed in full: `pnpm test` (1519 tests in 126 files), `pnpm test:performance` (6 tests), and the generators, typecheck, lint, format, and dependency rules.
- **GUI:** the full GUI suite passed (62 flows, with the three of `arm.spec.ts`) on the smoke stack rebuilt with this workset, on HealthyData `main` `a7c0f3a`. The other flows that create, drop, or move into a group or the view meet no dialog, as before.
- **Smoke tests:** not affected. `setArmSettings`, `createRelationship`, and `addComponents` have their smoke steps.
- **Preview:** rolled out with `pnpm stack:preview:update`, on HealthyData `main` `a7c0f3a`.

## Known limitations and follow-up

- **Archi's preference to show the palette types that the viewpoint hides** (`VIEWPOINTS_HIDE_PALETTE_ELEMENTS` off) waits for the preferences dialog (backlog). ARM follows Archi's default.
- **A read of the view while the dialog is open** shows the view as read until the edit is made.

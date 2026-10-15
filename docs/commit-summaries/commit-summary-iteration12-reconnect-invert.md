# Commit summary: iteration 12, reconnect and invert

## Scope

Workset 8 of iteration 12 makes the ends of a selected connection movable in a view, and adds Invert Connection Direction:

- a drag of an end handle to another component, under the rules of the connection's type, is one `reconnect` (workset 4), labelled "Change Source Connection" or "Change Target Connection";
- Archi's warning comes first when the reconnect affects other views, from the dry run of the operation;
- Invert Connection Direction in the context menu turns the selected relationships round in every view, as one `invertRelationships` (workset 4).

## GUI slice

- **Screen intent:** the modeller corrects where a connection starts or ends by dragging its end, and turns a relationship round, as in Archi.
- **Archi's behaviour** (Archi's own code, MIT; GEF's `ConnectionEndpointEditPolicy` and `ConnectionEndpointTracker` are EPL, and only their behaviour is rebuilt):
  - **the end handles** of a selected connection take a drag in an editable view. Over a component, the pointer shows whether the end may go there, with the target highlighted as when drawing a connection. A click changes nothing.
  - **the rules** (`ArchimateDiagramConnectionPolicy.getReconnectCommand`, `isValidConnection`):
    - an end may not move to the component it is on;
    - a plain connection follows the plain connection rule;
    - a relationship's connection follows the relationship rules with its other end where it is, and with the relationships of both ends as the junction checks know them.
  - **the edit** (`ReconnectDiagramConnectionCommand`, `createArchimateReconnectCommand`) moves this view's connections of the relationship and those of the other views. A view that lacks the new end loses them. The label is "Change Source Connection" or "Change Target Connection".
  - **the warning** (`ArchimateDiagramConnectionPolicy_0` to `_2`): "Reconnect", "This connection is used in one or more Views and will be affected by this action.", and Yes and No.
  - **Invert Connection Direction** (`InvertConnectionAction`, `InvertConnectionCommand`) is shown before Rename (`ArchimateDiagramEditorContextMenuProvider`, `prependToGroup(GROUP_RENAME)`) only when a selected connection's relationship is valid from its target to its source.
- **Contract matrix:**
  - a reconnect expects the connection's version as read;
  - Invert reads the versions of the relationships first;
  - a conflict answers 409, and the view is read again;
  - a rejected rule answers 400 `InvalidConnection`, shown as the edit's error.

## Deviations from Archi

- **The warning comes before the change**, from the dry run of the reconnect, which names the affected views. Archi asks after the change and undoes it on No, so the second line of its warning, "(Selecting "No" will undo the action)", is left out. This was a choice of the refinement.
- **Archi's preference to hide the warning** (`SHOW_WARNING_ON_RECONNECT`) waits for the preferences dialog (backlog). The warning is always shown.
- **A scene that comes from the server during the drag** ends the reconnect without a change, since its connection may have moved or gone. Drawing a connection does the same.

## Main changes

- **`packages/diagram`:**
  - `endHandleAt`: the end handle of a selected, visible connection at a point;
  - the reconnect gesture in `dom.ts`, through the options `canReconnect` and `onReconnect`, with the feedback of the connect mode;
  - a scene from outside ends it.
- **`apps/web`:**
  - `ViewEditor.tsx`:
    - the rules of a reconnect, from the installed matrix and the relations of the ends;
    - the dry run, the warning, and the edit;
    - the invertible relationships of the selection, and Invert Connection Direction;
    - the relations of a selected connection's ends are read when it is selected, for the menu.
  - `viewMenu.ts`: Invert Connection Direction before Rename when it applies.
  - `i18n/en.ts`: the labels and the warning.

## Tests

- **`packages/diagram/test/interactions.test.ts`:** the end handle at a point, the source and the target, none for a connection that is not selected, too far, or hidden.
- **`packages/diagram/test/dom.test.ts`:**
  - a drag of the target to an allowed component reports the reconnect, with the highlight and the crosshair on the way;
  - a forbidden component shows "not allowed" and reports nothing, nor does a click or a connection that is not selected;
  - a scene from outside ends the gesture.
- **`apps/web/test/viewMenu.test.ts`:** Invert Connection Direction just before Rename when it applies, and absent otherwise.
- **`tests/gui/specs/connections.spec.ts`:** in Archisurance's Layered View, Accept triggers Valuate, which two other views show as well.
  - A drag of its target to Pay shows the warning, and No leaves the relationship as it was.
  - Yes moves the relationship's target to Pay ("Undo Change Target Connection"), and the undo restores Valuate.
  - Invert Connection Direction turns it round; the export passes Archi's checker; the undo turns it back.
  - The ends are checked through the concept's read model.

## Validation

- **Checks:** `pnpm check` passed in full: `pnpm test` (1490 tests in 125 files), `pnpm test:performance` (6 tests), and the generators, typecheck, lint, format, and dependency rules.
- **GUI:** the connections spec passed (7 flows) on the smoke stack rebuilt with this workset, on HealthyData `main` `a7c0f3a`.
- **Specs not run:** the other GUI specs do not touch the ends of connections. They were not run for this workset; the full suite runs at the close.
- **Smoke tests:** not affected. `reconnect` and `invertRelationships` have their smoke steps since workset 4.
- **Preview:** rolled out with `pnpm stack:preview:update`, on HealthyData `main` `a7c0f3a`.

## Known limitations and follow-up

- **A reconnect of a connection to a connection** follows the same rules. The GUI flow covers a reconnect between elements only.
- **The warning cannot be switched off** until the preferences dialog comes (backlog).

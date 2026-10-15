# Commit summary: iteration 12, drawing connections

## Scope

Workset 5 of iteration 12 adds drawing connections in a view.

- **The palette:** the relationship tools and the Connection tool.
- **The engine:** a connect gesture with Archi's feedback.
- **The rules:** the rules that the app-api installed, applied in the browser for the immediate feedback.
- **What a drawn connection writes:** a plain connection, the connection of an existing relationship the user selects, or a new relationship with its connection, after Archi's question about an existing relationship of the type.
- **The app-api:** `createRelationship` takes the specialization of a relationship tool of the palette's Specializations.

The Magic Connector is workset 6.

## GUI slice

- **Screen intent:** the modeller draws a relationship or a plain connection between components of a view, as with Archi's relationship tools and Connection tool. Where it may start and end follows the relationship rules. Where it may not, the pointer says so and nothing is made.
- **Archi's behaviour** (Archi's own code, MIT; GEF's `ConnectionCreationTool` is EPL, and only its behaviour is rebuilt):
  - **the palette** (`ArchimateDiagramEditorPalette`):
    - Relations lists the eleven relationship tools in Archi's order (`getRelationsClasses`), hidden by the viewpoint (`VIEWPOINTS_HIDE_PALETTE_ELEMENTS`), and then the Junction;
    - View lists Note, Group, and Connection;
    - Specializations lists the profiles of elements and then of relationships, each by name (`ArchimateModelUtils.sortProfiles`); those of relationships are not hidden by the viewpoint, as in Archi;
    - a tool returns to selection after a connection, unless chosen with Shift or a double click (`PROPERTY_UNLOAD_WHEN_FINISHED`).
  - **the rules** (`ArchimateDiagramConnectionPolicy`, workset 2): a relationship starts at a concept whose relationships let it; a plain connection starts anywhere, and needs a note, a group, or a view reference at an end; the ends are not both relationships.
  - **the gesture** (GEF's `ConnectionCreationTool`, rebuilt):
    - a press on a component where the connection may start, then a click on the component where it ends, or a drag there and a release;
    - a line from the centre of the source (the middle of a connection) to the pointer;
    - a component where it may end shows Archi's target highlight (`AbstractContainerFigure.drawTargetFeedback`: a blue line of 2 inside the bounds; a connection's line in blue), and the pointer is "not allowed" elsewhere;
    - a click elsewhere ends the gesture without a connection.
  - **writing** (`CreateDiagramConnectionCommand`, `CreateDiagramArchimateConnectionWithDialogCommand`, "Create Connection"):
    - a relationship of exactly the type between the same concepts brings the question "New Connection" with Archi's text. Select shows the chosen relationship once more; New, Escape, or closing creates another;
    - a new relationship has no name, also from a specialization (`ArchimateDiagramModelFactory` names elements only), and goes to the Relations folder;
    - a connection from an object to itself gets three bendpoints;
    - the new connection is selected.
- **Information architecture:**
  - the metamodel is read once per session (`GET /api/metamodel`, `staleTime: Infinity`);
  - the relationships of a component's concept are read when the gesture meets it (`GET .../concepts/:id/relations`), so that the junction rules and `hasDirectRelationship` see them;
  - until they arrive, the matrix alone decides the feedback, and the app-api still checks the operation.
- **Contract matrix:**

  | What is written | Contract |
  | --- | --- |
  | A plain connection, or the connection of an existing relationship | `addComponents` (workset 3) |
  | A new relationship with its connection | a compound of `createRelationship` (now with `profile`) and `addComponents` |

  A refusal answers 400 `InvalidRelationship` or `InvalidConnection`, which the editor reports.

## Deviations from Archi

- **The rules in the browser come from the app-api.** The matrix is the installed one (`GET /api/metamodel`). The relationships of the ends come from the relations route as the gesture meets them. Archi has the whole model in memory.
- **The cursors are the browser's** `crosshair` and `not-allowed`, not Archi's images.
- **Archi's question has no table header and no separate title area.** The type's name stands above Archi's text, and the relationships are a list with their names (or the type's name) and their specialization.

## Main changes

- **`packages/diagram`:**
  - the spike's connect gesture of iteration 6 is replaced. The owner gives `ConnectRules` (`canStart`, `canConnect`) and hears `onConnect`; the engine no longer adds a connection to its scene;
  - `componentAt`, `startConnect`, and `connectTo`;
  - the feedback: the line and the target highlight (`data-connect-line`, `data-connect-target`), and the cursor.
- **`apps/web`:**
  - `connectionRules.ts`: the matrix of the installed metamodel, and the graph of the relations read;
  - `drawConnection.ts`: the ends of components, the rules of a tool for the engine, and the operation of a drawn connection;
  - `Palette.tsx`: the connection tools and the specializations of relationships;
  - `ViewEditor.tsx`:
    - the connect mode;
    - the rules of the tool in hand over the metamodel and the relations read;
    - `connectAt`, which writes the connection, with Archi's question when a relationship of the type exists;
    - a new connection is selected once the view is read again;
  - `api/queries.ts`: `metamodelQuery`;
  - `i18n/en.ts`: "Create Connection" and the question;
  - `ViewEditor.module.css`: the list of the question.
- **`apps/app-api`:** `createRelationship` takes `profile`, checked as for `createElement`, without naming the relationship after it. The generated client follows.
- **Tests and fixtures:**
  - `scripts/record-web-fixtures.mjs` records the installed metamodel too (`apps/web/test/fixtures/metamodel.ts`), and the MSW handlers answer it;
  - `exportPassesTheChecker` moved to `tests/gui/support.ts`, so that the specs share it.
- **`docs/testing.md`:** the metamodel fixture, and the GUI specs of editing views and of connections.

## Tests

- **`apps/web/test/drawConnection.test.ts`:**
  - the ends of components;
  - the rules of a tool: an access from an actor to a business object and not to a role, an association to a relationship and not to the relationship's own end, and plain connections;
  - the operation of a new relationship with its specialization, of a selected existing one, and of a loop from a note with its bendpoints;
  - the matrix from a metamodel, and the graph of relations.
- **`apps/web/test/views.test.tsx`:**
  - the palette's groups with the relationship tools and the Connection tool;
  - an association drawn by a click and a click, sent as a compound whose connection shows the new relationship, undone as "Create Connection", with the tool back to selection.
- **`packages/diagram/test`:** the gesture's start, follow, and end under the owner's rules; drawing to a connection by a drag; click and click; an end elsewhere without a connection; no start where the rules refuse; and the feedback and the cursor.
- **`apps/app-api/test/specializations.test.ts`:** a relationship of a specialization has no name; a profile of another class is refused.
- **`tests/gui/specs/connections.spec.ts`,** on an imported copy of Archisurance:
  - an association by click and click, with the highlight, the tool back to selection, the selection of the new connection, undo and redo, and an export that passes Archi's checker;
  - a drag with the tool kept by Shift, and a loop with five points;
  - Archi's question: Select, New, two relationships to choose from, and Escape;
  - a plain connection from a group;
  - the "not allowed" pointer for an access from an actor to a role, with nothing made.

## Validation

- **Checks:** `pnpm check` passed in full: the generators, typecheck, lint, format, dependency rules, `pnpm test` (1467 tests in 123 files), and `pnpm test:performance` (6 tests).
- **The full GUI suite** passed on the rebuilt smoke stack: 55 tests in 9.5 min.
- **GUI:** the connections spec passed on the smoke stack rebuilt with this workset (`pnpm stack:test:up`). The run used the Chromium in Playwright's cache (`WEBARCHI_CHROMIUM`), since the Chromium of Playwright 1.63 is not installed on this machine.
- **Visual check:** the feedback while an association is drawn from Client to Archisurance shows the blue highlight. An access from Client to the role Insurer shows none, and the pointer is "not allowed". The check ran with Playwright on an imported copy on the smoke stack.
- **Smoke tests:** `createRelationship` gains an optional field, which its unit tests and the round trip cover. No smoke step depends on it.
- **Preview:** rolled out with `pnpm stack:preview:update`, on HealthyData `main` `a7c0f3a`.

## Known limitations and follow-up

- **The Magic Connector:** workset 6.
- **The handles of a selected connection** (bendpoints, ends): worksets 7 and 8.
- **The relationships of an end are read when the gesture meets it,** so the first check of a junction's target may still lack them. The app-api refuses what the rules do not allow, and the editor reports it.

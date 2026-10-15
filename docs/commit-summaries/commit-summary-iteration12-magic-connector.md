# Commit summary: iteration 12, the Magic Connector

## Scope

Workset 6 of iteration 12 adds the Magic Connector to the palette.

- **To an object or a connection:** it draws a relationship with a menu of the valid types, forward and in reverse.
- **To empty space, a group, or a note:** it draws a new element and a relationship to it, with menus of the relationship types and the element types.

The menus come from `core` (workset 2) under the installed rules, and what a choice makes uses the operations of worksets 3 and 5.

## GUI slice

- **Screen intent:** the modeller connects an element to another quickly, or creates a related element in one gesture, choosing from the types that the rules and the viewpoint allow, as with Archi's Magic Connector.
- **Archi's behaviour** (`MagicConnectionCreationTool`, `MagicConnectionModelFactory`, the help page `view_magic_connector`; Archi's own code, MIT; GEF's `ConnectionCreationTool` is EPL, and only its behaviour is rebuilt):
  - **the palette's entry:** "Magic Connector", first in Relations, not hidden by the viewpoint; its image is Archi's `magic_connection.png`;
  - **where it starts and ends:**
    - it starts at a concept: an element's object or a relationship's connection;
    - it takes a concept as its target unless one of the two is a relationship of the other (`setTargetEditPart`);
    - anything else, or a component it does not take, counts as empty space;
  - **on a target** (`addConnectionActions` with a target):
    - the valid types forward with Archi's phrases ("Composed of", "Assigned to", …), a separator, and the valid types in reverse ("Composed in", "Has Assigned", …), each with its icon;
    - a reverse type turns the ends round (`swapSourceAndTargetConcepts`);
    - the connection is then written as a relationship tool writes it (workset 5), with Archi's question about an existing relationship of the type;
  - **on empty space** (`addConnectionActions` and `addElementActions` without a target):
    - relationships first: the relationship types that may start at the source, each with the layers ("Strategy", …, "Implementation & Migration", "Other" with Location, Grouping, and Junction) of the element types it may go to;
    - with Ctrl, the elements first: the layers with their element types, each with its relationship types;
    - empty entries are left out, and the viewpoint filters every entry (`VIEWPOINTS_HIDE_MAGIC_CONNECTOR_ELEMENTS`, on by default);
  - **a new element** ("Create Element"):
    - its object goes into a group under the point, the container of another object under it, or else the view, with its top left at the click and its default size;
    - it gets the default name of its type, in the top-level folder of its class, and a relationship from the source to it, always forward, with its connection;
    - it is selected and its name edited in place (`EDIT_NAME_ON_NEW_OBJECT`). No ARM question follows, as in Archi;
  - **the tool** returns to selection unless it was chosen with Shift or a double click; Escape on a menu creates nothing.
- **Information architecture:**
  - the relationships of the source and the target are read before a menu opens (the relations route, cached), so that the junction rules and `hasDirectRelationship` decide the menu exactly;
  - while the gesture runs, the cached ones decide the target highlight.
- **Contract matrix:**

  | What is written | Contract |
  | --- | --- |
  | A connection to an existing target | the operations of workset 5 |
  | A new element | a compound of `createElement`, `addComponents` (the object), `createRelationship`, and `addComponents` (the connection) |

## Deviations from Archi

- **Archi's preference for the elements first** (`polarityMagicConnector`) is not offered. The relationships come first, and Ctrl swaps, as Archi's default does (refinement; a preferences dialog is in the backlog).
- **The cursor is the browser's crosshair,** not Archi's magic cursor.

## Main changes

- **`packages/diagram`:**
  - `ConnectRules.endsAnywhere`, for a tool that may end where no component takes it;
  - `ConnectionDrawn` reports the point in the model and in the window, and whether Ctrl was held;
  - the cursor is a crosshair everywhere for such a tool.
- **`apps/web`:**
  - `magicConnector.ts`: the menus with their labels, the choice an item names, the container of a new element, and the operation of a new element with its relationship;
  - `Palette.tsx`: the Magic Connector's entry and tool;
  - `ViewEditor.tsx`:
    - the tool's rules;
    - `magicAt`, which reads the relationships of the ends, shows the menu at the pointer, and writes the choice;
    - `writeConnection`, which the relationship tools and the Magic Connector share;
  - `ContextMenu.tsx`: a submenu may show an icon;
  - `i18n/en.ts`: Archi's phrases and layer titles.
- **The Magic Connector's image:** `scripts/lib/archi-icons.mjs` copies Archi's tool images next to the class icons (`TOOL_ICONS`). `THIRD_PARTY_NOTICES.md` names it.

## Tests

- **`apps/web/test/magicConnector.test.ts`:**
  - the menu on a target with its separator;
  - the menus of a new element, relationships first and elements first, under a viewpoint;
  - the choice an item names;
  - the container of a new element: a group, the container of another object, a note's, and the view;
  - the operation of a new element in a group.
- **`packages/diagram/test/dom.test.ts`:** a tool that ends anywhere reports the background and an object that its rules do not take as empty space, with Ctrl.
- **`apps/web/test/views.test.tsx`:** the palette's Relations with the Magic Connector first.
- **`tests/gui/specs/connections.spec.ts`,** on an imported copy of Archisurance:
  - the Magic Connector from Client to Insurer offers "Assigned to" and "Associated from", and creates the assignment;
  - on empty space, "Associated to" ▸ "Business" ▸ "Business Object" creates the object with its name edited in place, and the undo removes it;
  - with Ctrl, the menu starts with the layers;
  - Escape creates nothing;
  - the export passes Archi's checker.

## Validation

- **Checks:** `pnpm check` passed in full: the generators (the new image included), typecheck, lint, format, dependency rules, `pnpm test` (1474 tests in 124 files), and `pnpm test:performance` (6 tests).
- **GUI:** the full GUI suite passed on the smoke stack rebuilt with this workset: 56 tests in 9.8 min, with the Chromium in Playwright's cache (`WEBARCHI_CHROMIUM`).
- **Visual check:** the screenshot of the failing run (the menu on empty space, before the test opened the submenus by a click) showed the relationships with Archi's phrases and icons, and the layers of "Associated to", as Archi draws them.
- **Smoke tests:** not affected. No contract changed; the operations are those of worksets 3 to 5.
- **Preview:** rolled out with `pnpm stack:preview:update`, on HealthyData `main` `a7c0f3a`.

## Defects found while testing

- **The editor did not pass on `endsAnywhere`.** Its wrapper of the rules of the tool in hand gave the engine `canStart` and `canConnect` only, so the Magic Connector refused empty space. The wrapper now has a getter for it.
- **The menu closes before it reports a choice.** A close alone ended the Magic Connector before its choice arrived. The close now waits a tick, so that a choice wins.

## Known limitations and follow-up

- **The relationship phrases** are English only, as is the interface (ADR-0013).

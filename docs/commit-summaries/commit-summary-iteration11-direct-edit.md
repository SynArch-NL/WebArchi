# Commit summary: iteration 11, direct editing

## Scope

Workset 11 of iteration 11 (basic diagram editing), on the branch `iteration11`: the labels of a view are edited in place, as Archi's cell editors edit them; a new object of the palette edits its name at once; a double click opens the Properties or, on a reference, the referenced view; and the Main tab of the components without a concept (a group, a note, a plain connection) edits their name, documentation, and content, deferred from iteration 10.

## GUI slice

- **Screen intent:** the modeller clicks the label of the selected object, presses F2, or chooses Rename, types the new text over the label, and Enter applies it (Ctrl+Enter for a note, where Enter is a new line); Escape leaves it; a click elsewhere applies it. An element's object renames its element, which the tree shows at once; a group names itself; a note changes its content; a connection names its relationship or itself. A reference, a junction, and an image are not edited. Archi's behaviour (below) is the reference.
- **Information architecture:** the editor is a text field over the object's bounds at the viewport's scale, aligned as the object's text; it follows the viewport. Rename of the menu (workset 5) is enabled; in the Properties the Main tab of a group or a plain connection has an editable Name and Documentation, a note an editable Content.
- **Contract matrix:** a name is one `rename` (a concept target with the version read when the edit is committed, as the tree's rename reads it; a component target with the version of the view as read); a note's content one `setContent`; the Main tab's fields the same, and `setDocumentation` with a component target for a group or a plain connection.

## Archi sources

Archi's own code (MIT), whose behaviour is rebuilt, and GEF's (EPL), described only:

- `diagram/editparts/ArchimateElementEditPart`, `diagram/GroupEditPart`, `diagram/NoteEditPart`, `diagram/DiagramModelReferenceEditPart`, `DiagramConnectionEditPart`: `performRequest` with `REQ_DIRECT_EDIT` (a click on the text of a selected part, or the Rename action) and `REQ_OPEN` (a double click: the text edits, elsewhere the Properties open, on a reference the referenced view); `didClickTextControl`.
- `diagram/directedit/AbstractDirectEditManager`, `LabelDirectEditManager`, `MultiLineTextDirectEditManager`: the cell editor over the text figure with the figure's font, one line for a name (line breaks removed, Enter commits), several for a note's content, aligned as the object's text.
- `diagram/policies/PartDirectEditTitlePolicy` ("Rename") and `NoteEditPart.NoteDirectEditPolicy` ("Content"): the commands of a committed edit.
- `diagram/commands/CreateDiagramArchimateObjectCommand` and `CreateDiagramObjectCommand`: a new object edits its name at once (`EDIT_NAME_ON_NEW_OBJECT`, on by default; not a junction).
- `propertysections/GroupSection`, `NoteSection`, `DiagramConnectionSection`: the Main tab of the components without a concept.
- GEF's `SelectEditPartTracker` and `DirectEditManager` (EPL): the click on a part that was selected already asks for the direct edit; the editor commits when it loses the focus.

## Main changes

**`packages/diagram/src/interactions.ts`:** `labelBox` (the box around the lines of an object's label, or a line's height across the top for an empty label) and `clickedLabel`.

**`packages/diagram/src/dom.ts`:** the options `onEdit` (a click on the label of an object that was selected already, with the second click of a double click left to it) and `onOpen` (a double click elsewhere on an object or connection); a double click on a label asks to edit it.

**`apps/web/src/workbench/views/directEdit.ts` (new):** `labelEditOf`, a pure function of the scene and the stored texts to what a direct edit changes (the target, the field, the text, one line or several, the bounds, the alignment), and `labelEditOperation`.

**`apps/web/src/workbench/views/ViewEditor.tsx`:** the `LabelEditor` over the label, following the viewport; the edit started by the engine, F2, Rename (once the menu has closed and given the focus back), or a new object of the palette; committed as one rename or setContent with the version of the concept read then, or of the view as read; a double click opens the Properties or the referenced view.

**`apps/web/src/workbench/views/viewMenu.ts`:** Rename is available.

**`apps/web/src/workbench/properties/componentSections.tsx`:** the Main tab of a group or a plain connection edits the name and the documentation, of a note the content, with the versions of the view; `apps/web/src/i18n/en.ts`: "Content" and the editor's label.

**Tests:**

- `packages/diagram/test/dom.test.ts`: the second click on a label asks to edit it, not the first, nor a click elsewhere on the selected object; a double click beside the label opens, on the label edits, on the background nothing.
- `apps/web/test/directEdit.test.ts` (new): what the edit of an element's object, a group, a note, a reference, and a connection changes, and the operations of a committed name and content.
- `apps/web/test/views.test.tsx`: a click on the label of the selected Client opens the editor with its name, Enter sends one rename of the concept at the version read; F2 on a group opens the editor, Escape sends nothing, Rename from the menu opens it again and a blur commits a rename of the component with the version of the view; the Name field of the group's Main tab sends the same rename.
- `tests/gui/specs/diagram-editing.spec.ts`: on an imported copy of Archisurance, F2 renames Client in place and in the tree and is undone, a new Business Role of the palette is named in the editor at once, a double click shows the Properties, and Escape leaves the name.

## Deviations from Archi

- **The editor of a connection's label** opens with F2 or Rename and sits around the middle of the route; the click on the label of a connection is not a direct edit yet (Archi's `didClickConnectionLabel`).
- **A single click on the label of a selected object edits it,** as GEF's tracker does; the second click of a double click is left to the double click, so that a double click on a label edits once.
- **The editor is a plain text field;** Archi's cell editor takes the figure's font and grows with the text.

## Validation

- **`pnpm check`:** passed: generation, typecheck, lint, formatting, architecture, 1361 unit tests in 116 files (the 37 of the engine, the 5 of the direct edit, and the 36 of the views among them), and the 6 performance budgets.
- **GUI tests:** the eight flows of `diagram-editing.spec.ts` (8 of 8) on the smoke stack, rebuilt with this web app (`pnpm stack:test:up`), with the Chromium of Playwright's cache (`WEBARCHI_CHROMIUM`); the new flow took one-word names after a two-word name wrapped in the figure, and expects the new role in the Business folder itself.
- **Integration smoke:** not run again: no app-api, contract, fixture, or semantic change since workset 3.
- **Preview:** updated with `pnpm stack:preview:update`, install profile `demo` and its data kept.
- **HealthyData:** `main` `a7c0f3a`.

## Known limitations and follow-up

- The editor's font and size are the page's, not the figure's; the figure's font comes with the Appearance edits of iteration 13.
- The accessible name of the editor is "Label"; testing-library's queries do not reach it beside the canvas, so the web tests find it by its attribute.

# Commit summary: iteration 11, the palette and creating from it

## Scope

Workset 7 of iteration 11 (basic diagram editing), on the branch `iteration11`: a view has Archi's palette beside its canvas, and a tool of the palette creates a note, a group, a junction, or an element with its object in the view, at a click with the default size or dragged to size; a new element is a compound of `createElement` and `addComponents` (worksets 2 and 3).

## GUI slice

- **Screen intent:** the modeller picks a tool in the palette and clicks or draws on the canvas where the new object goes, also inside a group or an element; the new object is selected; Undo removes it. A tool stays on with Shift or a double click. Archi's behaviour (below) is the reference.
- **Information architecture:** the palette at the right of the canvas, as Archi's, with its groups in Archi's order: Tools, Relations, View, Specializations, and the layers Other, Strategy, Business, Application, Technology, Physical, Motivation, and Implementation and Migration, each limited to the viewpoint and left out when empty; the selection tools move there from the toolbar; the tool in hand shows pressed; the pointer is a crosshair over the canvas in a creation tool; a drag shows the rectangle it draws.
- **Contract matrix:** `addComponents` for a note, a group, or an object of a new element, in the container under the press with its bounds relative to it (`ComponentContainer`); `createElement` in the top-level folder of the class (`defaultFolderType`, the tree's top-level folders), with the profile of a specialization; both as one compound for an element, so that Undo removes the element with its object, as Archi's `CreateDiagramArchimateObjectCommand` does.

## Archi sources

Archi's own code (MIT), whose behaviour is rebuilt, and GEF's (EPL), described only:

- `diagram/ArchimateDiagramEditorPalette` and `AbstractPaletteRoot.createToolsGroup`: the groups and their order, the Junction among the relations, Note and Group in the View group, the specializations of the model, and the layers filtered by the viewpoint (`VIEWPOINTS_HIDE_PALETTE_ELEMENTS`, on); the tool entries named by `ArchiLabelProvider.getDefaultName`.
- `diagram/ArchimateDiagramModelFactory`: a new diagram object gets the default size of its figure, a group its default name and left-aligned text, an element its default name or its specialization's; `CreateDiagramObjectCommand` and `CreateDiagramArchimateObjectCommand`: the object at the drop's place, the size of the drag when there is one, the element created with its object, and the name edited at once (`EDIT_NAME_ON_NEW_OBJECT`).
- `diagram/policies/DiagramLayoutPolicy.getCreateCommand` and `ArchimateDiagramLayoutPolicy`: the container under the press takes the new object.
- GEF's `CreationTool` and `PaletteViewer` (EPL): the target is locked at the press; a click creates at the default size, a drag at the drawn size; the palette returns to the selection tool after a creation, unless the tool was chosen with Shift or a double click (Archi's help `view_palette_creation_tools`).
- Archi's help `view_palette_tools`, `view_addnew`.

## Main changes

**`packages/diagram/src/dom.ts`:** the mode `create` with a crosshair: a press starts a creation gesture in the container under it (`containerAt`), snapped to the grid when on; a drag shows the rectangle; the release reports a `Creation` with the container and the bounds, a size of 0 for a click (the figure's default); leaving the mode or a scene from outside ends the gesture.

**`apps/web/src/workbench/views/Palette.tsx` (new):** the palette, with `paletteGroups` as a pure function (the groups for a viewpoint and the model's specializations) and `PaletteTool` (a selection tool, an object of a class, or an element of a type with its specialization); `Palette.module.css` (new).

**`apps/web/src/workbench/views/ViewEditor.tsx`:** the tool in hand from the palette, kept on with Shift or a double click; the top-level folders and the model's specializations read for creating; `createAt`: the bounds relative to the container, the default size for a click (`defaultSize` of the notation), a group named and left-aligned, an element as a compound of `createElement` and `addComponents` with the client's IDs, under Archi's label "Create Element"; the new object is selected once the view that holds it is read, also after a redo; Escape puts a creation tool away. The selection tools are no longer in the toolbar.

**`apps/web/src/i18n/en.ts`:** the palette's titles and "Create Element".

**Tests:**

- `packages/diagram/test/dom.test.ts`: a click creates at the default size in the container under it, selecting and moving nothing; a drag creates at the drawn size with feedback, snapped to the grid; leaving the mode ends a gesture.
- `apps/web/test/views.test.tsx`: the groups in Archi's order with their entries and the tools moved from the toolbar; a note at a click as `addComponents` with its default size and the tool back to selection; an element as a compound of `createElement` in the folder of its class and `addComponents` drawn to size, the tool kept with Shift, and put away with Escape.
- `tests/gui/specs/diagram-editing.spec.ts`: a Business Actor at a click and a note drawn to size on an imported copy of Archisurance, the new object selected, and both undone.

## Deviations from Archi

- **The name of a new object is not edited in place yet:** the object is selected and its name is edited in the Main tab until the direct editing of workset 11.
- **The Magic Connector, the relationship tools, and the Connection tool** are iteration 12; **the Legend tool** waits for the legends (backlog). The Relations group holds the Junction alone until then.
- **Archi's palette drawers can be collapsed and the palette hidden;** WebArchi's palette is always shown, with every group open.
- **The ARM question on a new element in a container** (`createRelationWhenAddingNewElement`) is iteration 12.

## Validation

- **`pnpm check`:** passed: generation, typecheck, lint, formatting, architecture, 1329 unit tests in 113 files (the 46 of the engine and the 24 of the views among them), and the 6 performance budgets.
- **GUI tests:** 44 of 44 on the smoke stack, rebuilt with this web app (`pnpm stack:test:up`), with the Chromium of Playwright's cache (`WEBARCHI_CHROMIUM`): 40 of the full run, and the four flows of `diagram-editing.spec.ts` run again after two of them were adjusted to the palette beside the canvas (the resize flow takes the south-west handle, which stays in the narrower area; the heading "Note" is scoped to the properties, since the Hints panel shows one too).
- **Integration smoke:** not run again: no app-api, contract, fixture, or semantic change since workset 3.
- **Visual check:** the palette beside the Layered View on the preview, with the tool in hand pressed.
- **Preview:** updated with `pnpm stack:preview:update`, install profile `demo` and its data kept.
- **HealthyData:** `main` `a7c0f3a`.

## Known limitations and follow-up

- A new element takes the default figure type 0; Archi's preference per class (`DEFAULT_FIGURE_PREFIX`) comes with the defaults of iteration 13.
- The default colours of Archi's preferences are not stored on a new object, as Archi does not store them by default either (`ColorFactory.setDefaultColors` with "save default colours" off).

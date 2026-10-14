# Commit summary: iteration 11, the editing foundation of the view

## Scope

Workset 4 of iteration 11 (basic diagram editing), on the branch `iteration11`: the view in the editor area becomes the place where the diagram edits of the next worksets happen. The engine stays mounted while the view is read again after an edit, selection works as Archi's selection tools select, the view has Archi's context menu, and the component targets and versions of worksets 2 and 3 reach the client. Nothing in a view is edited yet; the items of the later worksets are in the menu, disabled.

## GUI slice

- **Screen intent:** the modeller selects one or more objects and connections of a view, by a press, with Ctrl and Shift, with a marquee, or all at once, sees the selection in the properties, and reaches the actions of the selection by its context menu or its keys. Archi's behaviour (below) is the reference.
- **Information architecture:** the toolbar gains the two selection tools of Archi's palette until the palette of workset 7 holds them; the selection shows on the canvas with GEF's handles, the primary selection dark; the properties panel shows one object's concept or component, "(Multiple Selection)" for several, or the view; the menu opens at the pointer or, by the keyboard, at the primary selection.
- **Contract matrix:** no new contract. The view read model's `versions` (workset 2) are read with the view and reach the Properties tab of a component; the engine's selection carries component IDs for the operations of the next worksets.

## Archi sources

Archi's own code (MIT), whose behaviour is rebuilt, and GEF's (EPL), described only:

- `diagram/AbstractDiagramEditor` and `AbstractPaletteRoot.createToolsGroup`: the selection tool and the marquee stack; a drag on the background is a marquee; the space bar or the middle button pans (Archi's help `view_nav`, `view_palette_tools`).
- GEF's `SelectEditPartTracker` and `MarqueeDragTracker` (EPL): a plain press selects alone, on the release when the part was selected; Ctrl toggles; Shift adds and makes the primary selection; a marquee selects the nodes wholly within it (`BEHAVIOR_NODES_CONTAINED`), and with the marquee tool the connections within it too; Shift adds, Ctrl toggles.
- `diagram/actions/SelectAllAction`: Ctrl+A selects every object and the connections.
- `diagram/AbstractDiagramEditorContextMenuProvider` and `ArchimateDiagramEditorContextMenuProvider`: the groups and order of the menu: Undo and Redo; Cut, Copy, Paste, Delete, Delete from View (keep children), Delete from Model; Rename, Select in Model Tree, Select Objects of Same Type; Order ▸; Position ▸; Properties, with the enablement of `DeleteContainerAction`, `DeleteFromModelAction`, and `SelectElementInTreeAction`.
- GEF's edit parts refresh in place when the model changes; the engine does the same with `update`.

## Main changes

**`packages/diagram/src/interactions.ts`:** the selection as pure functions: `Selection` with its primary selection, `pressSelection` (a press with its keys), `marqueeResult` and `marqueeSelection` (what a marquee selects, with the keys), `rectangleBetween`, `selectAll`, and `keptSelection` (a selection without what a scene no longer has).

**`packages/diagram/src/dom.ts`:**

- the modes `select`, `marquee`, and `connect`; in the editing modes a press selects as GEF's tool does, a drag on the background draws a marquee with feedback, a click on the background selects nothing, and the pointer is captured for the gesture; `onSelectionChange` reports what the user selected; `select`, `selection`, `selectAll`, `targetAt` (what lies at a point of the window, for a menu), and `cancel`;
- the primary selection has dark handles, the others light ones (`data-handle`);
- the background pans with the space bar held, the middle button, or in read-only mode; a plain drag no longer pans in the editing modes;
- `update` keeps the selection, without what the new scene lacks, and the viewport, and ends a gesture under way;
- without `onChange`, a press moves nothing: the drag of the iteration 6 spike waits for workset 5.

**`apps/web/src/workbench/views/ViewEditor.tsx`:**

- the engine is mounted once the scene is there and kept: a new scene after an edit is an `update`, so the viewport and the selection stay; what the edit took out of the view leaves the selection;
- the engine's selection becomes the workbench's: the concept of each object or connection that shows one, with its component, the component itself otherwise, "(Multiple Selection)" for several, the view for none; with Link to Editor the first concept shows in the tree;
- the selection tools in the toolbar; Ctrl+A, Escape (ends a gesture), Alt+Enter (the properties), Shift+F10 and the menu key (the menu at the primary selection); the canvas takes the focus on a press;
- the context menu at the pointer: a right click outside the selection selects what it is on, alone, or nothing on the background; Undo, Redo, Select in Model Tree, and Properties act; the rest waits for its workset.

**`apps/web/src/workbench/views/viewMenu.ts` (new):** the entries of the menu for a selection, a pure function, in Archi's order and enablement.

**`apps/web/src/workbench/properties/PropertiesTab.tsx`:** the Properties tab reads the properties of a component without a concept (a group, a note) from its view, with the component's version from the view's `versions`; before, a component target made it throw. The property operations of workset 2 apply to it, so the user properties of a group are editable already (workset 11 brings the rest).

**`apps/web/src/i18n/en.ts`:** the tools, the menu, and their labels.

**Tests:**

- `packages/diagram/test/interactions.test.ts`: the selection functions.
- `packages/diagram/test/dom.test.ts`: a press with Ctrl and Shift, the release that selects alone, the marquee with both tools and with the keys, no move without `onChange`, the selection and viewport kept through `update`, Select All, `targetAt`, and `cancel`.
- `apps/web/test/views.test.tsx`: several objects with Ctrl and "(Multiple Selection)", Ctrl+A, a plain click again; the menu of the selection with Archi's items and their keys, Select in Model Tree, and the menu of the background; the engine kept with its viewport and selection when the model is read again. `render.tsx` hands the query client back for that.
- `tests/gui/specs/views.spec.ts`: Ctrl, Ctrl+A, a marquee, the primary selection's handles, and the menu with Select in Model Tree on the smoke stack, on the demo model, read-only.

## Deviations from Archi

- **The wheel zooms, not scrolls:** Archi scrolls with the wheel and zooms with Ctrl and the wheel; the engine kept its wheel zoom of iteration 7.
- **Archi's marquee stack offers five behaviours** (nodes contained or touched, with or without connections, connections only); WebArchi offers two: objects within, and objects and connections within (the refinement).
- **The Viewpoint ▸ and Connection Router ▸ submenus are not in the menu:** the viewpoint is set in the Main tab; the router comes with the connections of iteration 12.
- **Select Objects of Same Type, Cut, Copy, and Paste are shown disabled:** iteration 14.

## Validation

- **`pnpm check`:** passed: generation, typecheck, lint, formatting, architecture, 1310 unit tests in 113 files (the 34 of the engine and the 17 of the views among them), and the 6 performance budgets.
- **GUI tests:** 38 of 38 on the smoke stack, rebuilt with this web app (`pnpm stack:test:up`), with the Chromium of Playwright's cache (`WEBARCHI_CHROMIUM`). The flow of iteration 7 that panned the background with a plain drag now holds the space bar, as Archi pans.
- **Integration smoke:** not run again: no app-api, contract, fixture, or semantic change since workset 3, whose run passed (75 of 75).
- **Visual check:** on the preview, two figures selected with Ctrl (the primary selection with dark handles), the marquee, and the context menu of the selection with its disabled items.
- **Preview:** updated with `pnpm stack:preview:update`, install profile `demo` and its data kept.
- **HealthyData:** `main` `a7c0f3a`.

## Known limitations and follow-up

- A plain press on a selected object does not drag the selection yet; workset 5 moves the selection as one `setBounds`.
- The menu's Delete, Rename, Order, and Position wait for worksets 5 to 11.

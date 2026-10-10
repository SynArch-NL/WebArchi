# Commit summary: iteration 7, views in the editor area

## Scope

Workset 8 of iteration 7, on the branch `iteration07`: views open read-only in tabs of the workbench's editor area, drawn by the own engine of ADR-0012, with the outline of the active view. The GUI slice protocol (development agreements §11) applies:

- **Screen intent.** Look at a view as in Archi's diagram editor:
  - pan, zoom, and fit;
  - select a figure to see its properties;
  - follow the view in the tree when the tree is linked;
  - see where you are in the outline.
- **Contract matrix.** No new contracts. A view is `GET /api/models/{modelId}/views/{viewId}` (iteration 5), already read by the properties of workset 7; finding its folder is the tree path of workset 7.
- **Mock/fixture slice.** The recorded Layered View (`4056`).
- **GUI slice:**
  - the editor tabs;
  - the outline panel;
  - opening from the tree and from "Used in Views";
  - "Link to Editor".

The spike page of iteration 6 leaves the web app here, as planned.

## Archi sources

All rebuilt, no code ported:

- **Opening a view.** `handleOpenAction` of `archi-master/com.archimatetool.editor/src/com/archimatetool/editor/views/tree/TreeModelView.java`: a double click, or Enter, on a view in the tree opens it. `EditorManager.openDiagramEditor` brings an open view to the front instead of opening it twice.
- **"Used in Views".** `UsedInViewsSection` opens the view and selects the concept in it (`selectObjects`).
- **Linking.** `…/views/tree/TreeSelectionSynchroniser.java` with `LINK_VIEW`, which is off by default (`PreferenceInitializer`):
  - the properties always follow the selection in the active part;
  - only when the tree is linked ("Link to Editor" in its toolbar) does a selection in the view select the concept in the tree;
  - with the link on, a selection in the tree selects the concept's figures in the open views, and activating a view selects it in the tree.
- **The active editor** decides the viewpoint filter of the tree (`TreeViewpointFilterProvider`, workset 6). Archi keeps the last active editor when another part activates, and so does the workbench.
- **The outline.** `…/diagram/OverviewOutlinePage.java`: a thumbnail of the active view with the visible part as a rectangle that a press or a drag moves. draw2d's `ScrollableThumbnail` is rebuilt on the notation's drawing, without its code.
- **The selection** shows as GEF draws it: a border with eight handles on an object, a handle on each point of a connection. It is rebuilt in the engine (archi-analysis §4.13).

### Deviations from Archi

- **Selection.** A press on a figure without a concept (a group, a note, a view reference) and on the background shows the properties of the view. Archi shows the properties of the diagram component, which come with the editing iterations.
- **The wheel zooms,** as the engine of iteration 6 does. Archi scrolls with the wheel and zooms with Ctrl and the wheel. The toolbar of a view has Zoom Out, Normal (100%), Zoom In, and Fit; Archi has a zoom combo with more levels.
- **The canvas stays white in the dark theme,** as Archi draws views.
- **Open views are kept in the browser's layout,** with the model they belong to; a layout restored for another model leaves them closed. Eclipse keeps open editors per workspace.

## Main changes

- **`packages/diagram/src/dom.ts`:**
  - **read-only mode:** a press reports the connection or object under the pointer through `onSelect`, connections first, as they lie above the objects; nothing moves or is added;
  - **selection:** `select(ids)` draws the selection in a fourth layer above the others, with handles that keep their size when zoomed;
  - **navigation:** `zoomTo(scale)`, `panTo(point)`, `reveal(id)` (scrolls to a figure out of view), and `size()`;
  - `onViewport` reports every change of the viewport;
  - **zoom area:** d3-zoom's extent is the host's size, not the SVG's relative length;
  - `rules` is optional; without rules no relationship can be drawn.
- **`apps/web/src/workbench/views/`:**
  - **`ViewEditor.tsx`:**
    - builds the scene of the view (text measured on a canvas, or approximately without one) and mounts the engine read-only;
    - opens at 100%, with the zoom toolbar;
    - names its tab after the view;
    - selects as described above, and registers as the active view and diagram while its tab is active.
  - **`OutlinePanel.tsx`:** the thumbnail of the active diagram, drawn with the notation's `drawObject` and `drawSceneConnection` (escaped by `svgMarkup`), with the visible part, and panning by press and drag.
- **`apps/web/src/workbench/diagrams.ts`:** a small store of the active diagram outside React, which the outline follows through `useSyncExternalStore`.
- **`apps/web/src/workbench/WorkbenchContext.tsx`:**
  - `openView`, the active view as a state setter, `linked` (kept per browser), and the diagram store.
- **`apps/web/src/workbench/Workbench.tsx`, `layout.ts`, `panels.tsx`:**
  - a view opens as a tab next to the other views, with its model and the concept to select as parameters;
  - a restored layout closes the views of another model and keeps the titles of the panels from the catalogue;
  - the outline panel is real.
- **`apps/web/src/workbench/tree/`:**
  - a double click or Enter on a non-folder item is its primary action, which opens a view;
  - "Link to Editor" in the toolbar of the Models panel.
- **`apps/web/src/workbench/properties/sections.tsx`:** "Used in Views" opens the view with the concept selected.
- **`apps/web/src/i18n/en.ts`:** the texts of views and the link.
- **The spike page leaves:**
  - removed: `apps/web/spike.html`, `apps/web/src/spike/`, its build entry in `vite.config.ts`, `tests/integration/measure-engines.mjs` with `pnpm measure:engines`, and the smoke step that served the page;
  - its report stays in `docs/measurements/iteration06-engines.md`;
  - opening views in the workbench is measured in iteration 8 (backlog).
- **Tests:**
  - **`packages/diagram/test/dom.test.ts`,** five new tests:
    - selecting on a press;
    - nothing changes in read-only mode;
    - the selection's handles;
    - zooming within the limits and panning, with the viewport reported;
    - revealing a figure out of view.
  - **`apps/web/test/views.test.tsx`:**
    - opening from the tree, once;
    - the properties of a pressed figure and of the background, with the tree unlinked;
    - "Link to Editor" both ways;
    - opening from "Used in Views" with the concept selected;
    - the outline, and its empty state when the view closes;
    - the views of this model reopened with the layout, those of another model not.
- **Documentation:**
  - `docs/testing.md`: the engine measurements are gone, and the component tests have their own heading;
  - `THIRD_PARTY_NOTICES.md`: the view editor and the outline;
  - `docs/todo.md`: workset 8 done, the measurement of iteration 8 in the backlog, and the next step.

## Validation

- **Tests:** 49 web and 23 diagram tests, two runs in a row without failures or noise.
- **In headless Chromium,** against the smoke stack through the dev server:
  - the Layered View opened from the tree in a tab, drawn with its 37 figures, at 100%, with the outline showing the visible part;
  - a press on Client showed its handles and "Client (Business Actor)" in the properties;
  - with "Link to Editor" on, the tree showed Business > Actors > Client selected;
  - a press on the outline moved the view;
  - with the Organisation Structure View active (viewpoint Organization), the business processes in the tree were grey.
- **`pnpm check`:** passed with 848 tests:
  - the generate check;
  - typecheck, lint, and format;
  - dependency rules (254 modules);
  - tests and performance.
- **Build:** the workbench chunk is 664 kB (149 kB gzipped; 461 kB before). The engine, the notation, and d3 moved into it from the spike page, and the main chunk is unchanged.
- **Integration smoke:** 41/41 steps passed on a fresh smoke stack, with HealthyData at `main` `a896b3c` (`pnpm healthydata:check`: preview and test OK). There is one step fewer: the spike page.
- **Preview:** updated with `pnpm stack:preview:update`; install profile `demo` and its data kept.
- **HealthyData:** `main` `a896b3c`.

## Known limitations and follow-up work

- **The figures are those of the notation of iteration 6.** Iteration 8 completes the rendering:
  - all figures;
  - label expressions;
  - dimming by viewpoint in the view;
  - its measurement.
- **Not yet:**
  - the properties of diagram components;
  - multiple selection;
  - marquee selection;
  - keyboard navigation in a view.
- **Archi's preference of wheel scrolling versus zooming is not offered.**

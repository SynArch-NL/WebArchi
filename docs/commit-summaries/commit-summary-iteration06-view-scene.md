# Commit summary: iteration 6, view scene

## Scope

Workset 4 of iteration 6, on the branch `iteration06`: the view scene in `packages/notation`. It takes the view as the view read model gives it and builds an engine-neutral scene. Both prototypes draw that scene, and it is checked against the model within 1 px for the three views of the spike.

It also includes the small contract change the scene needs: the view content of the app-api now gives each concept the attributes its figure depends on.

## Archi sources

**Ported (MIT):**

- `com.archimatetool.editor/…/model/DiagramModelUtils.java`: `shouldBeHiddenConnection`. A connection between an object and the object it is nested in is hidden, and so is a connection on a hidden connection. This uses Archi's default preferences from `preferences/PreferenceInitializer.java` and `ConnectionPreferences.java`: nested connections on, and all eleven relationship types hidden.
- `com.archimatetool.editor/…/diagram/figures/AbstractContainerFigure.java`: `getDefaultSize`, which makes a container 10 px larger than its furthest child.
- `getAbsoluteBendpointPositions`, already ported in workset 2, now also takes reference points (`bendpointsBetween`).

**Rebuilt from the behaviour of draw2d and GEF (EPL-2.0), without their code:**

- a width or height of -1 takes the preferred size, each dimension on its own (XYLayout);
- the paint order: objects in model order, each parent before its children, and all connections above them in a layer of their own;
- the bendpoints of a connection that ends on a connection follow the reference point of that end's anchor, which is the middle of the connection (RelativeBendpoint);
- a connection seen as the remote figure of an orthogonal anchor: the box around its points.

## Main changes

- **`packages/notation/src/scene.ts`** (new):
  - The input types follow the core model: `ViewInput`, `ViewNode`, `ViewConnection`, and `SceneConcept`, as the view read model gives a concept.
  - `buildScene` gives:
    - objects with absolute bounds, each with its figure and label drawn at (0, 0), so an engine only places them;
    - connections with their route, style, colour, and text, and whether Archi hides them;
    - the number of placeholders.
  - `routeConnections`:
    - each end on its object, through the orthogonal anchor of the figure or the ellipse of a junction, or on the middle of the connection it ends on;
    - connections on connections are routed after the connections they end on; connections that wait on each other in a circle get no route.
  - `moveObject` moves an object with everything nested in it. It routes only the connections on what moved, and the connections on those; the other connections stay the same objects, so an engine can skip them. `addConnection` adds a routed connection. These serve the two interactions of the prototypes.
- **`packages/notation/src/draw.ts`** (new): `drawObject` and `drawSceneConnection`, the drawing of a scene object at (0, 0) and of a connection. Both prototypes use the same drawing, so they differ only as engines. A label is clipped to its box by a nested `svg` element, which `SvgElement` now allows.
  - `sceneExtent`.
- `packages/notation/src/geometry.ts`: `bendpointsBetween`, the bendpoint formula between two reference points.
- `packages/notation/src/text.ts`: documents that the label box also clips the text, as draw2d clips a figure to its bounds.
- **`apps/app-api`:**
  - `read-contract.ts`:
    - `ViewConcept`, a concept reference with `accessType`, `directed`, and `junctionType`, in `ViewContent.concepts`;
    - the three fields are defined once (`NotationFields`) and shared with `ConceptDetails`;
    - the description of `accessType` now gives the value `readWrite` as the route answers it (it said "readwrite").
  - `reader.ts`:
    - `notationFields`, shared by the concept details and the view content;
    - the view content gives the fields for every concept.
- **Tests:**
  - `packages/notation/test/scene.test.ts`:
    - unit tests for nesting, default sizes, placeholders, routes with and without bendpoints, connections on connections, hidden connections, access arrows, moving, and adding;
    - the 1 px check of the three views (below).
  - `apps/app-api/test/reader.test.ts`: over the kitchen sink, every concept of every view gives the same `accessType`, `directed`, and `junctionType` as its concept details, and the views show every variant.
  - `tests/integration/read-smoke.mjs`: the view step checks these fields of every concept against the file.
- `THIRD_PARTY_NOTICES.md`: a row for `scene.ts`.
- `docs/todo.md`: workset 4 done, and the next step.

## The 1 px check of the three views

For the Layered View (37 objects, 28 connections), the Business Function View (10, 19), and the Actor Cooperation View (21, 26):

- every object of the scene lies exactly at the absolute bounds that `DiagramModelUtils.getAbsoluteBounds` gives from the model;
- every bendpoint lies exactly where `getAbsoluteBendpointPositions` puts it;
- every end of a connection lies on the border of its figure within 1 px; on a rounded corner, on its arc;
- every connection without bendpoints between objects that overlap on one axis is straight, as the orthogonal anchor makes it;
- no object is a placeholder: the notation draws every figure in these views.

A render of the three views by headless Chromium from the scene looked like Archi's Archisurance. That render is a scratch script, not committed; it served as a visual check, with labels clipped to their box.

## Choices and deviations from Archi

- **Bendpoint rounding.** The scene follows `DiagramModelUtils`: Java's `(int)` truncates towards zero. On screen, draw2d's relative bendpoints may round differently (floor, perhaps with a small epsilon). For negative coordinates, or for sums just below an integer, that can move a bendpoint by 1 px. The reference exports of Archi would settle this; until then the model's own formula is the reference.
- **Paint order of connections:** the order in which the objects are visited, each object's connections followed by the connections on them. GEF's order can differ where connections cross, which matters only for overlapping lines.
- **Connections in a circle**, which wait on each other's middle, get no route; Archi has no defined route for them either.
- **Not yet** (iteration 8):
  - the label of a connection and its position;
  - the Manhattan router;
  - the filtering of connections other than nesting, such as by viewpoint.

## Validation

- `pnpm check` passed with 762 tests: generate check, typecheck, lint, format, dependency rules (197 modules), tests, and performance. An earlier run failed on lint (an optional chain in the scene test), fixed before the commit.
- **Integration smoke:** 36/36 steps passed on a fresh smoke stack (`pnpm stack:test:down` and `up`), with HealthyData at `main` `a896b3c` (`pnpm healthydata:check`: preview and test OK). The view step of the read smoke now also checks the figure attributes of the concepts of every view, for the demo model (17 views) and the imported kitchen sink (15 views).
- **Preview:** updated with `pnpm stack:preview:update`, for the contract change of the app-api; HealthyData `a896b3c`, install profile `empty` as before, data kept.

## Known limitations and follow-up work

- The scene is checked against the model, not against Archi's pixels. The reference exports remain the open check of archi-analysis §4.3.
- Labels are measured by the engine. Tests use the approximate measure; the spike page measures with the browser.

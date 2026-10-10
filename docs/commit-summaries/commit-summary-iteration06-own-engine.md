# Commit summary: iteration 6, prototype A, the own SVG engine

## Scope

Workset 5 of iteration 6, on the branch `iteration06`: prototype A of the spike, an own SVG diagram engine in the new package `packages/diagram` (`@webarchi/diagram`). It draws the scene of `packages/notation` in the browser, with pan and zoom and the two interactions of the spike, on a local copy of the view:

- moving a nested element with its connections;
- drawing a relationship to a relationship within the relationship rules.

The engine needs a page to run in, so the spike page of the web app starts here, with prototype A in one pane. Workset 6 adds prototype B beside it; workset 7 finishes the page and puts it on the preview.

## Archi sources

None are ported in this workset. The gestures follow Archi's behaviour as GEF provides it (EPL-2.0), rebuilt without its code:

- dragging an object moves what is nested in it, in whole pixels;
- drawing a connection gives feedback on whether the target allows it.

The relationship rules are those of `@webarchi/core`, ported in iteration 2 from `RelationshipsMatrix` and `ArchimateModelUtils`.

## Main changes

- **`packages/diagram`** (new, browser only):
  - `src/viewport.ts`: the viewport as d3-zoom transforms it, conversion between screen and model, and fitting a view at most at 100%, as Archi opens a view.
  - `src/interactions.ts`: the gestures as pure state transitions over a scene:
    - the topmost object under the pointer;
    - the topmost visible connection within 4 px;
    - dragging from where the drag started, in whole pixels;
    - drawing a relationship from an object or a connection to an object or a connection (a connection first, since it lies on top), with the types that the rules allow, and adding the first of them.
  - `src/dom.ts`, `mountDiagram`:
    - an SVG element with layers for objects, connections, and feedback;
    - a keyed update that only moves the nodes of moved objects and redraws only the connections that changed;
    - pan on the background and zoom with the wheel (d3-zoom);
    - pointer events for the gestures, with feedback while drawing a relationship;
    - `onChange` hands every changed scene to the page.
  - Tests:
    - `test/interactions.test.ts`: hit testing, dragging, and drawing relationships, including one to a relationship, with the rules of the core; the viewport.
    - `test/dom.test.ts`, in happy-dom: drawing, the keyed update, dragging and drawing with pointer events, and cleanup.
- **`packages/notation`:**
  - `text.ts`: `cssFont` and `canvasMeasure`, a text measure with a canvas, shared by both prototypes.
  - `scene.ts`: `addConnection` routes only the new connection, keeps the others as the same objects, and hides the new connection as Archi would.
- **`apps/web`:**
  - `spike.html` and `src/spike/main.ts`, `spike.css`: the spike page, without React. It:
    - lists the models through the app-api and chooses Archisurance;
    - offers the three views of the spike;
    - reads a view, builds its scene with the browser's font metrics, and mounts each engine in a pane.

    Modes "Select and move" and "Draw relationship", a fit button, and timings for reading, the scene, and the first render.
  - `vite.config.ts`: `spike.html` as a second entry of the build.
  - `Dockerfile`: the web build copies `core`, `notation`, and `diagram`.
  - `package.json`: the three workspace packages.
- **Dependencies:**
  - `d3-zoom` and `d3-selection` 3.0.0 (ISC), named as helpers for an own engine in technology choices §3. They bring `d3-dispatch`, `d3-drag`, `d3-interpolate`, `d3-transition`, `d3-color`, and `d3-timer` (ISC) and `d3-ease` (BSD-3-Clause).
  - `happy-dom` 20 (MIT) as a dev dependency of `packages/diagram`, for the DOM tests.
- `.dependency-cruiser.cjs`: the rule against Node built-ins in browser code now covers `packages/diagram/src` as well.
- `tests/integration/smoke-suite.mjs`: a step that the web serves the spike page and its script.
- `vitest.config.mjs` and `docs/testing.md`: the unit tests run on half the processors (`maxWorkers: '50%'`). With one worker per processor (22 on this machine), every worker imported the large modules at once. The run took 69 s instead of 22 s, and three tests that read all of Archisurance hit their timeouts. That was the cause of the flaky `read-routes` hook of workset 2 as well.
- `docs/todo.md`: workset 5 done; worksets 6 and 7 build on the spike page; the next step.

## Found and fixed while testing in the browser

- **Lost connection nodes.** The keyed update removed a node it had to redraw and then inserted the new node before the removed one, which the browser refuses. After a redraw of several connections, nodes went missing. The new node now takes the place of the old one. A regression test in `test/dom.test.ts` covers it.
- **Text selection.** Dragging over labels selected their text. The engine now prevents the default action when a gesture starts, and the SVG has no text selection.
- **Pointer capture.** It can fail for a pointer that is no longer active. The engine now ignores that, and no longer releases the capture itself: the browser does so after `pointerup`.

## Validation

- **In a real browser** (the built-in browser on `pnpm dev`, against the smoke stack's HealthyData):
  - The Layered View of Archisurance: read in 75–90 ms, scene in 7–26 ms, first render in 11–13 ms.
  - Moving the nested "Accept" process: its connections follow.
  - Dragging a group: everything nested in it moves along.
  - Zooming with the wheel.
  - Drawing an association from "Premium Payment Service" to the triggering relationship between "Valuate" and "Pay": the feedback offered `AssociationRelationship`.
  - Then moving "Valuate": the new relationship followed the middle of the relationship it ends on.
  - A fresh page ran the whole sequence without errors in the console.
- `pnpm check` passed with 778 tests: generate check, typecheck, lint, format, dependency rules (205 modules), tests, and performance. The first run failed: three heavy tests timed out under the parallel load, which the worker limit above fixes.
- **Integration smoke:** 37/37 steps passed on a fresh smoke stack, with HealthyData at `main` `a896b3c` (`pnpm healthydata:check`: preview and test OK). This includes the new step for the spike page, whose production build on the smoke stack read and drew the Layered View (scene 3.6 ms, first render 4.2 ms).
- **Preview:** updated with `pnpm stack:preview:update`, install profile `empty` as before, data kept. `/spike.html` answers 200. Since the preview stores no models, the page says so; the spike needs Archisurance there (workset 7).
- **HealthyData:** `main` `a896b3c`.

## Known limitations and follow-up work

- The relationship rules see an empty relationship graph: the view read model gives the concepts of a view without their relationships, so the junction rules cannot check what a junction already connects. The editing iterations need the relationships of the concepts involved.
- **Reparenting:** dragging an element out of its parent does not move it to another parent; Archi would. This belongs to the editing of iteration 9 onwards, with its app-api contract.
- **Performance:** hit testing scans the objects and connections. With 500 objects that is measured in workset 8; `rbush` is the planned spatial index if needed.

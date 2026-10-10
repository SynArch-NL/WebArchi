# Diagram engine measurements, iteration 6

The two prototypes of the diagram engine spike (iteration 6, decision C, [ADR-0012](../adr/0012-diagram-engine.md)):

- A, the own SVG engine (`packages/diagram`);
- B, JointJS core (`@joint/core` 4.3.3, in `apps/web/src/spike/jointjs.ts`).

They were measured with `pnpm measure:engines` (`tests/integration/measure-engines.mjs`, `docs/testing.md`), which runs the measurement mode of the spike page (`/spike.html?measure=1`) in headless Chromium.

## Setup

- **The stack:** `webarchi-smoke` with HealthyData `main` `a896b3c`, and the production build of the web app.
- **The browser:** headless Chromium 138 (Playwright's headless shell), window 1600 by 1000, device pixel ratio 1, on the development machine of the earlier measurements.
- **The views:**
  - the three views of the spike in Archisurance, read through the app-api;
  - a synthetic view of 500 objects (20 groups of 24 elements, nested in four rows, and 599 relationships), generated on the page.
- **What is measured:**
  - **The first render:** the time until an engine's DOM is complete, at once for A and at JointJS's `render:done` for B. The browser paints both at the end of that frame.
  - **Fidelity:** the largest deviation of the drawn positions and routes, read from each engine's DOM, from the scene of the notation, and what is missing.
  - **Dragging:** 60 steps through each engine's own gesture. Per step: the time until the next frame (at least the display interval, 16.7 ms), and the JavaScript work (the event handling plus the frame callbacks before the measurement's own, where JointJS draws).
- **Three runs.** The tables give the median of the three runs; the second run was slower on everything, as the machine was busier.

## Fidelity

| View | Objects | Routes | A: largest deviation | A: missing | B: largest deviation | B: missing |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Layered View | 37 | 28 | 0 px | 0 | 0 px | 0 |
| Business Function View | 10 | 19 | 0 px | 0 | 0 px | 0 |
| Actor Cooperation View | 21 | 26 | 0 px | 0 | 0 px | 0 |
| 500 objects, after all drags | 500 | 599 | 0 px | 0 | 0 px | 0 |

Both engines draw the geometry of the notation exactly, because both draw the same scene: A by itself, B through anchor functions that answer the routes of the scene. The 1 px criterion of the iteration therefore applies to the notation, and the notation meets it for the three views against the model (workset 4). Fidelity does not separate the engines; it would only if JointJS computed the geometry itself, and JointJS has no Archi anchors to compute it with.

## Speed

**The first render** (median of three runs):

| View | Read | Scene | A | B |
| --- | ---: | ---: | ---: | ---: |
| Layered View | 141 ms | 20.8 ms | 6.5 ms | 44.4 ms |
| Business Function View | 99 ms | 2.4 ms | 1.4 ms | 17.4 ms |
| Actor Cooperation View | 111 ms | 7.4 ms | 2.1 ms | 17.1 ms |
| 500 objects | | 28.3 ms | 51.4 ms | 251.7 ms |

**Dragging in the view of 500 objects** (median of three runs; per step):

| Gesture | Engine | Frame, median | Frame, 95th percentile | Work, median | Work, 95th percentile |
| --- | --- | ---: | ---: | ---: | ---: |
| a group with 24 nested elements and their relationships | A | 16.6 ms | 20.2 ms | 3.6 ms | 16.3 ms |
| | B | 19.6 ms | 27.0 ms | 15.2 ms | 21.0 ms |
| a nested element | A | 16.7 ms | 17.1 ms | 2.1 ms | 11.2 ms |
| | B | 16.9 ms | 17.5 ms | 3.6 ms | 19.7 ms |

- **A** drags a group with 24 nested elements and their relationships at the display rate (60 frames per second), with a few milliseconds of work per step.
- **B** does about four times the work per step for that group. Its median frame takes longer than the display interval, so it drops frames.
- For a single nested element both keep up.
- The first render of B takes five times as long as that of A for 500 objects, and seven to twelve times as long for the small views, where JointJS's frame dominates.

## Size and code

| | A: own engine | B: JointJS core |
| --- | --- | --- |
| Code of the prototype | 561 lines (`packages/diagram/src`): DOM update, gestures, viewport | 439 lines: the synchronisation of two models, anchors, markers, pan and zoom |
| Library | `d3-zoom` and `d3-selection` (with their d3 dependencies) | `@joint/core` |
| Production build | the spike page with A, the notation, and the core: 196 kB (37 kB gzip) | JointJS and prototype B as a chunk of their own: 428 kB (129 kB gzip) |
| Tests | 15 tests: gestures and viewport, and the DOM in happy-dom | none (spike page code) |

Both build on the 2,600 lines of `packages/notation`, which hold Archi's geometry, figures, and the scene.

## Observations

- **The two-way synchronisation in B** is the largest share of its code, and the source of its subtle behaviour:
  - JointJS keeps its own graph; every gesture is translated into the scene and back;
  - the anchor functions must read a scene that is already updated when JointJS draws, which works only because JointJS draws on the next frame.

  Technology choices §3 named this two-model synchronisation as the main risk of a library with its own graph model; the spike confirms it.
- **JointJS core lacks parts of an editor** that WebArchi needs:
  - pan and zoom gestures, which JointJS+ has;
  - a relationship from a relationship, as links carry no magnet;
  - selection, snap lines, and undo, which are JointJS+ features as well.

  The prototype built pan and zoom itself; an own engine builds all of these anyway.
- **Quirks found in B:**
  - magnets work only inside a cell;
  - link-to-link needs a custom `validateConnection`;
  - the types of `getCell` and `findView` claim to always find something;
  - asynchronous rendering does not run in a tab that the browser does not paint.
- **Bugs found in A,** both with regression tests:
  - a DOM update that lost nodes;
  - text selection while dragging.

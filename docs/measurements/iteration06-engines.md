# Diagram engine measurements, iteration 6

The two prototypes of the diagram engine spike (iteration 6, decision C, [ADR-0012](../adr/0012-diagram-engine.md)):

- A, the own SVG engine (`packages/diagram`);
- B, JointJS core (`@joint/core` 4.3.3, in `2f0fbfa:apps/web/src/spike/jointjs.ts`, removed in iteration 7).

They were measured with `pnpm measure:engines` (`dfa79db:tests/integration/measure-engines.mjs`, removed in iteration 7 with the spike page), which runs the measurement mode of the spike page (`/spike.html?measure=1`) in headless Chromium.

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
- **Three runs.** The tables give the median of the three runs. Every drag moved its object exactly as far as asked, which the script checks.
- **Revised after the review of the pull request.**
  - The first three runs measured prototype B with a linear search of the scene in its anchor functions, on every link end.
  - That overhead of the prototype, not of JointJS, made B look slower: 252 ms for the first render of 500 objects, 15.2 ms of work per step when dragging a group, and dropped frames.
  - The numbers below are from three new runs after the fix.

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
| Layered View | 96 ms | 14.1 ms | 3.8 ms | 32.6 ms |
| Business Function View | 51 ms | 1.1 ms | 0.7 ms | 11.3 ms |
| Actor Cooperation View | 61 ms | 3.4 ms | 0.9 ms | 17.2 ms |
| 500 objects | | 13.0 ms | 25.3 ms | 117.2 ms |

**Dragging in the view of 500 objects** (median of three runs; per step):

| Gesture | Engine | Frame, median | Frame, 95th percentile | Work, median | Work, 95th percentile |
| --- | --- | ---: | ---: | ---: | ---: |
| a group with 24 nested elements and their relationships | A | 16.5 ms | 21.3 ms | 5.5 ms | 10.0 ms |
| | B | 16.4 ms | 22.4 ms | 8.8 ms | 13.6 ms |
| a nested element | A | 16.5 ms | 21.8 ms | 4.9 ms | 9.0 ms |
| | B | 16.4 ms | 23.4 ms | 5.6 ms | 10.5 ms |

- **Both engines drag at the display rate** (60 frames per second), also a group with 24 nested elements and their relationships in a view of 500 objects.
- **The work per step for a group** is about 1.6 times as much in B as in A. For a single nested element the two are close.
- **The first render** of B takes about 4.6 times as long as that of A for 500 objects, and ten to twenty times as long for the small views, where JointJS's first frame dominates.
- **Speed is therefore no reason to rule out JointJS** for views of this size; it is a modest advantage of the own engine.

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

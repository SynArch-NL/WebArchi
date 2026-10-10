# Commit summary: iteration 6, the spike page

## Scope

Workset 7 of iteration 6, on the branch `iteration06`: the spike page of the web app is finished.

- Since worksets 5 and 6 it shows both prototypes side by side on the three views of the spike.
- It now compares their drawing with the scene on the page itself.
- With `?measure=1` it measures both engines by itself, for workset 8.
- A measurement script collects those results from headless Chromium.
- The page runs on the preview.

## Archi sources

None.

## Main changes

- **`apps/web/src/spike/`:**
  - `panes.ts` (new):
    - what the page asks of each engine: `show`, `ready`, `setMode`, `fit`, `geometry` (the drawing as read from the DOM), `drag` (through the engine's own gesture), and `destroy`;
    - the fidelity of a drawing against the scene: the largest deviation of positions and routes, and what is missing;
    - the timing of a step of a drag: until the next frame, and its JavaScript work;
    - a summary of times.
  - `own.ts` (new): prototype A as a pane, taken from `main.ts`.
  - `jointjs.ts`: prototype B as such a pane: its first render is ready at JointJS's `render:done`; its geometry and drag come from its DOM and mouse gestures.
  - `synthetic.ts` (new): a deterministic synthetic view of 500 objects. It has 20 groups, each holding 24 elements in four rows, and 599 relationships within rows, between rows, and between groups.
  - `main.ts`:
    - a "Compare" button, which checks the drawing of each engine against the scene after both have drawn;
    - fresh engines for every view, so that every first render is measured alike;
    - the measurement mode `?measure=1`, which:
      - reads the three views and times the read, the scene, and each engine until its DOM is complete;
      - checks the fidelity of each engine;
      - draws the synthetic view and drags a group and a nested element in 60 steps in each engine;
      - writes the results as JSON into `#measurements`.
- `tests/integration/measure-engines.mjs` (new), `pnpm measure:engines`:
  - starts headless Chromium (`WEBARCHI_CHROMIUM`, or else Playwright's browser cache) with remote debugging;
  - opens the measurement mode on the smoke stack and collects the results over the Chrome DevTools Protocol, with Node's own WebSocket;
  - writes them to `test-results/measurements/engines.json`.

  Chromium is not a dependency of the repository.
- `docs/testing.md`: the section "Diagram engine measurements".
- `package.json`: the script `measure:engines`.
- `docs/todo.md`: workset 7 done, and the next step.

## Choices

- **Why headless Chromium.** A browser tab that the browser does not paint runs no animation frames. JointJS renders on frames, so it would draw nothing there, and drag times would be meaningless. Headless Chromium runs frames.
- **The first render** is the time until an engine's DOM is complete: at once for the own engine, which draws synchronously, and at `render:done` for JointJS, which draws on the first frame. The browser paints both at the end of that frame. Waiting for one more frame would count a frame twice for JointJS.
- **Per step of a drag,** the measurement records two things:
  - the time until the next frame: at least the display interval of 16.7 ms, which says whether the engine keeps up with 60 frames per second;
  - the JavaScript work: the event handling plus the frame callbacks before the measurement's own, where JointJS draws.

  Layout and painting by the browser are not in the work.

## Validation

- **Measurements:** three runs on the production build (smoke stack, headless Chromium 138). Both engines drew every object and route of the three views with a largest deviation of 0 px, and of the synthetic view after all drags as well. The numbers are in the report of workset 8.
- **In the built-in browser:** "Compare" on the production page answered for both engines: 37 objects and 28 routes, largest deviation 0 px, 0 missing.
- `pnpm check` passed with 778 tests: generate check, typecheck, lint, format, dependency rules (210 modules), tests, and performance.
- **Integration smoke:** 37/37 steps passed on the smoke stack rebuilt for the measurements, with HealthyData at `main` `a896b3c` (`pnpm healthydata:check`: preview and test OK).
- **Preview:** updated with `pnpm stack:preview:update`, install profile `empty` as before, data kept; `/spike.html` answers 200.
- **HealthyData:** `main` `a896b3c`.

## Known limitations and follow-up work

- The preview stores no models (install profile `empty`), so the page says that there is nothing to show. Viewing Archisurance there needs the `demo` profile, which the user decides on at the close of the iteration.
- The measurement drives the gestures with synthetic events. They take the engines' own paths, but not the browser's input handling.

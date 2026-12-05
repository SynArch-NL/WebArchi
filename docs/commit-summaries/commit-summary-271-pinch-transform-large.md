# Commit summary: a pinch shows its view by a transform only in a large view (#271)

## Scope

Issue #271, the user's choice of 2026-11-30 after #267: the transform's cost should fall only where it buys a frame. That cost is slightly blurred labels while zooming in, and an empty margin while zooming out, until the view is set. The branch is `perf/271-pinch-transform-large` from `main` at `8a40223`, after #270.

## Changes

- **`packages/diagram/src/touch.ts`:** `PINCH_TRANSFORM_FROM`, 110 objects, with the measurement it rests on.
- **`packages/diagram/src/dom.ts`:** `pinchTo` shows the view by the transform of #267 only when the scene has `PINCH_TRANSFORM_FROM` objects or more.
  - A smaller view is set at once, in every frame, as sharp as the drawing.
  - It keeps one change per frame from both fingers and no read of the diagram's place, so it does no more than before #267.
  - `TouchOptions.pinchTransformFrom` sets another number for a host. The shells give none; the tests use it.
  - The comment of `pinchTo` was above `noteTouch`; it is back at its function.
- **Tests (`packages/diagram/test/frames.test.ts`):** a pinch in the test's view of four objects, with the default number, is set in every frame. There is no transform, no layer, and no read of the place, once per frame. The test failed with a number of 1.
  - The tests of the transform give `pinchTransformFrom: 1`.
- **The measurement (`tests/gui/measure/touch-shell-gestures.spec.ts`, `view-of-500.ts`):**
  - `MEASURE_GROUPS` takes a generated view of another number of groups, of 25 objects each, imported once as `view-of-<objects>-objects.archimate`.
  - `MEASURE_GESTURES` takes some of the gestures.
  - The drag's object is a business process in the middle of the view's groups, whatever their number.
  - The results' file names carry the number of objects when it is not 500.
  - `generatedModel` names the model and the view after their number of objects, and `viewOf500ModelId` is `generatedViewModelId` for 20 groups.
- **Documents:**
  - `docs/measurements/iteration23-touch-gestures.md`: a section "The threshold of the pinch's transform (#271)";
  - `docs/testing.md`: the new options;
  - `docs/adr/README.md`: the decision on the view during a pinch, narrowed to views of 110 objects or more;
  - `docs/touch-shell-plan.md`: T11's result.

No Archi source is involved.

## Measurement

**The number.** On a fresh smoke stack, with the engine's number set above every size, so that the view was set in every frame, and the CPU slowed down four times. The 95th percentile per frame on the tablet and the phone:

- 100 objects: 15.2 and 15.6 ms, 14.6 and 15.6 ms in a second run;
- 125 objects: 18.6 and 16.9 ms, 16.9 and 16.8 ms in two runs;
- 150 objects: 19.8 and 18.5 ms; 200 objects: 24.6 and 24.8 ms; 500 objects: 64.5 and 62.7 ms.

Near 110 the 95th percentile reaches the frame's 16 ms.

**With the number 110**, a pinch with the CPU slowed down four times, at the 95th percentile:

- 100 objects, set in every frame: 15.0 and 15.2 ms;
- 125 objects, by the transform: 4.2 and 4.0 ms;
- 500 objects: 9.9 and 10.7 ms, as after #267.

## Validation

- `pnpm check` passed: 3272 unit tests, with 1 skipped, and the 20 performance tests.
- On fresh smoke stacks, HealthyData at `origin/main` `f6071c6`:
  - the measurement of the number above, in two sessions;
  - with the number 110: `pnpm test:gui --trace off touch-shell.spec touch.spec`, the flows with a pinch in both shells, 8 passed;
  - `pnpm measure:touch` of the pinch on 500, 100, and 125 objects with the slowdown, and on 100 without it, all passed.
- The full GUI suite was not run again: the change touches only the pinch, whose flows ran, and the measurement.
- Not tested: a pinch on a real phone or tablet.

## Known limitations

- The number rests on generated views: 24 business processes with their labels per group, and about 30 connections. A real view with more text or connections per object costs more per object, and one with less costs less. It is measured on a slowed-down desktop browser, not on a device. Issue #273 takes up a way chosen from the cost of the frames instead.
- A view that crosses the number during a pinch, as a live update adds objects, changes its way at the next frame. The layer of a transform stays until the pinch ends.

# Commit summary: the review fixes of the pinch's transform in a large view (#271)

## Scope

The fixes for the agent's own review of pull request #272 (issue #271) at `b573d01`. It was a full review at high effort, and each finding was checked against the code before posting.

- Seven findings held as they are, and are fixed.
- Two held as limitations of the design the user chose, and became issue #273.
- One was refuted.

## Findings and changes

- **`pinchTransformFrom` was not checked.** `transformFrom()` in `packages/diagram/src/dom.ts` takes the host's number only when it is a number of 0 or more. Otherwise it takes `PINCH_TRANSFORM_FROM`, so that a `NaN` of a missing setting changes nothing. A test gives `NaN`.
- **The ends of a transformed pinch by `cancel()` and `setMode()` were untested.** `touch.test.ts`'s tests of them now run below the number, so they set the view in every frame. `frames.test.ts` now ends a transformed pinch by `cancel()` and by `setMode()`, and checks the view that is set, the transform and the layer gone, and the host's own overflow given back.
- **No GUI flow pinched a view of 110 objects or more.** `tests/gui/specs/touch-shell.spec.ts` has a flow on a generated view of 125 objects, in the touch projects of a phone, a tablet, and a PC. It imports the model and deletes it after.
  - Two fingers spread to twice their distance through Chromium's touch input.
  - While they move, the engine's element shows the view scaled twice, which an observer in the page records, and the drawing keeps its own view.
  - Once the fingers rest, the view is set, and the layer and the host's overflow stay.
  - Once they lift, the element and the host are as they were, at twice the scale.
- **Limitations without an issue.** The number counts objects only and was measured on a slowed-down desktop browser. Issue #273 now takes up a way chosen from the cost of the frames, which the engine times already, and the first summary of #271 links it.
- **A stale comment and title of the measurement.** `openView`'s comment names the view of 500 objects as the default, and the test is "the gestures of Modern UI on a generated view".
- **A dead condition.** `gesturesOf` no longer checks for an empty list, which `split` cannot give.
- **A wrapper of no use.** `viewOf500ModelId` is gone: `drag.spec.ts` and `view-open.spec.ts` call `generatedViewModelId`, whose default is the view of 500 objects.
- **Stays, as limitations of the user's design, and taken up by #273:**
  - the number counts neither connections nor text;
  - it is fixed, and was measured on one browser.

  The user chose a number of objects on 2026-11-30.
- **Refuted, and it stays: the threshold's measurement needs the engine edited.** A hook in the product's code for a measurement that is rarely run again is not worth it. `docs/testing.md` describes the procedure, whose edit of `PINCH_TRANSFORM_FROM` is reverted at once.

No Archi source is involved.

## Validation

- `pnpm check` passed: 3274 unit tests, with 1 skipped, and the 20 performance tests.
- The engine's tests: 154 passed, the new ones of `cancel()`, `setMode()`, and a `NaN` among them.
- On a fresh smoke stack, HealthyData at `origin/main` `f6071c6`:
  - `pnpm test:gui --trace off touch-shell.spec touch.spec`: 11 passed, the new flow of a pinch on 125 objects in the three touch projects among them;
  - `MEASURE_GESTURES=pinch pnpm measure:touch`: passed, a pinch on the view of 500 objects at 9.1 and 10.7 ms at the 95th percentile, as before;
  - `pnpm measure:view`, for its changed lookup of the model: passed, the view of 500 objects open in 407 ms at the median.
- `pnpm measure:drag` was not run: its change is the name of the lookup, which the typecheck covers.

# Commit summary: the review fixes of the pinch within a frame (#267)

## Scope

The fixes for the agent's own review of pull request #270 (issue #267) at `928847a`. It was a full review at high effort, and each finding was checked against the code before posting.

- Eight findings held as they are, one in part, and one was refuted.
- The fixes are in `packages/diagram/src/dom.ts`, `packages/diagram/src/touch.ts`, their tests, and the measurement.

## Findings and changes

- **Model points were off while a pinch showed its view.** `localOf`, and with it `modelPoint`, `pointAt`, `targetAt`, and the press of a pen, mixed the transformed place of the SVG element with the view that is set.
  - The point in the area now takes the shown scale out: the SVG element's own units stay those of the set view.
  - A plain `offsetIn` serves the pinch itself, which needs the place on the screen.
- **The host's calls worked from another view than `viewport()` gives.** `reveal`, `zoomTo`, and `panTo` now set the shown view first, and compute from it. `fit` sets a view of its own, which ends the transform as before.
- **A rest was not noticed while moves kept coming.** The wait for the rest started again at every frame with a move.
  - It now starts again only when the view changes beyond `PINCH_REST`: the point between the fingers moves by more than a pixel on the screen, or the scale by more than a hundredth (`beyondRest`, `packages/diagram/src/touch.ts`).
  - A finger's jitter and a move of a pointer outside the pinch keep the wait.
  - The view's own place was no measure for it: a jitter that changes the scale by 0.15 % moves it by more than two pixels, as the view's place follows the scale.
- **A rest dropped the layer.** `unshow` now ends only the transform, and `unlayer` the layer (`will-change`, the transform's origin, and the host's overflow). The layer stays from the pinch's first shown view until it ends, also through a rest or a view that the host sets.
- **A wheel during a shown pinch zoomed from the set view.** The host's wheel, on its way down to d3, now sets the shown view first (`beforeWheel`).
- **`onViewport` was called twice for one view at a settle.** `report` tells the host of a view once, when it differs from the one it heard of last.
- **The measurement counted the transform's end as a change.** Its observer now counts the transforms that show a view, not their end.
- **Untested ends.** New tests:
  - a host's own inline overflow comes back after `setTouch({})` ends a shown pinch;
  - `destroy` leaves no wait, and gives the host its overflow back;
  - beside them: the model point under a finger during a shown pinch, `zoomTo` and a wheel from the shown view, a jitter that keeps the wait, a rest that keeps the layer, and `beyondRest` itself.
- **One state in two variables, and a copied loop.** `layer` holds the host's overflow and stands for the layer, apart from `shown`. `noteTouch` updates `touches` for `handleMove` and `pinchTo` alike.
- **Refuted, and it stays: the place from the pinch's start.** In both shells the diagram's host fills a fixed area that a pinch does not move. Following a moving host would mean basing the pinch's start anew on each read, for a case that does not arise here. Known limitation: a host that moves during a pinch would offset its view until the next pinch.

No Archi source is involved.

## Validation

- `pnpm check` passed: 3271 unit tests, with 1 skipped, and the 20 performance tests.
- The engine's tests: the new tests above passed. The test of a jitter failed before the rest was measured at the point between the fingers, as the view's own place had moved by 2.25 pixels.
- On a fresh smoke stack, HealthyData at `origin/main` `f6071c6`:
  - `pnpm test:gui --trace off`: 217 passed and 5 skipped in the parallel part, and 14 passed alone;
  - `pnpm measure:touch` with the slowdown and with `MEASURE_CPU_SLOWDOWN=1`: both passed in both projects.
- With the CPU slowed down four times, a pinch takes 6.9 and 8.1 ms per frame at the median and 9.6 and 10.9 ms at the 95th percentile, on the tablet and the phone. Without the slowdown it takes 2.0 and 2.4 ms. The report, `docs/measurements/iteration23-touch-gestures.md`, and the touch shell plan hold this run, which agrees with the one before the fixes within 1 ms at the 95th percentile.

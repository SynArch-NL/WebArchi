# Commit summary: the external review's fix of the drawing beyond the screen during a pinch (#276)

## Scope

The fix for the external review of pull request #277 (issue #276) at `4224233`. It had one P2 finding, which held when we tried to refute it. It is fixed in `packages/diagram/src/dom.ts` and its tests.

## Finding and change

- **The margin's coverage weighed the scale only.** A pinch also moves the view as the point between the fingers moves. At half the scale the drawing with its margin only just covers the host, so the smallest move along with it brought an edge of the drawing into the host, with the empty strip that #276 keeps away until the next catch-up.
- **The fix:** `covers` now takes the view that the pinch would show by the transform, its scale and its move together. It checks that the drawing with its margin, the layer's or the one it would make, still reaches every edge of the area. If not, the view is set in that frame, as the catch-up of #274 does. The layer's `covers`, a share of the scale, is gone.
- **Tests (`packages/diagram/test/frames.test.ts`):**
  - A pinch around the middle of a host of 400 by 300 is shown by the transform at half the scale, and sets its view at two fifths.
  - A zoom out to six tenths that also moves 80 px sets its view, though its scale alone is covered. That case failed with the check of the scale alone.
  - The catch-up test of #274 zoomed in around fingers right of and below the host, beyond where the margin covers. It now zooms in by two pixels a step, within the margin.

No Archi source is involved.

## Validation

- `pnpm check` passed: 3279 unit tests, with 1 skipped, and the 20 performance tests.
- The engine's tests: 159 passed.
- On a fresh smoke stack, HealthyData at `origin/main` `f6071c6`:
  - `pnpm test:gui --trace off touch-shell.spec touch.spec`: 11 passed.
  - `pnpm measure:touch` of the pinch on 500 and 125 objects with the slowdown, and on 500 without it: all passed.
  - On 500 objects with the slowdown: 6.9 and 7.0 ms at the median, and 56.9 and 56.3 ms at the 95th percentile.
  - The same 6 views were set per run as before the fix. The measurement's pinch is centred, so the check adds no catch-up there.

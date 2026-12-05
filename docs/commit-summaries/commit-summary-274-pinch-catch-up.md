# Commit summary: a pinch of a large view catches up with its drawing sooner and while the fingers move (#274)

## Scope

Issue #274, the user's choice of 2026-11-30 after trying #271 on a tablet. The drawing of a large view caught up only after a rest of 200 ms or at the lift, which also felt like a delay or a jolt. The user chose two of three options: a shorter rest (1), and a catch-up while the fingers move (2). Drawing a margin beyond the screen (3) was not chosen. The branch is `perf/274-pinch-catch-up` from `main` at `c174924`.

## Changes

- **`packages/diagram/src/touch.ts`:**
  - `PINCH_SETTLE_MS` is 100 ms instead of 200 ms;
  - `PINCH_REFRESH_MS`, 300 ms, is new.
- **`packages/diagram/src/dom.ts`:**
  - `viewSetAt` holds when the view was last set: by the zoom handler, which every set view passes through, and at a pinch's start.
  - In a view of `PINCH_TRANSFORM_FROM` objects or more, `pinchTo` sets the view in the frame once `PINCH_REFRESH_MS` have passed since then, and shows it by the transform otherwise. The next frame shows it by the transform again, from the view that is set, and the layer stays meanwhile.
- **Tests (`packages/diagram/test/frames.test.ts`):**
  - The pinch tests run on a fake clock, `performance` included, so that only the test decides when a catch-up is due.
  - A new test moves the fingers every 50 ms, so that the fingers never rest. Until `PINCH_REFRESH_MS` the view is shown by the transform while the drawing keeps its view. The frame after it sets the view with the layer kept, and the next frame shows the view by the transform again.
  - The test failed with the catch-up turned off.
- **The measurement (`tests/gui/measure/touch-shell-gestures.spec.ts`):** each run counts the views set during the gesture (`sets`), the catch-ups among them.
- **Documents:**
  - `docs/measurements/iteration23-touch-gestures.md`: a section "Catching up during a pinch (#274)";
  - `docs/adr/README.md`: the decision on the view during a pinch, with the rest and the catch-up;
  - `docs/touch-shell-plan.md`: T11's result.

No Archi source is involved.

## Measurement

On a fresh smoke stack, with the CPU slowed down four times, tablet and phone:

- **500 objects:** 8 views set per run. 6.5 and 6.6 ms per frame at the median, and 56.6 and 55.5 ms at the 95th percentile, which is the catch-up's frame. After #271 it was 9.9 and 10.7 ms.
- **125 objects:** 7 views set per run. 2.8 and 2.7 ms at the median, and 16.5 and 16.1 ms at the 95th percentile.
- **500 objects without the slowdown:** 2.0 and 1.9 ms at the median, and 13.4 and 12.7 ms at the 95th percentile.

## Validation

- `pnpm check` passed: 3275 unit tests, with 1 skipped, and the 20 performance tests.
- On a fresh smoke stack, HealthyData at `origin/main` `f6071c6`:
  - `pnpm test:gui --trace off touch-shell.spec touch.spec`: 11 passed, the pinch on 125 objects in the three touch projects among them;
  - `pnpm measure:touch` of the pinch on 500 and 125 objects with the slowdown, and on 500 without it: all passed.
- Not tested: the feel on a tablet, which the user compares on the preview.

## Known limitations

- With the CPU slowed down four times, the view of 500 objects goes above the budget of a frame at the 95th percentile again, once per catch-up. That is the price of the catch-up the user chose, measured above. Whether it suits is the user's judgement on a tablet; #273 weighs a way chosen from the cost of the frames.

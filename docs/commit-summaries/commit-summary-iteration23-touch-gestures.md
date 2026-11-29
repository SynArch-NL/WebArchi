# Commit summary: the measurement of Modern UI's gestures (#255)

## Scope

Issue #255, the measurement of section 2.13 of the touch shell plan, which T11 (#179) was to close with. The branch is `test/255-touch-gesture-measurement` from `main` at `9081f8c`.

The measurement takes a pinch, a move of the view, and a drag in Modern UI on the view of 500 objects, with the CPU slowed down four times, against the budget of a frame (16 ms). It records the results, and opens an issue for each gesture that misses the budget. Changes for what it finds are not part of it.

## Changes

- **`tests/gui/measure/touch-shell-gestures.spec.ts`** (new), `pnpm measure:touch`.
  - **Where it runs:** in the GUI tests' touch projects of the tablet and the phone. Its name matches their files.
  - **The gestures:** each is 120 moves of Chromium's touch input at 60 Hz, three times, each in a page of its own, on the generated view of 500 objects.
    - The pinch and the move of the view run at the fitted scale.
    - The drag first zooms in by pinches until a business process in the middle of the view takes a finger. It then selects that object and is cancelled, so that nothing is stored.
  - **The slowdown:** `Emulation.setCPUThrottlingRate` slows the CPU while the gestures run, not while the view opens.
  - **The timing:** Chromium's trace of the page's main thread gives every frame (`ProxyMain::BeginMainFrame`) and every task (`ThreadControllerImpl::RunTask`) between two marks of the performance timeline.
    - A frame's work is its own task and the tasks before it since the frame before.
    - Beside it come the frame's task, and within it the engine's `webarchi:moves`, the style and layout, and the paint. The engine's measures are taken from the trace, as the performance timeline keeps only the latest of them.
  - **When it fails:** only when a gesture did not do what it should.
    - A MutationObserver in the page counts the changes of the view's and the object's `transform` during the gesture, as the fingers end where they began.
    - A drag that moved the view fails too.
  - **Options and results:** `MEASURE_CPU_SLOWDOWN` and `MEASURE_LABEL`. The results go to `test-results/measurements/touch-gestures-<project>[-<label>].json`.
- **`package.json`, `tests/gui/package.json`:** `measure:touch`, which runs the file in the projects `touch-tablet` and `touch-phone`.
- **`tests/gui/playwright.measure.config.ts`:** its header names the new measurement.
- **Documents:**
  - `docs/measurements/iteration23-touch-gestures.md` (new): the setup, the results, where the time went, and the result against the budget.
  - `docs/testing.md`: a section "Modern UI's gestures".
  - `docs/touch-shell-plan.md`: T11's result.
- **Issues** for the gestures that miss the budget, as #255 asks, in the milestone "Iteration 23":
  - #267, the pinch;
  - #268, the drag.

No Archi source is involved.

## Results

The time on the main thread per frame with the CPU slowed down four times, tablet and phone:

- **The move of the view:** 15.9 and 15.0 ms at the 95th percentile, within the budget. Its time is the paint of the whole view.
- **The drag:** 22.7 and 21.3 ms at the 95th percentile, 14.1 and 13.3 ms at the median. Its time is the paint, also in the frames in which the object keeps its snapped place.
- **The pinch:** 57.4 ms at the median, and 23 ms at the 95th percentile without the slowdown.
  - The engine changes the view twice per frame, once for each finger.
  - It forces a layout of the whole view by reading the canvas's place after the first change.
  - A change of scale lays out the view again.

Without the slowdown, the move of the view and the drag stay within 6.5 ms at the 95th percentile.

## Validation

- `pnpm check` passed: 3265 unit tests, with 1 skipped, and the 20 performance tests.
- On a fresh smoke stack, HealthyData at `origin/main` `f6071c6`: `pnpm measure:touch` with the slowdown and with `MEASURE_CPU_SLOWDOWN=1`, both passed in both projects. The numbers above and in the report are from that run.
  - Two runs before it failed on the measurement itself, and led to its present form:
    - a check of the view's change that compared the end with the start, where the fingers end where they began;
    - a tap on a business process at the fitted scale, which took a connection.
  - The run before the last gave the same frame times without the breakdown.
- `pnpm measure:drag` and `pnpm measure:view` select their own files as before. The new file's name matches neither, and the desktop project leaves out the touch shell's files.
- No GUI flow or smoke test is affected: the change adds a measurement and documents only.

## Known limitations

- The measurement runs in headless Chromium on the development machine, not on a phone or a tablet. The slowdown stands in for a slower device's CPU; the rasterizing of the paint, which runs off the main thread, is not measured.
- The drag runs at a zoomed-in scale and the pinch and the move of the view at the fitted one. The fitted scale is the one that draws the most objects.
- The follow-up work is in #267 and #268. The user may accept what the measurement shows instead.

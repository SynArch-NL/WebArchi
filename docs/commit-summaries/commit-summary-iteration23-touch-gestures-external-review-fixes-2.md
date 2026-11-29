# Commit summary: the external review's second fix of the measurement of Modern UI's gestures (#255)

## Scope

The fix for the external review of pull request #269 (issue #255) at `46d8b40`. It had one P2 finding, which held when we tried to refute it. It is fixed in `tests/gui/measure/touch-shell-gestures.spec.ts`, and the measurement ran again for it.

## Finding and change

- **The last frame's style, layout, and paint were left out.** Since `46d8b40` the end mark is made in the last frame's animation frame. The frame itself begins before the mark and counts, with its whole task, but its style, layout, and paint begin after the mark. The analysis kept only the phases within the marks, so those of the last frame counted as nothing.
  - The phases now go to the frame within whose bounds they begin, as the tasks and the engine's measures already did, without the marks' bound of their own.
  - This changes the breakdown of one frame per run.

No Archi source is involved.

## The results now

The report, the touch shell plan, the issues #267 and #268, and the pull request's description hold the new run. With the CPU slowed down four times, tablet and phone, at the 95th percentile:

- **The move of the view:** 18.5 and 15.8 ms;
- **The drag:** 25.5 and 20.3 ms;
- **The pinch:** 63.6 and 62.8 ms at the median.

The three runs of the day, at `79c2f95`, at `46d8b40`, and now, agreed within 2 ms at the 95th percentile of the move of the view and the drag, and within 6 ms at the median of the pinch.

- The move of the view on the tablet took 16.8 to 18.5 ms at the 95th percentile: at the edge of the budget, not within it.
- The report and the plan give that range, and #268 takes the move of the view up beside the drag, as before.

## Validation

- Lint and the GUI tests' typecheck passed, and `pnpm check` passed: 3265 unit tests, with 1 skipped, and the 20 performance tests.
- On a fresh smoke stack, HealthyData at `origin/main` `f6071c6`: `pnpm measure:touch` with the slowdown and with `MEASURE_CPU_SLOWDOWN=1`, both passed in both projects.

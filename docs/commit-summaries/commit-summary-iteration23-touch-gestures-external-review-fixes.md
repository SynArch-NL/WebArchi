# Commit summary: the external review's fix of the measurement of Modern UI's gestures (#255)

## Scope

The fix for the external review of pull request #269 (issue #255) at `79c2f95`. It had one P2 finding, which held when we tried to refute it. It is fixed in `tests/gui/measure/touch-shell-gestures.spec.ts`, and the measurement ran again for it.

## Finding and change

- **The frame that handles the last move could fall outside the measurement.** The page confirms a move once its pointer event has run. The engine handles the move in the next animation frame, so the end mark could come before that frame, and the trace's analysis left it out.
  - The end mark is now made in an animation frame of its own, asked for after the last move was confirmed.
  - The engine asked for its frame before, so its work comes first in the same frame, and the mark falls within that frame. A frame counts when it begins before the end mark.
  - When the page had handled the last move already, the one frame that counts after it renders nothing new.

No Archi source is involved.

## The results now

The report, the touch shell plan, and the issues #267 and #268 hold the new run. With the CPU slowed down four times, tablet and phone, at the 95th percentile:

- **The move of the view:** 17.0 and 15.5 ms, at the edge of the budget as before.
- **The drag:** 25.2 and 20.1 ms.
- **The pinch:** 61.4 and 67.9 ms at the median, at 20 to 27 frames per second.

The run before, at `79c2f95`, agreed within 2 ms at the 95th percentile of the move of the view and the drag, and within 5 ms at the median of the pinch. The report says so.

## Validation

- `pnpm check` passed: 3265 unit tests, with 1 skipped, and the 20 performance tests.
- On a fresh smoke stack, HealthyData at `origin/main` `f6071c6`: `pnpm measure:touch` with the slowdown and with `MEASURE_CPU_SLOWDOWN=1`, both passed in both projects.

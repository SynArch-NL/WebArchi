# Commit summary: the agent's second review of one update per frame during a drag (#74)

## Scope

The fixes for the agent's review of the fix commit `5e97da2` of pull request #190 (#74), a COMMENT review at medium effort, as those fixes change behaviour (`commit-summary-drag-frames-review-fixes.md`). Each finding was first refuted where possible. Four findings stand, and all four are fixed here. Four were refuted.

## Findings and changes

1. **Fake timers stayed on after a failing expectation.** `frames.test.ts` turns them off after every test.
2. **A failing move could leave its gesture half updated, which the release then took.** A move that fails now ends its gesture without its result, as a cancel does, and is still reported as an uncaught error after the event or call that took it.
3. **`starts` still cleared the long press and the tap,** which `onPointerMove` does as soon as a gesture goes beyond its slop. `starts` now only says whether a gesture has started.
4. **The five gestures still declared `press` and `slop` themselves.** They take them from `Slopped` only.

Refuted, not changed:

- *A nudge during a drag keeps its own state after the drag's next move undid it, so the nudge is reported 400 ms later.* This is how it was before #74: before E2 every move undid a nudge in the same way, and the first review's fix restores that. It is outside #74 and was reported to the user.
- *The slop's note does not compare the pointer.* Neither did `starts` before E1, which took any pointer's move for the gesture under way.
- *The measurement reads the previous step's timing.* Each step clears the timings first.
- *The reads of the host do not handle the waiting moves.* They answer what the screen shows, the last frame; the comment of E1 names the calls that change the diagram.

## Tests

New test in `packages/diagram/test/frames.test.ts`: "ends a gesture whose move fails without its result". It fails without the cancel.

## Validation

- `pnpm check`: green (263 test files, 3,073 tests passed and 1 skipped; the 20 performance tests).
- The smoke stack with HealthyData at `origin/main` `b9b68fa` (`pnpm healthydata:check`): `pnpm smoke:integration` 151 of 151 steps, and `pnpm test:gui` 150 passed and 4 skipped (the switch between the shells and the mouse in the touch shell run on the PC only).
- `pnpm measure:drag` was not run again: the fixes change no work of a frame, only what a failing move does and where the long press is cleared.

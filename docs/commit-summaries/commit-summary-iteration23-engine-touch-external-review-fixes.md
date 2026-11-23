# Commit summary: fixes after the external review of the touch gestures (iteration 23, T1)

## Scope

The fixes after the external review of pull request #181 at `958d24a`. Its two findings survived the attempt to refute them and are fixed here.

## Changes

1. **Cancelling ends a pinch.** `cancel`, `setMode`, `setFrozen`, a lost capture, and `pointercancel` all cancel through `cancelGesture`, which left an active pinch going, so the fingers kept changing the viewport after a cancel. `cancelGesture` now ends the pinch. The view stays where the pinch took it, and the fingers start nothing until they are lifted.
2. **A drag that moved is no tap.** Without large targets, a finger's drag moves at once, but its release within 10 px counted as a tap, so two short drags were reported as a double tap as well. `starts` now also ends the press's tap once a gesture moves beyond its slop.

**Tests:** `packages/diagram/test/touch.test.ts` gets two tests: a pinch cancelled by `cancel` and by `setMode`, and two short drags followed by a real double tap.

## Archi sources

None.

## Validation

- `pnpm check`: green; 2,972 tests (1 skipped), and 20 performance tests.
- **On a clean smoke stack** with HealthyData `main` `b9b68fa`, built from the working tree of these fixes before their commit (the app-api reported `958d24a-dirty`), in one stack session, taken down afterwards: the integration smoke suite passed 151 of 151 steps, and the GUI suite 127 tests in 12.0 minutes.
- The preview is rolled out after this commit.

## Limitations and follow-up

None beyond those of `commit-summary-iteration23-engine-touch.md`.

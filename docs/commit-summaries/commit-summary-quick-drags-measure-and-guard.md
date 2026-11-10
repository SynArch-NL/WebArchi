# Commit summary: quick drags have a measurement and a GUI flow that guards them

## Scope

Issue #67, the first of the performance plan (its worksets A1 and A2), on the branch `test/67-quick-drags` from `main` at `fbbc15a`. The temporary measurement of the plan's analysis becomes `pnpm measure:drag`, and a GUI flow that fails today guards the fault of the plan's section 3.1 until issue #69 fixes it. Nothing of the web or the app-api changes.

## Changes

- **`pnpm measure:drag`** (`tests/gui/measure/drag.spec.ts`, A1): scenarios S1 to S5 of the plan's section 2, as the temporary file of 2026-11-06 ran them, cleaned up: in the page it samples the dragged object's node every frame, records the pointer's presses and releases, counts the fetches under way, and takes the requests with their `Server-Timing` from the resource timing. The options `MEASURE_EXTRA_COPIES`, `MEASURE_DELAY_MS`, and `MEASURE_LABEL`; every scenario writes `test-results/measurements/drag-<scenario>[-<label>].json` as soon as it ends. The measurement reports and does not fail on a jump.
- **Each measurement command selects its own file:** `measure:view` runs `view-open`, `measure:drag` runs `drag` (`tests/gui/package.json`, `package.json`); the analysis found `measure:view` running the whole folder. The generated model of the view of 500 objects moves to `tests/gui/measure/view-of-500.ts`, shared by both, imported by whichever runs first.
- **The guarding flow** (`tests/gui/specs/quick-edits.spec.ts`, A2): five flows on a copy of Archisurance, each of which holds the answers of the view's reads and of the writes so that the read after the first edit arrives once the second edit is on the screen and stored but not yet answered, the order that makes the fault certain: two drags, two resizes of Client by its south-east handle, two bendpoint drags on a new association, two moves by the arrow keys, and a drag that the app-api refuses (the flow answers the write with `409 ConflictingChange`) after one that it stored. Each asserts that the object ends where the user left it and that no change of its place or size came from a read (a `MutationObserver` on the SVG, with the user's input beside it). The flows are marked `test.fail`: Playwright expects the failure and reports a flow as failed once it passes, the moment for #69 to take the marks off; `QUICK_EDITS_FIXED=1` runs them without the marks.
- `docs/testing.md`: the command and the flow.

## Archi sources

None. Archi's editor works on the model in memory and has no read after an edit; nothing is ported.

## Validation

On the `webarchi-smoke` stack, rebuilt from clean in one stack session (`pnpm stack:session`) and taken down afterwards, with HealthyData `main` `5cd8efb` (`pnpm healthydata:check`):

- `pnpm measure:view`: one test, its own file only, passed (the view of 500 objects opens in 0.5 s).
- `pnpm measure:drag`: seven scenarios passed and wrote their results. On this machine today: a write 126 ms (6 HealthyData calls), 7 reads after it, the view shown again 260 ms after the release; five drags 80, 250, or 600 ms apart ended right, without a jump in this run (the fault depends on the timing, which is why the flow holds the answers); a pointer move 0.2 ms at 37 objects and 7 ms (10.8 ms at the 95th percentile) at 500 objects and 599 connections; the view of 500 objects shown again 520 ms after the release.
- The flows without their marks (`QUICK_EDITS_FIXED=1`): all five fail within seconds, each on the fault: the object (or its size, the bendpoint, the place after the keys) back at the first edit's state once the read after it arrives, and, after a refused drag, back at the place before the stored one.
- The flows with their marks: five expected failures, which Playwright counts as passed.
- `pnpm smoke:integration`: 138 of 138 steps.
- `pnpm test:gui`: 117 of 117, the five flows as expected failures among them.
- `pnpm generate:check`, `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm depcruise`: pass. `pnpm test` (2,705 tests) and `pnpm test:performance` (10) pass, run in the same session.

Not performed: a preview rollout for this change, as nothing that the preview runs changed. `pnpm healthydata:check` found the preview behind HealthyData's `main` (`f1d20aa` against `5cd8efb`); it is updated beside this issue.

## Limitations and follow-up

- The flows hold answers, so they prove the fault at any speed; the measurement's S2 shows it only when the timing of the machine lets the read arrive between two drags.
- The plan's A1 also names a first `docs/measurements/` report: `measurements/performance-drag.md`, added at the user's question of 2026-11-10 (the fourth commit of the pull request); the raw results stay in `test-results/measurements/`, outside Git, as those of the other measurements do.
- The flows pass only after #69; until then they are expected failures in the GUI suite.
- The plan's A2 names more flows than the issue: a drag that waits behind a refused edit, a read during ARM's dialog, and an outcome that is not known, with a drag while the read after it is held or fails. They guard what #69 defines and are issue #107, built with or right after #69.

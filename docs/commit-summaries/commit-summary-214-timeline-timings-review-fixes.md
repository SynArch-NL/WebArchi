# Commit summary: the agent's review of the timeline timings (#214)

## Scope

This commit fixes the findings of the agent's own review of 416f825, at high effort, posted on pull request #240.

## The review and its outcome

Nine candidate findings. Each was first refuted where possible; seven held.

1. **A read shown after the answer need not hold the edit.** A gesture that changed nothing shows the newest read again (`current.update(readScene.current)`), which may have arrived before the edit's answer. `edit-shown` was then measured against a read without the edit. **Fixed:** the view keeps when each read's scene arrived (`dataUpdatedAt`). Only a read that arrived at or after the answer counts as showing the edit.
2. **The edit was timed from its hand-over, not from its release.** **Fixed:** an edit's guard keeps when the edit began: the gesture's release, or the moment the edit was asked for (`Guard.startedAt`). Both timings run from there, so the wait behind the view's edits before it and the edit's preparation, such as ARM's, are included.
3. **A missing timing became NaN in the median's sort.** **Fixed:** `median` in `drag.spec.ts` leaves out a run without a value. That holds for the other medians of the measurement too.
4. **`webarchi:update` times more than the engine's drawing.** **Fixed in the documents:** the constant's comment and `docs/testing.md` name the callbacks the engine makes on the way, and the moments it takes a scene: after a read, at the end of a gesture that held one, and when a refused edit goes back.
5. **Only the happy path was tested.** **Fixed:** a test drags once for an answer that changed nothing, and once for a refusal, and finds neither timed.
6. **The keep-the-latest timing was written out twice in the engine.** **Fixed:** one `measuredSince` in `dom.ts` serves `webarchi:moves` and `webarchi:update`. The web keeps its own in its new module, since the engine exports no helper for it.
7. **The edit's timings lived in the scene's module.** **Fixed:** `apps/web/src/views/timeline.ts` holds `measuredSince` and the edit's names. `timed` stays in `viewScene.ts`, its steps' place, and uses it.

Not fixed, refuted:

- **`edit-answer` includes the wait in the command stack's queue.** It is meant as what the user waits for, from the edit to its answer. The measurement compares it with the write only for a drag that waits for nothing. `docs/testing.md` and `timeline.ts` now say so.
- **Timings carry over between runs of `measure:drag`.** A run is read once it has settled: no fetch under way, and none for 2 s. By then the read after the drag has been shown.

## Measurement

`pnpm measure:drag`, S5 again, with the timings from the release, medians of the runs after the first:

| Timing | Median | Over the runs | The measurement's own time beside it |
| --- | --- | --- | --- |
| The engine's update of the read | 0.4 ms | 0.3 to 0.5 ms | — |
| The edit's answer | 134 ms | 132 to 151 ms | the write, 131 ms |
| The edit shown | 575 ms | 561 to 586 ms | the view shown after the release, 597 ms |

The plan's section 4.5 gives these numbers.

## Validation

- `pnpm check` passed: 3204 unit tests, with 1 skipped, and the performance tests.
- On a fresh smoke stack, HealthyData at `origin/main` `f6071c6`: S5 as above, and `pnpm test:gui --trace off diagram-editing`: 10 passed in parallel, and 1 alone.

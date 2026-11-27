# Commit summary: the engine's update and an edit timed in the performance timeline (#214)

## Scope

Issue #214, workset D6 of the performance plan's phase D (`docs/performance-plan.md`, section 4.5; #73). The branch is `perf/214-timeline-timings` from `main` at `85ab11c`.

`pnpm measure:drag` derived the times of a drag from outside the app: the pointer's release, the requests' resource timing, and the changes of the view's SVG. Since E1 (#74) the engine also timed its frame during a drag (`webarchi:moves`). D6 adds the app's own timings of the update after a read and of an edit, kept in the browser's performance timeline as the steps of opening a view are.

## Changes

- **The engine's update** (`packages/diagram/src/dom.ts`, `UPDATE_MEASURE`, `webarchi:update`): the work of taking a scene into use is timed. That is the drawing of what changed, the feedback, and the selection, after a read or when a gesture ends and takes a held scene. The latest is kept.
- **An edit of a view** (`apps/web/src/views/viewEdits.ts`, the edits that both shells share):
  - `webarchi:edit-answer` runs from the edit's hand-over to the command stack to its answer, for an edit that changed the model;
  - `webarchi:edit-shown` runs from the same hand-over to the first read of the view shown after that answer. A read that began before the answer is dropped (`readArrived`), so the read shown is the one that holds the edit.
  - The latest of each is kept. The names are in `apps/web/src/views/viewScene.ts`, beside `timed`, which now uses the new `measuredSince`.
- **`pnpm measure:drag`, S5** reads the three timings after every run, as `updateMs` (in tenths of a millisecond), `editAnswerMs`, and `editShownMs`, with their medians in the summary.
- **Documents:** `docs/testing.md` ("A drag in a view"), and the plan's section 4.5.

## Measurement

`pnpm measure:drag`, S5 (one drag in the view of 500 objects and 599 connections), medians of the runs after the first, which is the model's first edit and slower:

| Timing | Median | Over the runs | The measurement's own time beside it |
| --- | --- | --- | --- |
| The engine's update of the read (`updateMs`) | 0.5 ms | 0.3 to 1.0 ms | — |
| The edit's answer (`editAnswerMs`) | 136 ms | 126 to 176 ms | the write's request, 134 ms |
| The edit shown (`editShownMs`) | 591 ms | 555 to 606 ms | the view shown after the release, 615 ms |

The engine's update is below a millisecond, as D1 and D2 leave the objects that did not change alone: the rest of the time from the view's answer to the change of its SVG (`drawnAfterReadMs`) is building the scene, the outline (until D4, #213), and React. A first run with the update rounded to whole milliseconds gave 0 and 1.

## Tests

- `packages/diagram/test/frames.test.ts`: an update of a scene is timed and the latest kept; a scene held during a drag is timed when the drag ends and takes it.
- `apps/web/test/views.test.tsx`: a drag is timed from its hand-over to its answer, and to the read of the view that shows it, with the same start and the second no shorter.

## Validation

- `pnpm check` passed: 3203 unit tests, with 1 skipped, and the performance tests.
- On a fresh smoke stack, HealthyData at `origin/main` `f6071c6`:
  - `pnpm measure:drag`: all seven scenarios passed;
  - S5 alone again, with the update in tenths of a millisecond, as above;
  - `pnpm test:gui --trace off diagram-editing quick-edits`: 10 passed in parallel, and 10 alone.
- The full GUI suite runs in the pull request's CI.

## Known limitations

- The edit's timings are those of the edits of a view, in both shells. An edit in the tree or the properties shows in no view, and is not timed here.
- After D4 (#213) the outline no longer draws in the task of the read; this branch was measured without D4, so `drawnAfterReadMs` here is that of `main` before it.

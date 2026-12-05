# Commit summary: the outline draws after the frame, and measured text is kept (#213)

## Scope

Issue #213, worksets D4 and D5 of the performance plan's phase D (`docs/performance-plan.md`, section 4.5; #73). The branch is `perf/213-outline-after-frame` from `main` at `85ab11c`.

After a read, the view of 500 objects took about 70 ms from the view's answer to the change of its SVG. About 30 ms of it was the outline: its thumbnail of the whole view was drawn in the render that followed the scene, in the same task. Building the scene measured every label, and the pieces that wrapping tries, again after every read.

## Changes

- **D4, the outline after the frame** (`apps/web/src/workbench/views/OutlinePanel.tsx`):
  - the thumbnail is drawn once the frame that shows a new scene has been painted (`afterFrame`, `apps/web/src/afterFrame.ts`), and no longer in the render;
  - until then the outline keeps the view's thumbnail before. A scene shown before the frame replaces the one waiting, so only the last is drawn;
  - a view just made active shows an empty thumbnail for that frame, never another view's;
  - the rectangle of the visible part follows the viewport at once, as before;
  - `Outline` takes the hub of the active diagram as a prop, and `OutlinePanel` passes the workbench's, so that a test can give its own.
- **D5, measured text kept** (`canvasMeasure` in `packages/notation/src/text.ts`):
  - a width is kept by the CSS font and the text, and a font's line metrics by the CSS font. The fonts are the system's (the web loads none), so a kept width does not go stale while the page is open;
  - after `KEPT_TEXT_WIDTHS` (20,000) widths the measure forgets them and starts again, so it does not grow for as long as a tab is open.
- **The plan's section 4.5** records D4 and D5 with their measurement.

No Archi source is ported. The Outline stays the rebuild of Archi's `OverviewOutlinePage` (`com.archimatetool.editor/src/com/archimatetool/editor/diagram/OverviewOutlinePage.java`). It shows the same thumbnail, a frame later.

## Measurement

`pnpm measure:drag`, S5 (one drag in the view of 500 objects and 599 connections), six runs each, before (`main` at `85ab11c`) and after, on the same day and machine, each on a fresh smoke stack:

| | Before | After |
| --- | --- | --- |
| From the view's answer to the change of its SVG (`drawnAfterReadMs`), median | 70 ms | 49 ms |
| The same, over the runs | 57 to 94 ms | 45 to 64 ms |
| Building the scene (`sceneMs`), median | 27 ms | 22 ms |
| The same, over the runs | 23 to 31 ms | 21 to 30 ms |

## Tests

- `apps/web/test/outline.test.tsx` (new):
  - the render that follows a new scene keeps the thumbnail before, and the next frame shows the new one as the notation draws it;
  - three scenes shown before a frame are drawn once, as the last;
  - a view just made active shows no thumbnail of another view.
- `packages/notation/test/text.test.ts`:
  - a text is measured once with a font, and again with another font;
  - a font's line is measured once;
  - wrapping a text again gives the same lines without measuring;
  - after `KEPT_TEXT_WIDTHS` texts the measure starts again.

## Validation

- `pnpm check` passed: 3207 unit tests, with 1 skipped, and the performance tests.
- On a fresh smoke stack, HealthyData at `origin/main` `f6071c6`:
  - `pnpm measure:drag` before and after, as above;
  - `pnpm test:gui --trace off views diagram-editing`: 25 passed in parallel, and 1 alone. Among them are the move of the view from the outline, and the labelled lines clipped by their own routes while the outline still shows the old ones.
- The golden images of the notation are unchanged: a kept width is the width measured before. The full GUI suite runs in the pull request's CI.

## Known limitations

- In a hidden tab no frames come, so the outline draws the last scene when the tab shows again.
- D6 (#214), the timings of the engine's update and of an edit in the performance timeline, follows.

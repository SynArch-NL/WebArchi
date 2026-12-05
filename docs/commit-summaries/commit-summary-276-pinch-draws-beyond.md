# Commit summary: a pinch that zooms out shows the drawing beyond the screen (#276)

## Scope

Issue #276, option 3 of the three ways to let the drawing catch up during a pinch, which the user chose on 2026-11-30 after trying #274 on a tablet. A pinch that zoomed out showed an empty margin until the view was set. The branch is `perf/276-pinch-draws-beyond` from `main` at `6a2d714`.

## Changes

- **`packages/diagram/src/dom.ts`, the drawing beyond the screen.** When a pinch's layer begins (`showViewport`), the SVG element reaches half the host beyond it on each side (`drawBeyond`).
  - It is placed that far up and left, and gets the host's size plus twice the margin.
  - Its `viewBox` starts at minus the margin, so the drawing keeps its place, and the root's transform, d3's zoom, and the stage's transform are unchanged.
  - The host clips the element, as since #267.
  - When the layer ends, the SVG element is as it was (`drawWithin`).
- **What follows the margin:**
  - `localOf`, a point of the window in the area, takes the margin out, so model points stay right during a pinch (`pointAt`, `targetAt`, a pen's press).
  - The grid's position adds the margin, as the grid is the SVG element's background.
  - The layer holds the margin (`layer.margin`).
- **A first way was measured and dropped:** the SVG element's `overflow: visible`.
  - Chromium painted the drawing again in every frame of a pinch on the view of 500 objects: 17.9 and 11.5 ms at the median with the CPU slowed down four times, where it was 6.3 and 6.7 ms. About half the frames were above 16 ms.
  - It also drew the drawing only near the screen.
  - The issue was updated with the way that was built.
- **Tests:**
  - `packages/diagram/test/frames.test.ts`: the host is 400 by 300, which happy-dom does not lay out. The SVG element reaches 200 and 150 beyond it with its `viewBox` while a pinch's layer lasts, and is as it was through every end of a pinch. A point under a finger maps to the model through the margin. The zoom from the shown view takes the host's centre.
  - `tests/gui/specs/touch-shell.spec.ts`: the flow of a pinch on 125 objects checks the `viewBox` from the host's size during the pinch, and none after it.
- **Documents:**
  - `docs/measurements/iteration23-touch-gestures.md`: a section "Drawing beyond the screen during a pinch (#276)";
  - `docs/adr/README.md`: the decision on the view during a pinch;
  - `docs/touch-shell-plan.md`: T11's result.

No Archi source is involved.

## Measurement

On a fresh smoke stack, with the CPU slowed down four times, tablet and phone:

- 500 objects: 6.7 and 6.8 ms per frame at the median, and 54.4 and 53.5 ms at the 95th percentile, the catch-up's frame of #274; 7 % of the frames above 16 ms.
- 125 objects: 2.8 and 2.7 ms at the median, and 14.3 ms at the 95th percentile.

These are the numbers of #274, within the spread of a run. A screenshot in the middle of a pinch that zoomed out to half, in the tablet's project and centred on the drawing, showed the drawing in the margin left, right, and below the screen's own part.

## Validation

- `pnpm check` passed: 3277 unit tests, with 1 skipped, and the 20 performance tests.
- On fresh smoke stacks, HealthyData at `origin/main` `f6071c6`:
  - `pnpm test:gui --trace off touch-shell.spec touch.spec`: 11 passed;
  - `pnpm measure:touch` of the pinch on 500 and 125 objects with the slowdown, and on 500 without it: all passed.
- The screenshots came from a spec file used for them alone, not committed. One taken with the pinch centred below the wide view's drawing showed only the empty area there. It was no fault: the drawing lay above.
- Not tested: the feel on a tablet, which the user compares on the preview.

## Known limitations

- The margin is half the screen on each side, so a pinch that zooms out further than to half the scale shows an empty strip beyond it until the view is set.
- The layer is the SVG element with its margin, four times the screen's area, rasterized by the browser off the main thread.

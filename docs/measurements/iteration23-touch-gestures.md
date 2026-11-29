# Modern UI's gestures on the view of 500 objects

The touch shell's plan asks for a measurement of a pinch, a move of the view, and a drag on the view of 500 objects, with the CPU slowed down four times, against the budget of a frame (16 ms) ([touch-shell-plan.md](../touch-shell-plan.md), section 2.13; issue #255). This report holds the numbers of `pnpm measure:touch` (`tests/gui/measure/touch-shell-gestures.spec.ts`), measured on 2026-11-29.

## Setup

- **The stack:** `webarchi-smoke`, rebuilt from clean in one stack session, with WebArchi `main` at `9081f8c` plus the measurement, and HealthyData `main` `f6071c6`.
- **The browser:** Playwright 1.63's headless Chromium 153, on the development machine, in the GUI tests' touch projects of a tablet (Galaxy Tab S4, 712 by 1138 CSS px) and a phone (Pixel 7, 412 by 839).
- **The view:** the generated view of 500 objects and 599 connections (`tests/gui/measure/view-of-500.ts`), opened in Modern UI and fitted to the screen, so that all of its objects are drawn.
- **The gestures:** 120 moves of Chromium's touch input each, one every 1/60 s, as a finger on a screen of 60 Hz, or at the pace at which Chromium takes them when its frames take longer. Each gesture runs three times, each time in a page of its own.
  - **A pinch:** two fingers in the middle spread from 80 to 320 px apart and come back, at the fitted scale (0.151 on the tablet, 0.1 on the phone).
  - **A move of the view:** one finger in the middle, not on a selected object, goes 120 px to each side, twice, at the fitted scale.
  - **A drag:** one finger on a selected business process in the middle of the view goes 40 px to each side, twice, and is cancelled, so that nothing is stored. The view is zoomed in first, until the object takes a finger: at the fitted scale it is a few pixels wide, and a tap takes a connection beside it, whose touch target is wider. The drag ran at a scale of 0.603 on the tablet and 1.6 on the phone. The grid's snapping of 12 moves the object about 20 times in 120 moves on the tablet, and 9 times on the phone.
- **The slowdown:** `Emulation.setCPUThrottlingRate` at 4 while the gestures run, not while the view opens. A second run without it (`MEASURE_CPU_SLOWDOWN=1`) is given beside it.
- **The timing.** Chromium's trace of the page's main thread gives every frame of a gesture (`ProxyMain::BeginMainFrame`) and every task (`ThreadControllerImpl::RunTask`). A frame's work is its own task and the tasks before it since the frame before: the time on the main thread per frame, which the budget holds. The frame's own task holds the moves that Chromium hands to the page with the frame, the animation frame, style, layout, and paint. Within it, the trace gives the engine's work (`webarchi:moves`, with the layouts that it forces) and the phases of the rendering (`LocalFrameView::RunStyleAndLayoutLifecyclePhases`, `LocalFrameView::RunPaintLifecyclePhase`). Rasterizing the paint happens off the main thread and is not measured.

## Results

**The time on the main thread per frame, CPU slowed down four times,** in milliseconds, over the frames of three runs:

| Device | Gesture | Frames | Median | 95th percentile | Largest | Frames above 16 ms |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Tablet | Pinch | 633 | 57.4 | 82.0 | 105.4 | 366 (58 %) |
| Tablet | Move of the view | 575 | 12.1 | 15.9 | 66.1 | 24 (4 %) |
| Tablet | Drag | 605 | 14.1 | 22.7 | 52.2 | 126 (21 %) |
| Phone | Pinch | 632 | 57.4 | 80.0 | 105.4 | 366 (58 %) |
| Phone | Move of the view | 471 | 11.8 | 15.0 | 66.6 | 13 (3 %) |
| Phone | Drag | 515 | 13.3 | 21.3 | 48.4 | 54 (10 %) |

**Without the slowdown:**

| Device | Gesture | Median | 95th percentile | Largest | Frames above 16 ms |
| --- | --- | ---: | ---: | ---: | ---: |
| Tablet | Pinch | 14.7 | 23.1 | 33.7 | 133 of 512 (26 %) |
| Tablet | Move of the view | 4.0 | 5.2 | 13.6 | 0 |
| Tablet | Drag | 4.2 | 6.5 | 15.2 | 0 |
| Phone | Pinch | 14.7 | 22.6 | 34.6 | 127 of 508 (25 %) |
| Phone | Move of the view | 3.6 | 4.9 | 12.6 | 0 |
| Phone | Drag | 3.9 | 5.8 | 13.3 | 0 |

**Where the time of a frame went,** on the tablet with the slowdown, medians in milliseconds (the phone's agree within about 1 ms):

| Gesture | The frame's task | The engine | Style and layout | Paint |
| --- | ---: | ---: | ---: | ---: |
| Pinch | 55.8 | 17.1 | 16.6 | 13.6 |
| Move of the view | 12.1 | 0.0 | 0.0 | 10.0 |
| Drag | 13.9 | 0.1 (4.3 at the 95th percentile) | 0.0 | 12.1 |

The rest of a frame's task is mostly the commit to the compositor. The tasks between frames, React's renders among them, add little: a frame's work is within 2 ms of its own task at the median.

## What the numbers show

- **A pinch** costs four times the budget at the median.
  - **The engine sets the view twice per frame.** Two fingers report two moves, and the engine handles each on its own: 240 changes of the view for 120 moves.
  - **Each finger's move reads the canvas's place** (`getBoundingClientRect`, `packages/diagram/src/dom.ts`, the pinch in `handleMove`). After the first finger's change of the view, that read forces a layout of the whole view: the engine's 17 ms.
  - **A change of scale makes the browser lay out the view again** (16.6 ms), where a move of the view does not: most likely the text of the objects' labels, which the browser sets anew at each scale.
  - **The paint** is that of a move of the view.

  Without the slowdown a pinch still takes 23 ms at the 95th percentile.
- **A move of the view** stays within the budget at the 95th percentile, by little, on both devices. Its time is the paint: every frame paints the whole view again, at its new place. The largest frame, about 66 ms on both devices, is a single one per run.
- **A drag** takes 22 ms at the 95th percentile, and a fifth of its frames on the tablet are above the budget. Its time is the paint, as for a move of the view. That paint comes also in the frames in which the object keeps its snapped place, which are most of them. The engine's own work stays small: 4.3 ms at the 95th percentile, in the frames that build a new scene.

## Against the budget

**A gesture within a frame (16 ms) with the CPU slowed down four times** (touch shell plan, section 2.13):

- **The move of the view:** met at the 95th percentile, 15.9 ms on the tablet and 15.0 ms on the phone.
- **The drag:** not met at the 95th percentile, 22.7 and 21.3 ms. Its median, 14.1 and 13.3 ms, is within the budget. Issue #268 takes it up.
- **The pinch:** not met, 57.4 ms at the median. Issue #267 takes it up, with the causes above.

As #255 asks, a gesture that misses the budget has an issue of its own; the user may accept what the measurement shows instead.

`measure:touch` reports and does not fail on the budget. It fails only when a gesture did not do what it should: the view did not move or zoom, the object did not move, or a drag moved the view.

## Running it again

```bash
pnpm stack:session bash -c 'trap "pnpm stack:test:down" EXIT; pnpm stack:test:up && pnpm measure:touch && MEASURE_CPU_SLOWDOWN=1 MEASURE_LABEL=unthrottled pnpm measure:touch'
```

Each project writes `test-results/measurements/touch-gestures-<project>[-<label>].json`, with the quantiles of each gesture, its frames above the budget, its breakdown, and the numbers of each run. The command runs the touch projects of the tablet and the phone; `docs/testing.md` ("Modern UI's gestures") describes it.

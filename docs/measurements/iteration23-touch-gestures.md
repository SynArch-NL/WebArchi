# Modern UI's gestures on the view of 500 objects

The touch shell's plan asks for a measurement of a pinch, a move of the view, and a drag on the view of 500 objects, with the CPU slowed down four times, against the budget of a frame (16 ms) ([touch-shell-plan.md](../touch-shell-plan.md), section 2.13; issue #255). This report holds the numbers of `pnpm measure:touch` (`tests/gui/measure/touch-shell-gestures.spec.ts`), measured on 2026-11-29.

## Setup

- **The stack:** `webarchi-smoke`, rebuilt from clean in one stack session, with WebArchi `main` at `9081f8c` plus the measurement, and HealthyData `main` `f6071c6`.
- **The browser:** Playwright 1.63's headless Chromium 153, on the development machine, in the GUI tests' touch projects of a tablet (Galaxy Tab S4, 712 by 1138 CSS px) and a phone (Pixel 7, 412 by 839).
- **The view:** the generated view of 500 objects and 599 connections (`tests/gui/measure/view-of-500.ts`), opened in Modern UI and fitted to the screen, so that all of its objects are drawn.
- **The gestures:** 120 moves of Chromium's touch input each, one every 1/60 s, as a finger on a screen of 60 Hz. Each move is sent at its time, without waiting for the page to take the one before, so that Chromium takes the moves that wait together, as it does a finger's. Each gesture took 2.0 to 2.1 s, and ran three times, each time in a page of its own.
  - **A pinch:** two fingers in the middle spread from 80 to 320 px apart and come back, at the fitted scale (0.151 on the tablet, 0.1 on the phone).
  - **A move of the view:** one finger in the middle, not on a selected object, goes 120 px to each side and back, twice, at the fitted scale.
  - **A drag:** one finger on a selected business process in the middle of the view goes 40 px to each side and back, twice, and is cancelled, so that nothing is stored.
    - The view is zoomed in first, to the model's own size (scale 1) on both devices. At the fitted scale the object is a few pixels wide, and a tap takes a connection beside it, whose touch target is wider.
    - The grid's snapping of 12 moves the object 28 times in the 120 moves.
- **The slowdown:** `Emulation.setCPUThrottlingRate` at 4 while the gestures run, not while the view opens. A second run without it (`MEASURE_CPU_SLOWDOWN=1`) is given beside it.
- **The timing.** Chromium's trace of the page's main thread gives every frame of a gesture (`ProxyMain::BeginMainFrame`) and every task (`ThreadControllerImpl::RunTask`), from the first move until the page has taken the last.
  - A frame's work is its own task and the tasks before it since the frame before: the time on the main thread per frame, which the budget holds.
  - The frame's own task holds the moves that Chromium hands to the page with the frame, the animation frame, style, layout, and paint.
  - Within it, the trace gives the engine's work (`webarchi:moves`, with the layouts that it forces) and the phases of the rendering (`LocalFrameView::RunStyleAndLayoutLifecyclePhases`, `LocalFrameView::RunPaintLifecyclePhase`).
  - Rasterizing the paint happens off the main thread and is not measured.

## Results

**The time on the main thread per frame, CPU slowed down four times,** in milliseconds, over the frames of three runs:

| Device | Gesture | Frames | Median | 95th percentile | Largest | Frames above 16 ms |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Tablet | Pinch | 144 | 63.6 | 82.4 | 100.6 | 85 (59 %) |
| Tablet | Move of the view | 369 | 12.9 | 18.5 | 57.6 | 35 (9 %) |
| Tablet | Drag | 362 | 13.9 | 25.5 | 55.6 | 109 (30 %) |
| Phone | Pinch | 145 | 62.8 | 87.6 | 124.1 | 82 (57 %) |
| Phone | Move of the view | 368 | 12.2 | 15.8 | 58.1 | 17 (5 %) |
| Phone | Drag | 364 | 12.9 | 20.3 | 53.6 | 89 (24 %) |

A move of the view and a drag get a frame for nearly every move, about 120 per run. A pinch gets 40 to 55 per run: its frames take so long that Chromium takes two or three moves together, and the screen shows 20 to 27 frames per second.

Three runs on the same day, while the measurement's review changed where it ends, agreed within 2 ms at the 95th percentile of the move of the view and the drag, and within 6 ms at the median of the pinch. The move of the view on the tablet took 16.8 to 18.5 ms at the 95th percentile.

**Without the slowdown:**

| Device | Gesture | Median | 95th percentile | Largest | Frames above 16 ms |
| --- | --- | ---: | ---: | ---: | ---: |
| Tablet | Pinch | 14.5 | 23.7 | 31.5 | 103 of 363 (28 %) |
| Tablet | Move of the view | 4.2 | 5.3 | 14.4 | 0 |
| Tablet | Drag | 4.2 | 6.4 | 14.5 | 0 |
| Phone | Pinch | 14.7 | 22.9 | 38.4 | 113 of 361 (31 %) |
| Phone | Move of the view | 3.9 | 4.9 | 13.0 | 0 |
| Phone | Drag | 3.8 | 5.7 | 14.7 | 0 |

**Where the time of a frame went,** on the tablet with the slowdown, medians in milliseconds (the phone's are within 2 ms of them for each phase):

| Gesture | The frame's task | The engine | Style and layout | Paint |
| --- | ---: | ---: | ---: | ---: |
| Pinch | 58.9 | 17.6 | 16.6 | 15.4 |
| Move of the view | 12.6 | 0.0 | 0.0 | 10.4 |
| Drag | 13.6 | 0.1 (4.7 at the 95th percentile) | 0.0 | 11.6 |

The rest of a frame's task is mostly the commit to the compositor. The tasks between frames add 4 to 5 ms to a pinch's frame at the median and less than 0.5 ms to the others'.

## What the numbers show

- **A pinch** costs four times the budget at the median.
  - **The engine can set the view twice per frame.** Two fingers report two moves, and the engine handles each on its own. Without the slowdown, a pinch's 120 or 121 frames per run changed the view 160 to 177 times.
  - **Each finger's move reads the canvas's place** (`getBoundingClientRect`, `packages/diagram/src/dom.ts`, the pinch in `handleMove`). After the first finger's change of the view, that read forces a layout of the whole view: the engine's 18 ms.
  - **A change of scale makes the browser lay out the view again** (17 ms), where a move of the view does not. Most likely this is the text of the objects' labels, which the browser sets anew at each scale.
  - **The paint** is a little more than that of a move of the view (15.4 ms against 10.4).

  Without the slowdown a pinch still takes 23 to 24 ms at the 95th percentile.
- **A move of the view** is at the edge of the budget at the 95th percentile. On the tablet it is above it (18.5 ms, and 16.8 to 18.5 in three runs), on the phone within it (15.8 ms). Its time is the paint: every frame paints the whole view again, at its new place.
- **A drag** takes 20 to 26 ms at the 95th percentile, and a quarter to a third of its frames are above the budget. Its time is the paint, 11.6 ms at the median, as for a move of the view, although at the model's own size only a few objects are on the screen: each frame paints the whole view again. That paint also comes in the frames in which the object keeps its snapped place, which are most of them. The engine's own work stays small: 4.7 ms at the 95th percentile, in the frames that build a new scene.

## Against the budget

**A gesture within a frame (16 ms) with the CPU slowed down four times** (touch shell plan, section 2.13):

- **The move of the view:** at the edge. Not met on the tablet, 18.5 ms at the 95th percentile (16.8 to 18.5 in three runs); met on the phone, 15.8 ms.
- **The drag:** not met at the 95th percentile, 25.5 and 20.3 ms. Its median, 13.9 and 12.9 ms, is within the budget.
- **The pinch:** not met, 63.6 and 62.8 ms at the median.

As #255 asks, a gesture that misses the budget has an issue of its own, unless the user accepts what the measurement shows.

- **The drag and the move of the view:** accepted as measured (the user, 2026-11-30). Their time is the paint of the whole view in every frame; issue #268, which would have taken them up, is closed. The decision is in the index of decisions ([docs/adr/README.md](../adr/README.md)).
- **The pinch:** issue #267 took it up, with the causes above: since then it is within the budget (below).

`measure:touch` reports and does not fail on the budget. It fails only when a gesture did not do what it should: the view did not move or zoom, the object did not move, a drag moved the view, or a run had no frames.

## The pinch after #267

Issue #267 changed the engine's pinch, on 2026-11-30, with the user's choice of the way:

- **One change per frame.** The engine takes both fingers' moves of a frame together and changes the view once from them. It no longer reads the diagram's place in the frame: it keeps the place of the pinch's start.
- **A transform of the drawing until the view is set.** While the fingers move, the engine shows the view by a CSS transform of its own element around the SVG element. Since #271 it does so only in a view of 110 objects or more (below).
  - That element is a layer of its own meanwhile (`will-change: transform`), which the browser moves and scales as painted, without laying the drawing out again or painting it.
  - The engine sets the view once the fingers rest for 200 ms (`PINCH_SETTLE_MS`), or when the pinch ends; the fingers rest while the point between them moves by a pixel at most and the scale by a hundredth (`PINCH_REST`). Only then is the drawing laid out again, once, and the layer stays until the pinch ends.
  - The same transform of the SVG element itself would lay the drawing out again in every frame. A page of 500 labelled objects took 27 to 29 ms per frame for it with the CPU slowed down four times, against about 1 ms for the element around it.
- **What it costs:** while zooming in, the labels show slightly blurred until the view is set. While zooming out, a margin outside the part that was drawn shows empty until then. The user accepted both (the index of decisions, [docs/adr/README.md](../adr/README.md)).

The same measurement, on the same day, with WebArchi at the branch of #267 and HealthyData `f6071c6`. The time on the main thread per frame of a pinch, in milliseconds:

| Device | Slowdown | Frames | Median | 95th percentile | Largest | Frames above 16 ms |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Tablet | 4 times | 365 | 6.9 | 9.6 | 55.6 | 9 (2 %) |
| Phone | 4 times | 367 | 8.1 | 10.9 | 63.0 | 10 (3 %) |
| Tablet | none | 363 | 2.0 | 2.8 | 18.1 | 3 |
| Phone | none | 363 | 2.4 | 3.2 | 15.6 | 0 |

- **Frames:** a pinch now gets a frame for every move, about 120 per run, as a move of the view does.
- **The engine:** its work in a frame is 0.6 ms at the 95th percentile.
- **The rest:** the frame's own style and layout are nothing, and its paint is 5.7 ms at the median on the tablet.
- **The largest frame,** one per run, is where the drawing becomes a layer of its own and is painted into it once. The view that is set at the end costs one frame more, after the gesture.

The move of the view and the drag are as before: 16.5 and 23.6 ms at the 95th percentile on the tablet, 16.5 and 22.7 ms on the phone.

**Against the budget:** the pinch is within a frame at the 95th percentile with the CPU slowed down four times, on both devices.

## The threshold of the pinch's transform (#271)

The transform's cost, slightly blurred labels while zooming in and an empty margin while zooming out until the view is set, came with every pinch after #267, also in views that stayed within a frame when the view was set in every frame. The user chose to keep it to the views where it buys a frame (2026-11-30).

Since #271 the engine shows a pinch's view by the transform only in a view of `PINCH_TRANSFORM_FROM` objects or more, 110 (`packages/diagram/src/touch.ts`). A smaller view is set in every frame, sharp and without a margin. It keeps #267's one change per frame from both fingers, and no read of the diagram's place.

**The number is measured.** The pinch ran with the view set in every frame, the engine's threshold set above every size, on generated views of 4 to 20 groups (`MEASURE_GROUPS`), with the CPU slowed down four times. The 95th percentile per frame, in milliseconds, with the runs separated by commas:

| Objects | 100 | 125 | 150 | 200 | 250 | 300 | 500 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Tablet | 15.2, 15.6 | 18.6, 16.9 | 19.8 | 24.6 | 32.4 | 35.5 | 64.5 |
| Phone | 15.6, 14.6 | 16.9, 16.8 | 18.5 | 24.8 | 31.4 | 35.7 | 62.7 |

With 100 objects a pinch stays within the frame's 16 ms, with 125 it does not; between them, the 95th percentile reaches 16 ms near 110.

**With the threshold,** the same day, a pinch with the CPU slowed down four times, tablet and phone:

| Objects | The view | Median | 95th percentile | Frames above 16 ms |
| --- | --- | ---: | ---: | ---: |
| 100 | set in every frame | 11.0 / 11.1 | 15.0 / 15.2 | 11 and 13 of about 366 |
| 125 | shown by the transform | 2.8 / 2.9 | 4.2 / 4.0 | 3 and 3 |
| 500 | shown by the transform | 6.9 / 8.1 | 9.9 / 10.7 | 9 and 9 |

Without the slowdown, a pinch on 100 objects takes 4.1 and 3.7 ms at the 95th percentile.

**What it rests on.** The views are generated: 24 business processes per group, each with its label, and about 30 connections per group. A real view with more text or more connections per object costs more per object; one with less costs less. The threshold is measured on a slowed-down desktop browser, not on a device.

## Catching up during a pinch (#274)

After #271 the drawing of a large view caught up only after a rest of 200 ms or at the lift. On a tablet that catch-up also felt like a delay or a jolt (the user, 2026-11-30). Since #274, in a view of 110 objects or more:

- the fingers rest for 100 ms before the engine sets the view (`PINCH_SETTLE_MS`);
- while they move on, the engine sets the view in a frame of its own once it has shown it by the transform for 300 ms (`PINCH_REFRESH_MS`), and shows it by the transform again from the next frame. The margin and the labels thus catch up along the way. Fingers held still after a view was set, whose jitter moves the view by less than the rest's limit, show and set nothing.

Each catch-up lays the drawing out, as a frame of a view set in every frame does. Measured as above, with the CPU slowed down four times, tablet and phone:

| Objects | Views set per run | Median | 95th percentile | Largest | Frames above 16 ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| 500 | 6 | 6.3 / 6.7 | 54.0 / 52.4 | 76.2 / 70.5 | 34 and 34 of about 334 (10 %) |
| 125 | 6 | 2.7 / 2.7 | 11.4 / 14.1 | 27.8 / 22.0 | 14 and 14 of 363 (4 %) |

Without the slowdown, a pinch on the view of 500 objects takes 1.9 ms at the median and 12.2 and 11.9 ms at the 95th percentile. Its largest frame is 22.5 and 21.4 ms, 5 frames on each device are above 16 ms, and the view is set 5 times per run.

**What it shows.** The pinch stays smooth between the catch-ups: its median is a fraction of a frame. About every 300 ms comes one frame as heavy as a frame of a view set in every frame.

- With the CPU slowed down four times, on the view of 500 objects, that frame is the 95th percentile: 52 to 54 ms, where it was 10 ms after #271, and 64 ms when the view was set in every frame (#255).
- Without the slowdown, the 95th percentile is 12 ms, within a frame.

Whether the drawing that catches up along the way feels better than the one that catches up at the rest is the user's to judge on a tablet.

## Drawing beyond the screen during a pinch (#276)

Until #276, a pinch that zoomed out showed an empty margin until the view was set: the part of the drawing outside the screen was not drawn. The user chose to draw beyond the screen (2026-11-30). Since #276, while a pinch's layer lasts, the SVG element reaches half the host beyond it on each side. Its `viewBox` keeps the drawing where it was, and the host clips it. A pinch that zooms out to half the scale thus shows the drawing up to the screen's edges. A screenshot in the middle of such a pinch, in the tablet's project, showed the drawing in the margin left, right, and below the screen's own part, with only the last strip beyond half a screen white.

**A first way was measured and dropped:** the SVG element's `overflow: visible`. Chromium then painted the drawing again in every frame of a pinch on the view of 500 objects, with the CPU slowed down four times:

- 17.9 and 11.5 ms per frame at the median, and 65.0 and 64.2 ms at the 95th percentile;
- about half the frames above 16 ms;
- the drawing drawn only near the screen.

The margin, a box that is drawn whole and clipped, gives the browser a fixed area to keep instead.

**With the margin,** measured as above with the CPU slowed down four times, tablet and phone:

| Objects | Views set per run | Median | 95th percentile | Frames above 16 ms |
| --- | ---: | ---: | ---: | ---: |
| 500 | 6 | 6.4 / 6.8 | 51.3 / 55.0 | 24 and 24 of 333 (7 %) |
| 125 | 5 to 6 | 2.8 / 2.7 | 13.8 / 14.6 | 18 and 17 of 364 (5 %) |

Without the slowdown, the pinch on the view of 500 objects takes 2.0 and 1.9 ms at the median and 12.9 and 11.4 ms at the 95th percentile. These are the numbers of #274, within the spread of a run.

The margin covers a pinch that zooms out to half the scale. A pinch that zooms out beyond it sets the view at once in that frame, as the catch-up of #274 does, so that no empty margin shows (`PINCH_MARGIN`, `packages/diagram/src/touch.ts`).

## Running it again

```bash
pnpm stack:session bash -c 'trap "pnpm stack:test:down" EXIT; pnpm stack:test:up && pnpm measure:touch && MEASURE_CPU_SLOWDOWN=1 MEASURE_LABEL=unthrottled pnpm measure:touch'
```

Each project writes `test-results/measurements/touch-gestures-<project>[-<label>].json`. It holds, for each gesture, the quantiles, the frames above the budget, the breakdown, and the numbers of each run: its scale, its time, its frames, its changes of the view or the object, and the views set during it (#274). The command runs the touch projects of the tablet and the phone; `docs/testing.md` ("Modern UI's gestures") describes it.

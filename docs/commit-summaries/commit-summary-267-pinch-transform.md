# Commit summary: a pinch within a frame on the view of 500 objects (#267)

## Scope

Issue #267, from the measurement of Modern UI's gestures (#255). A pinch on the view of 500 objects took 61 to 68 ms of the main thread per frame at the median, with the CPU slowed down four times, where a frame has 16 ms. The branch is `perf/267-pinch-per-frame` from `main` at `488e09b`, after #269.

The issue's first two points are built as it says. Its third, a way to show the scale without laying the drawing out in every frame, was weighed with the user, who chose it on 2026-11-30 ("Option A"). The other options were to accept the pinch after the first two points, or to change the rendering of the labels' text.

## Changes

- **`packages/diagram/src/dom.ts`, one change of the view per frame:** during a pinch, the frame takes both fingers' moves together and changes the view once from them (`pinchTo`). Before, it changed the view for each finger's move.
  - The diagram's place is the one of the pinch's start, kept with it.
  - The read of the place in each frame forced a layout of the whole drawing after the first finger's change: the engine's 17 ms per frame.
- **The engine's own element:** `mountDiagram` now puts a `div` of its own in the host, and the SVG element in it. Both are removed on `destroy`.
- **A transform of that element during a pinch** (`showViewport`):
  - While the fingers move, the view is shown by a CSS transform of that element, from the view that is set to the one the pinch shows. The element is a layer of its own meanwhile (`will-change: transform`), and the host clips it (`overflow: hidden`).
  - The browser moves and scales the drawing as painted, without laying it out again. The same transform of the SVG element would lay it out again in every frame, as Chromium sets the labels' text anew for the scale on the screen.
  - The engine sets the view (`settleShown`) once the fingers rest for `PINCH_SETTLE_MS` (200 ms, `packages/diagram/src/touch.ts`), and when the pinch ends: a finger lifts, the browser takes it away or cancels it, or the touch options no longer allow a pinch. The drawing is laid out again for it once.
  - A view that something else sets during a pinch, such as a host's zoom, ends the transform at once.
  - `viewport()` and `onViewport` give the view on the screen, the one that the pinch shows, so that the touch shell's action bar follows it.
- **Tests:**
  - `packages/diagram/test/frames.test.ts`: a pinch's moves of a frame give one view, shown by a transform of the engine's element without reading the diagram's place, and set when a finger lifts. The view is set after the rest, and the pinch goes on from it. It gives way to a view that the host sets.
  - `packages/diagram/test/dom.test.ts`: destroying removes the engine's elements from the host.
  - The test before the transform failed without the change: two views per frame, at the scales 1.5 and 2.
- **The selectors of the tests:** the GUI tests, the measurements, and the web's unit tests find the drawing as `[data-view…] > div > svg` instead of `[data-view…] > svg`. `apps/web/test/touchEdits.test.tsx` takes the host as the SVG element's grandparent.
- **The measurement** (`tests/gui/measure/touch-shell-gestures.spec.ts`): what a pinch changed now counts the CSS transform of the engine's element too.
- **Documents:**
  - `docs/measurements/iteration23-touch-gestures.md`: a section "The pinch after #267", with the way, what it costs, and the numbers;
  - `docs/adr/README.md`: the user's choice, in the table of other decisions;
  - `docs/touch-shell-plan.md`: T11's result.

No Archi source is involved: Archi's zoom is GEF's, which this engine does not follow (`docs/archi-analysis.md` §4.13).

## Measurement

The time on the main thread per frame of a pinch with the CPU slowed down four times, tablet and phone:

- the median is 6.9 and 8.2 ms, where it was 63.6 and 62.8;
- the 95th percentile is 9.4 and 10.0 ms;
- 9 of about 365 frames are above 16 ms on each device, where it was 57 to 59 %.

The largest frame of each run, 51 and 58 ms, is where the drawing becomes a layer of its own. Without the slowdown a pinch takes 2.0 and 2.4 ms per frame at the median. A move of the view and a drag are as before.

The engine's first point alone gave 44.8 and 44.5 ms at the median. Its 17 ms were gone, but the relayout and the paint of each frame remained.

## Validation

- `pnpm check` passed: 3268 unit tests, with 1 skipped, and the 20 performance tests. Prettier reformatted three of the changed test files after the GUI run, in their line breaks only.
- On fresh smoke stacks, HealthyData at `origin/main` `f6071c6`:
  - `pnpm test:gui --trace off`, with the engine's element and the changed selectors: 217 passed and 5 skipped in the parallel part, and 14 passed alone;
  - `pnpm test:gui --trace off touch-shell.spec touch.spec`, the flows with a pinch in both shells: 8 passed, after the measurement's counter was changed;
  - `pnpm measure:touch` with the slowdown and with `MEASURE_CPU_SLOWDOWN=1`: both passed in both projects, with the numbers above.
- Not tested: a pinch on a real phone or tablet, where the blur while zooming in and the empty margin while zooming out show until the view is set. The user checks the preview with a tablet and a phone (touch shell plan, section 2.13).

## Known limitations

- While zooming in, the labels show slightly blurred until the view is set: the browser scales the drawing as painted. While zooming out, a margin outside the part that was drawn shows empty until then.
- The move of the view and the drag are unchanged, as the user accepted them (#268).

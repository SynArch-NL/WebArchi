# A drag in a view: the measurement of the performance plan (A1)

`pnpm measure:drag` (`tests/gui/measure/drag.spec.ts`, `docs/testing.md`) measures what a drag in a view costs from the release until everything is read again, and what the screen shows during quick drags in a row. This report keeps its first results, of 2026-11-10, beside the numbers of the analysis of 2026-11-06 in [performance-plan.md](../performance-plan.md), sections 2 and 3. The budgets of an edit come with issue #70; the preview's own numbers are in [performance-preview-baseline.md](performance-preview-baseline.md) (A3), and the numbers after phase C in [performance-phase-c.md](performance-phase-c.md).

## Setup

- **The stack:** `webarchi-smoke`, rebuilt from clean in one stack session, with HealthyData `main` `5cd8efb` and the app-api and web of pull request #104 (the content of `main` at `fbbc15a`).
- **The machine:** the one of the analysis ([performance-plan.md](../performance-plan.md), section 2). Its times are a lower bound for an installation on a slower host or behind a network.
- **The browser:** Chromium through Playwright, 1440 by 900, the admin's session, HTTP/2 to nginx.
- **The dataset:** the demo model, the model of 500 objects, and a copy of Archisurance per scenario; no extra copies and no delay (`MEASURE_EXTRA_COPIES` and `MEASURE_DELAY_MS` unset).
- **Three runs** on 2026-11-10, one per commit of the pull request; the third, with the commit that times the redraw, is the one reported. The other two agree within 20 ms on every number.

## Results

**S1, one drag of one object** in the Layered View of Archisurance (37 objects, 28 connections), medians of seven:

| | |
| --- | ---: |
| The write (`POST …/operations`) | 122 ms, 6 HealthyData calls, 118 ms in HealthyData |
| Reads after it | 7 |
| The read of the view | 138 ms, 11 HealthyData calls |
| The view's read arrived after the release | 267 ms |
| The view shown again after the release (the engine's redraw) | 278 ms |
| Everything read again after the release | 267 ms |

The seven reads of the last run, each with its time and its HealthyData calls: the model 43 ms (5), the top folders of the tree 106 ms (13), the view 135 ms (11), the concept of the selection 70 ms (5), its relations 105 ms (7), the views that use it 115 ms (9), the open folder of the tree 93 ms (5): 55 calls beside the 6 of the write.

**S2, five drags of the same object,** 24 px each, every press where the object was dropped last:

| Between drags | Jumps | End | Reads | Reads of the view | Settled after the last release |
| ---: | ---: | --- | ---: | ---: | ---: |
| 80 ms | 0 | right (+120) | 35 | 5 | 252 ms |
| 250 ms | 0 | right (+120) | 35 | 5 | 248 ms |
| 600 ms | 0 | right (+120) | 35 | 5 | 250 ms |

The five writes took 111 to 130 ms each. No jump in these runs: on this machine the read after a drag (267 ms) arrived while the next drag was under way (a drag takes about 115 ms, so the next release came about 195 ms after the one before), and the engine holds a read during a gesture. The analysis of 2026-11-06 saw three jumps and a lost drag at 80 ms with a read of 249 ms, and five jumps with the wrong end with 200 ms added to every request: the fault depends on the timing, which is why the flows of `specs/quick-edits.spec.ts` hold the answers instead of relying on it.

**S3, one drag each of four objects,** 150 ms apart: no jump, 37 reads, settled 253 ms after the last release.

**S4 and S5, a pointer move during a drag** (the handler's time, with style and layout forced after it):

| View | Objects | Connections | Median | 95th percentile |
| --- | ---: | ---: | ---: | ---: |
| Layered View | 37 | 28 | 0.2 ms | 0.3 ms |
| the generated view | 500 | 599 | 7.7 ms | 11.4 ms |

**S5, one drag in the view of 500 objects,** medians of five after the first: the write 129 ms; the read of the view 412 ms (19 HealthyData calls, 379 ms in HealthyData, 539,662 bytes); the read arrived 563 ms after the release and the view was shown again after 651 ms, so the parsing, the scene, and the redraw of 500 objects took 88 ms where the Layered View took 11.

## Against the analysis of 2026-11-06

The numbers are those of the analysis: a write of about 120 ms with 6 calls, 7 reads after a plain move with 55 calls, the view of the Layered View shown again about a quarter of a second after the release, and the view of 500 objects after about half a second. New is the time between the read's arrival and the redraw, which the analysis did not measure.

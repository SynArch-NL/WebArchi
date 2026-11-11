# Reads after an edit: the measurement of the performance plan's phase C

Phase C of the performance plan ([performance-plan.md](../performance-plan.md), section 4.4; issue #71) makes an edit read again only what it can have changed, and only once the edits handed over are done (decision 2). This report holds the numbers of `pnpm measure:drag` after it, beside those before it in [performance-drag.md](performance-drag.md) (the smoke stack) and the preview's baseline in [performance-preview-baseline.md](performance-preview-baseline.md), and the setting of the quiet time that the numbers gave.

## Setup

- **The stack:** `webarchi-smoke`, rebuilt from clean in one stack session, with HealthyData `main` `5cd8efb` and the app-api and web of the branch of issue #71.
- **The host and the browser:** those of [performance-drag.md](performance-drag.md).
- **The dataset:** the demo model, the model of 500 objects, and a copy of Archisurance per scenario; no extra copies and no delay.
- **Two runs** on 2026-11-11: one with a quiet time of 300 ms, the plan's proposal, and one with 200 ms, which this report keeps (below).

## Results

**S1, one drag of one object** in the Layered View of Archisurance (37 objects, 28 connections), medians of seven, against the run of 2026-11-10 before phase C:

| | Before | After |
| --- | ---: | ---: |
| The write (`POST …/operations`) | 122 ms, 6 HealthyData calls | 134 ms, 6 calls |
| Reads after it | 7 (55 HealthyData calls) | 1, the view (11 calls) |
| The read of the view | 138 ms | 53 ms |
| The view's read arrived after the release | 267 ms | 397 ms |
| The view shown again after the release | 278 ms | 409 ms |
| Everything read again after the release | 267 ms | 397 ms |

The one read is faster than before, as it no longer shares HealthyData with six others; it starts later, as it waits for the quiet time after the answer. The screen shows the drag's result at the release, as before; the read confirms it.

**S2, five drags of the same object,** 24 px each, every press where the object was dropped last:

| Between drags | Jumps | End | Reads before | Reads after | Reads of the view after | Settled after the last release |
| ---: | ---: | --- | ---: | ---: | ---: | ---: |
| 80 ms | 0 | right (+120) | 35 | 1 | 1 | 385 ms |
| 250 ms | 0 | right (+120) | 35 | 1 | 1 | 377 ms |
| 600 ms | 0 | right (+120) | 35 | 5 | 5 | 382 ms |

Five drags 80 or 250 ms apart are five writes and one read of the view, as the plan's section 4.4 asks; 600 ms apart they stay five reads, each the only read of its drag, as the plan foresaw. The settled time is that of the last drag alone.

**S3, one drag each of four objects,** 150 ms apart: no jump, 4 reads where there were 37: the concept of each newly selected object for the properties (three; the first object was selected by the warm-up), and one read of the view; settled 389 ms after the last release.

**S4, a pointer move during a drag:** unchanged, 0.2 ms at the median and 0.3 ms at the 95th percentile in the Layered View; the view of 500 objects is measured in S5's run.

**S5, one drag in the view of 500 objects,** medians of five after the first: the write 124 ms; the read of the view 332 ms (412 ms before), the only read; the read arrived 666 ms after the release (563 ms before, without the quiet time) and the view was shown again after 770 ms (651 ms before).

## The quiet time

A read that only confirms what a gesture put on the screen (the view after a move, a resize, or a bendpoint drag) waits for a quiet moment after the last answer and the last gesture, so that drags in a row make one read. The plan proposed 300 ms, to be set with the numbers of A1. A write is answered about 130 ms after the release on this host, so a quiet time of Q starts the read about 130 + Q ms after the release, unless a new gesture holds it first: drags up to 130 + Q ms apart make one read. With 300 ms a lone drag was settled 0.51 s after the release, just over the budget of 0.5 s of the development agreements §9; with 200 ms it is settled within 0.4 s, and five drags 250 ms apart still make one read, where the plan's S2 holds its drags 80, 250, and 600 ms apart. The constant is `CONFIRMING_READ_QUIET_MS` of `apps/web/src/editing/EditingContext.tsx`.

## Against the budgets

The budgets of an edit in the development agreements §9, set with issue #70:

- **No change on the screen after a release other than the user's own:** no jump in S2 and S3, the right end everywhere; the flows of `quick-edits.spec.ts` pass, the one of a write answered while ARM asks about a later move included (no read until the question is answered, then one).
- **At most one read after a plain move:** met: 1 after S1, 1 after five drags 80 or 250 ms apart, and in S3 the view once beside the concept of each new selection.
- **The screen settled within 0.5 s of the release** for a view of Archisurance: met with room: 0.40 s (S1), 0.38 to 0.39 s after drags in a row. The view of 500 objects, outside this time's scope, takes 0.67 s to its read and 0.77 s to its redraw; phase D sets its own time.
- **A pointer move within 4 ms at the 95th percentile in the view of 500 objects:** not met, as before phase C; phases D and E.

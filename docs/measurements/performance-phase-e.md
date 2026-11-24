# The engine during a drag: the measurement of the performance plan's phase E

Phase E of the performance plan ([performance-plan.md](../performance-plan.md), section 4.6; issue #74) lowers the engine's work for a pointer move during a drag on a large view. This report holds the numbers of `pnpm measure:drag`'s S4 and S5 after it, beside those of the same stack and host on `main` just before it, and of the run of 2026-11-10 in [performance-drag.md](performance-drag.md).

## Setup

- **The stack:** `webarchi-smoke`, rebuilt from clean in one stack session per run, with HealthyData `main` `b9b68fa`.
- **Three runs** on 2026-11-24, only S4 and S5 (`pnpm measure:drag -g "S4|S5" --project desktop`): one on `main` at `c1489b8`, before phase E, and two on the branch of issue #74, before and after the fixes of its review. The last one is reported; the one before it agrees within 0.5 ms.
- **The host and the browser:** those of [performance-drag.md](performance-drag.md).
- **The timing.** Before phase E, a move's work ran in its handler, which S4 timed, with the style and layout forced after it. Since E1 the handler only takes the move, and the engine handles the moves of a frame together in the frame, timed as `webarchi:moves` in the browser's performance timeline. S4 now sends each move in a frame of its own and adds the style and layout after the frame (`workMs`). Both ways time the same work: the scene, the update of the nodes, and the style and layout.
- **The grid:** Archi's defaults, which a browser keeps until the user changes them: a grid of 12 with snapping. A move that keeps the same snapped place builds no new scene (E2), which most of S4's moves of one pixel do; the frames that build one are the slowest ones below.

## Results

**S5, a pointer move during a drag in the view of 500 objects and 599 connections,** 240 moves:

| | Before (`main`) | After |
| --- | ---: | ---: |
| The median | 6.7 ms in the handler, 0.1 ms layout | 0.2 ms |
| The 95th percentile | 10.3 ms in the handler, 0.2 ms layout | 1.5 ms |
| The largest | 11.8 ms in the handler | 2.5 ms |

Measured on 2026-11-10 before it: 11.4 ms at the 95th percentile ([performance-drag.md](performance-drag.md)). The handler itself now takes 0.1 ms.

**S4, the same in the Layered View of Archisurance** (37 objects, 28 connections): 0.1 ms at the median and 0.4 ms at the 95th percentile, where it was 0.3 and 0.5 ms (handler and layout) before.

**S5's drag** is unchanged, as phase E does not touch the write or the read: in the run before the review's fixes, the write 131 ms, the read of the view 349 ms, the view shown again 791 ms after the release (medians of five; 136, 332, and 754 ms before).

## Where the time went

At 500 objects, the work of a move was mostly the line jumps: every connection's line was drawn again with its jumps over all the others, about 600 by 600 routes for each move. E3 draws again only the lines of the connections whose routes changed and of those whose routes meet theirs. The rest is smaller: E4 moves several selected objects in one pass instead of one pass each, and E5 moves the handles of the selection instead of making them again. E1 handles at most one update per frame, however many moves the pointer reports.

## Against the budget

**A pointer move, with the work it causes wherever that runs, within 4 ms at the 95th percentile in the view of 500 objects** (development agreements §9): met, 1.5 ms, and 2.5 ms at most, also for the frames that build a new scene. `measure:drag` reports it and does not fail. The engine's tests guard what gives it: one update per frame with the last move before a release, and lines drawn again that equal lines drawn all (`packages/diagram/test/frames.test.ts`, `packages/notation/test/scene.test.ts`).

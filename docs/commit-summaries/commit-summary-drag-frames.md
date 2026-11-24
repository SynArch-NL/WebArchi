# Commit summary: one update per frame during a drag (performance plan, E1, E2, and E5)

## Scope

The second workset of #74 (performance plan, phase E, section 4.6), on the first (`commit-summary-drag-lines.md`): the engine handles the pointer moves of a frame together (E1), builds no new scene for the same snapped place (E2), and moves the marks of the selection instead of making them again (E5). With the first workset, a pointer move in the view of 500 objects costs 1.6 ms at the 95th percentile, against 10.3 ms before, within the budget of 4 ms of the development agreements §9 ([measurements/performance-phase-e.md](../measurements/performance-phase-e.md)).

## Changes

- **E1, one update per frame** (`packages/diagram/src/dom.ts`): a pointer move is taken for the next animation frame, the last one of each pointer, and the frame handles them; every other event (a press, a release, a cancel, a lost capture, a double click, a key) and every call of the host handles the waiting moves first, so that a release ends a gesture where its last move took it. What a gesture takes from the way that a pointer went, rather than from where it is when the frame comes, is noted at every move: a pointer that went beyond a tap is no tap and no long press and moves the view, and a gesture that went beyond its slop starts (`went`). The frame's work is timed as `webarchi:moves` (`MOVES_MEASURE`) in the browser's performance timeline, the last one kept. Destroying the diagram drops the waiting moves.
- **E2, the same snapped place:** a drag whose move rounds to the place of the scene shown builds no new scene and draws nothing again; the container under the pointer, its drop feedback, and the guides still follow every move, as they follow the pointer and not the snapped place, and the release takes the container from them.
- **E5, the marks of the selection:** the border and handles of a selected object are kept while only its place changes, and move with it; they are drawn again when its size, its being the primary selection, the zoom, or the size of the targets changes. The connect handle (`⊕`) is drawn around its centre and moves to it. The selection layer is replaced only when its marks change.
- **The measurement** (`tests/gui/measure/drag.spec.ts`): S4 sends each move in a frame of its own and reports the engine's time in the frame (`frameMs`) and with the style and layout after it (`workMs`), beside the handler's own time.
- **Tests:** `packages/diagram/test/frames.test.ts` for the moves of a frame, the last one before a release, a move beyond the slop taken together with one back, the moves dropped by `destroy`, the same snapped place with a container's edge crossed within one step of the grid and the release taking it, and the kept marks. The other tests of the engine let a frame come at once, so that each move is handled as it is sent.
- **Documents:** the measurement in `docs/measurements/performance-phase-e.md`; the budget met in the development agreements §9; phase E built in the performance plan, section 4.6; S4 in `docs/testing.md`.

## Behaviour

A drag, a resize, a bendpoint, a connection, a marquee, and a pan look as before, at most one update per frame. The flows of the GUI suite pass unchanged.

## Archi sources

Nothing is ported. The engine's gestures are WebArchi's own (`docs/archi-analysis.md` §4.13).

## Validation

- `pnpm check` with both worksets: green (263 test files, 3,069 tests passed and 1 skipped; the 20 performance tests).
- The smoke stack with HealthyData at `origin/main` `b9b68fa` (`pnpm healthydata:check`), both worksets: `pnpm smoke:integration` 151 of 151 steps, and `pnpm test:gui` 150 passed and 4 skipped (the switch between the shells and the mouse in the touch shell run on the PC only): the drags, resizes, bendpoints, connections, marquees, nudges, and the touch shell's gestures in its three projects, unchanged.
- `pnpm measure:drag` S4 and S5 on `main` at `c1489b8` and on both worksets, each on a fresh smoke stack: S5's move 10.3 ms at the 95th percentile before (in the handler, with 0.2 ms of layout after it), 1.6 ms after (frame and layout), 2.0 ms at most; S4 in the Layered View 0.5 ms at the 95th percentile before and after.
- `pnpm compare:archi` was not run: it is meaningful on Windows only (`docs/testing.md`), and phase E does not change how an opened view is drawn.

## Limitations and follow-up

- The view of 500 objects still takes 0.79 s from the release to its redraw after the read; phase D (#73) lowers the redraw.

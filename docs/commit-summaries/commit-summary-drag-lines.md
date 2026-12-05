# Commit summary: the lines of a drag drawn again only where it changes them (performance plan, E3 and E4)

## Scope

The first workset of #74 (performance plan, phase E, section 4.6), on the branch `perf/74-drag-per-frame` from `main` at `c1489b8`. At 500 objects and 599 connections, a pointer move during a drag cost 6.7 ms at the median and 10.3 ms at the 95th percentile. Most of it was the line jumps: every connection's line was drawn again with its jumps over all the other routes, for every move. This workset draws again only what a change can alter (E3), and moves a selection of several objects in one pass (E4).

## Changes

- **`drawnLines(connections, previous?)`** (`packages/notation/src/scene.ts`): with the connections before a change, whose lines were drawn, it works out again only the lines of the connections whose routes changed, came, or went, and of those whose routes meet the box of such a route before or after the change. A jump lies where two routes cross, so no other line can gain or lose one, and the result equals drawing all the lines. A pixel more on each side covers the rounding of a crossing to whole pixels.
- **The changes of a drag pass the connections before them:** `moveObjects` and `withBendpoints` of `packages/notation`, and `resizeObject` and `reparentObjects` of `packages/diagram`. A resize passes the connections right before its own routing, whose lines its nested moves drew, so that a line near a route that only those moves had is drawn again too. `buildScene` draws all the lines, as before.
- **`moveObjects(scene, ids, dx, dy)`** (`packages/notation`): objects, with what is nested in them, moved by the same distance in one pass: their connections routed once and the lines drawn once. `moveObject` is its case of one object, and the engine's `moveSelection` uses it for every selected object at once, instead of one pass per object.

## Behaviour

Nothing that a user sees changes: the lines are the same, as the golden images and the new test show. A connection whose line stays the same stays the same object, as before, so the engine leaves its node alone.

## Archi sources

Nothing is newly ported. The jumps are those of `curves.ts` (Archi's `RoundedPolylineConnection`, rebuilt), unchanged.

## Validation

- `pnpm check` on this workset alone: green (262 test files, 3,062 tests passed and 1 skipped; the 20 performance tests). The new tests of `packages/notation/test/scene.test.ts`: on a grid of 25 objects whose lines cross and jump, five moves each give the lines of drawing all of them, and keep the lines far from the move as the same objects; three objects moved in one pass give the scene of moving them one after the other. With the lines near a change left out, both fail.
- The smoke and GUI suites, and the measurement, ran on both worksets of the pull request together (`commit-summary-drag-frames.md`).
- `pnpm compare:archi` was not run: it is meaningful on Windows only (`docs/testing.md`), and an opened view draws all its lines as before (`buildScene`); the lines after a change equal them, as the test above shows.

## Limitations and follow-up

- The frames of a drag, the same snapped place, and the handles of the selection: the next workset of #74.

# Commit summary: the second external review of one update per frame during a drag (#74)

## Scope

The fix for the external reviewer's review of `11dbb5f` on pull request #190 (#74): one finding, P2. It also covers the agent's own review of that fix, which changes behaviour.

## Finding and change

**A drag that moved and came back before its frame was taken as a click.** Before E1, a move that moved the objects set `drag.moved` and cleared the press that waits for the release to select one object alone. With E1 only the last move of a frame reached the drag. A pointer that went away and back within one frame therefore left the drag unmoved, and the release was a click: it collapsed a selection of several objects to the pressed one, or started editing a label. It could not be refuted: a quick hand makes such a move within one frame.

- While the objects have not moved, the drag keeps, of the moves that later ones took the place of before their frame, the point farthest from the press (`drag.passed`, in `packages/diagram/src/dom.ts`).
- The frame weighs it as it would have counted in a frame of its own (`weighPassed`): beyond the slop, or after the drag went beyond it in an earlier frame (`drag.wentBefore`), a point that would have moved the objects makes the drag a moved one. The frame builds no scene for it.
- The computation of a drag's move is the helper `dragMove`, which both use: the grid or the guides, the container under the pointer, and the limit within the objects' own container. What stays the same for the whole drag is worked out once at its first move (`DragFixed`): the objects that move with what is nested in them, their parents, and the bounds of the others for the guides. Before, every move worked them out again.
- Every step of a frame runs guarded (`guarded`): one that fails ends its gesture and is reported after it.

## The agent's own review

The first form of the fix weighed every passed move. Its review at medium effort found nine points, which led to the form above:
- the passed moves outside the guard;
- the slop's state of earlier frames left out;
- the work of a drag worked out again for every passed move;
- a list where one point does;
- the clearing tied to the waiting moves;
- missing tests.

Two points were refuted, as both were so before E1:
- a drag that came back reports its unchanged scene;
- another pointer's moves count for the drag, which took any pointer's moves.

A second review at low effort, of the form above, found one point: a second finger's move could be the passed point. Refuted for the same reason; moreover, a second finger ends a finger's drag.

## Tests

New tests in `packages/diagram/test/frames.test.ts`:
- "takes a drag that moved and came back before its frame as no click", which fails without the passed point;
- "weighs the passed moves by the grid: one that moves the objects is no click": a move within the same place of the grid stays a click.

## Validation

- `pnpm check`: green (263 test files, 3,076 tests passed and 1 skipped; the 20 performance tests).
- The smoke stack with HealthyData at `origin/main` `b9b68fa` (`pnpm healthydata:check`): `pnpm smoke:integration` 151 of 151 steps, `pnpm test:gui` 150 passed and 4 skipped (the switch between the shells and the mouse in the touch shell run on the PC only), and `pnpm measure:drag` S4 and S5 in the same session: S5's move 0.1 ms at the median, 1.5 ms at the 95th percentile, and 2.0 ms at most, as before this fix; S4's 0.4 ms at the 95th percentile.

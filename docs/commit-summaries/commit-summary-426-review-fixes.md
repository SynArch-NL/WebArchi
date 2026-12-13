# Commit summary: the review fixes of the places of a move, a reparent, and a change of connection ends (#426)

Refs #426.

## Scope

The own review of pull request #518 at `57415c38` (reviewer angles, then a second agent that tried to refute every finding; posted as a comment review). Of five candidates three were refuted and two stand, one P2 and one P3. Both are fixed here.

## Findings

- **P2, `apps/app-api/src/models/operations.ts`, the release of a place in a reparent.** `ListPlaces.release` freed a place but left the end of the list where an earlier claim of the same batch had put it. A `reparentComponents` that kept an object in its own container, after an earlier move of the batch had computed the end, then stored another order of the children than before: with the group's children at 0, 1, 2 and the moves in-group-0 to the group at 0, in-group-2 to the group without a place, and the note to the group at 2, the places were 0, 1, 3, 2 where they had been 0, 1, 2, 3, so the note came below in-group-2. The first summary's choice "The end after a release" says that the order of the objects stays the same and only the number leaves a gap; that statement is wrong, and this fix takes the choice back: the end after a release is again the place after the highest place that remains, as before #426, for every batch. `ListPlaces` now keeps the places of each list on a heap, highest first, built from the list at its first claim; a released place stays on the heap until it reaches the top, where the next claim at the end drops it. The first summary is left as it was; this summary corrects it.
- **P3, `apps/app-api/test/operation-work.test.ts`, the header comment.** Its paragraph is wrapped again at the file's width.

## Changes

- `apps/app-api/src/models/operations.ts`: `ListPlaces` holds a heap per list instead of the end of each list (`endOf`, `heapify`, `pushOnHeap`, `siftDown`). Its class comment says what the end is after a release and what a claim costs; `release` says that a later claim comes after the highest place that remains.
- `apps/app-api/test/operation-work.test.ts`: the unit test of `release` expects the end after the places that remain (it pinned the end that the list had reached), with a release of the end that lowers it twice. A property test (fast-check, 2,000 runs) holds `ListPlaces` to the way of finding places before #426, kept in the test as its oracle (a walk over the list at every claim for the highest place plus one), over any sequence of claims with and without a wanted place and releases, in two lists, one of them starting with places and one empty.
- `apps/app-api/test/positions-after-gap.test.ts`: a reparent that keeps objects in their container stores the places that the oracle gives, a walk over the group's places per move: the reviewer's batch, with its places spelled out, and four batches more (the end that the first move reached freed by the second; two releases, each of the highest place at the time; a given place that is taken after a release of the highest place, with an object from outside the container after it; a given place beyond the end with releases below it).
- `scripts/lib/mutants.mjs`: `position-list-end-count` names the line of the end in `endOf`, and a new mutant `position-list-end-after-release` keeps released places on the top of the heap (the end that this pull request's first commit had).

## Choices

- **Chosen: a heap of the places per list, with released places dropped when they reach its top.** The end is the highest place that remains, plus one, exactly as a walk finds it, for any order of claims and releases, and each claim costs the logarithm of the list. The places of a list are walked once, at its first claim, so the counts of `operation-work.test.ts` stay as they were.
- **Not chosen: lowering the end step by step when the place below it is released.** Cheap when the places are dense, but a given place far beyond the end, released again, would have the end walk down over every number in between, which a request chooses.
- **Not chosen: walking the list again only when a release frees the place below the end.** It keeps the common case free, but a batch that frees the end again and again walks the list each time, which is the cost this issue takes away.
- **Not chosen: releasing every object's own place before any claim of the batch.** It is linear and simple, but it changes the places themselves: before #426 a later object's old place was still taken when an earlier object of the batch claimed, and an earlier object could be given it.
- **Not chosen: keeping the end and correcting the summary.** The order of a container's children is its z-order, and the issue is about cost, not about where objects go.

## Validation

- The new tests fail at `57415c38`: the unit test of `release` (3 against 4), the property test (counterexample: a list with the place 9, a claim of 0, the release of 9, and a claim at the end, which gave 10 where the walk gives 9), the reviewer's batch (0, 1, 3, 2 against 0, 1, 2, 3), and the four batches more. They pass with the fix. Two mutations of the heap fail the property test: the larger child chosen the other way round in `siftDown`, and a push that never moves its place up.
- Targeted: `pnpm exec vitest run` of `operation-work`, `connection-operations`, `moves`, `moved-relationship`, `view-operations`, `operations`, `inverse-restore`, `model-connections`, `positions-after-gap`, and the two property tests of the operations: 11 files, 115 tests, all pass.
- `pnpm mutants` of the eight position mutants of `ListPlaces`, the move, the reparent, and the change of connection ends: 8 of 8 killed.
- `pnpm check`: passes (387 test files, 5,785 tests, 2 skipped; the script tests 32).
- Smoke on a fresh smoke stack with HealthyData `main` at `7befee5649575969492edeeb7a3d47a11d9b09bf`: `pnpm smoke:integration` 169 of 169 steps; the GUI flows of `tree.spec.ts` and `diagram-editing.spec.ts`, 16 of 16. The rest of the GUI suite runs in the pull request's CI.

## Known limitations and follow-up

- None.

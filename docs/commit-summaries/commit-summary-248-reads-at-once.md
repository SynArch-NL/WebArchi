# Commit summary: reads ask HealthyData at once for what they need of it together (#248)

## Scope

Issue #248, worksets F4, F5, and F8 of the performance plan (`docs/performance-plan.md`, section 4.7). The branch is `perf/248-reads-at-once` from `main` at `2dc7fe0`.

Some reads waited for one HealthyData answer before they asked the next, where the two need nothing of each other.

## Changes

- **F4, a move into another container** (`reparentComponents`, `apps/app-api/src/models/operations.ts`):
  - before, it read the snapshots of the objects, then each destination's chain of containers up to the view, one destination after another, then each object's own chain, then the places taken in the destinations, and then, for a destination that shows an element, that element's class;
  - now the destinations' chains, the places taken in them, and the classes of the elements they show are read beside the snapshots. The objects' own chains follow the snapshots, and every container is read once within the edit (`sharedReads`), so the view is read once, not twice;
  - the errors keep their meaning, and the checks their order: every check runs, in the order of the moves, once the reads are done, as before. A read of HealthyData that fails is now reported before a refusal of an earlier move. The class of a shown element is read for every destination before the checks, where it was read only once the earlier checks had passed.
- **F5, a view's references** (`loadView`, `apps/app-api/src/models/reader.ts`): what each level of the descent refers to (concepts and views) is read beside the next level's search, each once, instead of all of it after the descent.
- **F8, the list of models** (`GET /api/models`, `apps/app-api/src/routes/models.ts`): the models and the caller's grants are read at once. A failure of the models is reported before one of the grants, as when they were read one after the other.

No Archi source is involved.

## Measurement

### Round trips

`apps/app-api/test/reads-at-once.test.ts` counts the HealthyData calls and round trips over HealthyData in memory, with 200 ms before every answer. The figures before the change are those of the same test against `main`'s code:

| | Before | After |
| --- | --- | --- |
| F5: the Layered View | 10 calls in 8 round trips | 12 calls in 7 |
| F5: the Goal and Principle View | 8 calls in 6 | 8 calls in 5 |
| F4: a goal into another group | 10 calls in 8 | 9 calls in 4 |
| F4: a goal into the figure of another goal | 12 calls in 10 | 11 calls in 5 |
| F8: the models and the grants | one after the other | at once |

F5 costs more calls where the references of a view lie on more than one level: one search per level that refers to something new, in the place of one search after the descent.

### On the smoke stack

`pnpm measure:reads` and `pnpm measure:mutations` on a fresh smoke stack, HealthyData at `origin/main` `f6071c6`, before and after:

| | Before | After |
| --- | --- | --- |
| The views of Archisurance (17): median, 95th percentile | 23.7 ms, 37.4 ms | 21.8 ms, 30.2 ms |
| Their calls: median, most | 9, 10 | 11, 13 |
| The views of the large model (132): median | 35.2 ms | 28.8 ms |
| Their calls: median, most | 8, 9 | 9, 11 |
| `reparentComponents` in Archisurance (10): median | 112.3 ms, 9 calls | 107.8 ms, 8 calls |
| `reparentComponents` in the large model (5): median | 166.1 ms, 9 calls | 163.4 ms, 8 calls |

A move gains little on the stack: its dry run and commit take most of its time, and each read of HealthyData there takes a few milliseconds. The list of models is not in these measurements; its gain is one round trip.

## Tests

- `apps/app-api/test/reads-at-once.test.ts` (new):
  - the round trips of two views and of two moves, as above;
  - the list of models asks for the models and the grants at once. Each answers once both are asked, so the test fails when they are asked one after the other;
  - a failure of the models is reported before one of the grants.

  Against `main`'s code, the first three fail.
- `apps/app-api/test/view-operations.test.ts`: a move into the figure of a junction is refused. The class of the element a destination shows is now read beside the objects. The test fails when that read gives a wrong class.
- `apps/app-api/test/reader.test.ts`: the call bound of every view of Archisurance counts one reference search per level that refers to something new.
- `tests/integration/read-smoke.mjs`: the view's call bound is `4 + 4 × depth` (it was `4 + 2 × depth`): the levels' reference searches.

## Validation

- `pnpm check` passed: 3242 unit tests, with 1 skipped, and the performance tests.
- On a fresh smoke stack, HealthyData at `origin/main` `f6071c6`:
  - the measurements above, on `main` and on this branch;
  - `pnpm smoke:integration`: 152 of 152 steps passed, the read smoke's call bounds among them;
  - `pnpm test:gui --trace off diagram-editing acceptance read-only`: 22 passed.

## Known limitations

- F5 costs up to one call more per level of a view that refers to something new: up to 3 more for the views of Archisurance, and 2 for those of the large model.

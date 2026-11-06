# Commit summary: the fixes of the second review's fifth round on the performance plan

## Scope

The three findings of the second, independent review of pull request #56 on its head `59bb534`. Documentation only: three worksets of the plan are made precise. Nothing is built.

## The review and its outcome

Each finding was first tested against the code, to refute it. None was refuted; all three are fixed in `docs/performance-plan.md`.

1. **An outcome that is not known reads everything again, not the view alone** (B1). An edit that was stored after all may hold more than the view shows: ARM adds relationships to a move (`packages/editing/src/arm.ts`), which the relations of a concept and the tree show, and today everything is read again only after an answer or a conflict (`apps/web/src/editing/EditingContext.tsx:141-165`). B1 now reads everything of the model again in that case, and from phase C on every read that the operation can have changed; the guard of A2 names the relations after such a move.
2. **A kept scene object is the same in everything, not in its drawing alone** (D1). An object moved into another container at the same place on the screen is drawn the same, while the engine reads its container for a later drag (`packages/diagram/src/dom.ts:1147-1171`). D1 now keeps an object only when the whole scene object would be the same, with a test of such a move followed by a drag.
3. **Each measurement command selects its own file** (A1). `pnpm measure:view` runs every file of the measurement folder, which is how it failed in this analysis on the temporary file beside it (`commit-summary-performance-plan.md`). A1 says so.

`docs/todo.md` names this summary with the workset.

## Archi sources

None.

## Validation

- The code references above were read at `59bb534`.
- `pnpm format:check` passes.
- No stack run: no code, configuration, test, or fixture changed. The measurements are those of `commit-summary-performance-plan.md` (HealthyData `67ffd6f`).

## Limitations and follow-up

None beyond those of the earlier summaries of this workset.

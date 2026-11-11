# Commit summary: the review fixes of the remaining guard flows

## Scope

The own review of pull request #114 (issue #107), the full form, posted on the pull request as a COMMENT review with five inline findings. All five are fixed in this commit; none is left.

## Changes

- **What the flow of the lost answer proves:** the service's relations are asserted before the view's read is let through, as the reread after the unknown outcome refetches them at once while the view's read is still held; the comment, the first commit summary, and the pull request text no longer say that the view's read brings them.
- **The guard of that flow:** it watches the service's and Client's nodes as the other flows do and asserts at the end that no read moved the service and that the only move of Client by a read is the one back to what is stored.
- **Which read attempts fail:** the comment and the first commit summary say that the two failed reads are the first attempt and the query's own retry, and that the view's own retry a second later is the read that succeeds.
- **The helpers of `arm.spec.ts`:** `insideHandleClaim` (now with the view), `fromHandleClaim` (now with the model), `dragTo`, and `HANDLE_CLAIM` move to `tests/gui/support.ts` and are imported by both files; the copies in the two spec files are gone, and the drag's eight steps are the same in both.
- **The error envelope in `Holds`:** one `answer(route, status, code, message)` serves the refusal, the lost write, and the failed reads.

## Archi sources

None.

## Validation

On the `webarchi-smoke` stack, rebuilt from clean in one stack session (`pnpm stack:session`) and taken down afterwards, with HealthyData `main` `5cd8efb` (`pnpm healthydata:check`):

- `pnpm test:gui`: 120 of 120, the three flows of `arm.spec.ts` with the shared helpers and the eight of `quick-edits.spec.ts` among them.
- `pnpm lint`, `pnpm format:check`, and the typecheck of `tests/gui` pass.
- `pnpm smoke:integration` was not run again: the integration smoke suite does not use the GUI tests' files, and it passed on the commit before (138 of 138).

## Limitations and follow-up

- None beyond those of the first commit summary.

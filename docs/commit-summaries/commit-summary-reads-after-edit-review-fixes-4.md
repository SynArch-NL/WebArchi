# Commit summary: the external review's third finding on the reads after an edit

## Scope

The third external review of pull request #117 (issue #71) had one finding, P2, on `apps/web/src/editing/EditingContext.tsx`; fixed in this commit, not refuted.

## Changes

- **A read of the model or of the list of models under way when an answer arrives is started again:** such a read began before the write and would bring the state before it over the last change that the answer put in the cache, and a narrowed edit such as a move reads neither again. `takeLastChange` cancels a read of those two queries that is fetching and starts it again, as `readAgain` does for a stale read, so that whoever waits for it gets the state after the write. A test makes a slow read of the model begin just before a move and checks that the last change shown is the move's.

## Archi sources

None.

## Validation

- The web's editing tests (14) pass; `pnpm lint` passes. `pnpm typecheck` failed in CI on the test harness (the view's name, typed as unknown in the view's content, rendered as a child), which a local run of the web's own `tsc` had not covered; the commit after this one guards it, and the whole `pnpm typecheck` passes. The suites of the stack ran on the commit of the first review fixes and run again in CI on this head.

## Limitations and follow-up

- None beyond those of the first commit summary.

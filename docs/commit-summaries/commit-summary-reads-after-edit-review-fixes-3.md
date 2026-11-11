# Commit summary: the external review's second finding on the reads after an edit

## Scope

The second external review of pull request #117 (issue #71) had one finding, P2, on the table of `packages/editing/src/reads-of.ts`; fixed in this commit, not refuted.

## Changes

- **A change of a view's viewpoint reads the tree too:** a folder's label expression can show the viewpoint of its views (`${viewpoint}`), which the tree, its folders, the search, and the folder's label preview render; `setViewpoint` reads everything but the images instead of the view alone. A test covers it.

## Archi sources

None.

## Validation

- The editing package's tests (121) pass; `pnpm typecheck` and `pnpm lint` pass. The suites of the stack ran on the commit before the table's widening (`commit-summary-reads-after-edit-review-fixes.md`) and run again in CI on this head.

## Limitations and follow-up

- None beyond those of the first commit summary.

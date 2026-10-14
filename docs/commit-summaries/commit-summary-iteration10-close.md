# Commit summary: iteration 10, close

## Scope

Workset 13 of iteration 10, on the branch `iteration10`: the close of the iteration. The result goes into the development plan, the full suites run on a clean smoke stack, and the branch goes to `main` through a pull request with a review.

## Main changes

**`docs/development-plan.md`:** the result of iteration 10:

- what was delivered, per workset: the contracts the GUI missed, the editing foundation, the model tree, the properties, and the model library;
- the acceptance: the Playwright flows of every GUI slice, the flow of create → rename → move → undo → redo → delete, the two browser sessions, the visual check, and the mutation budget of a rename;
- the findings that the refinement did not foresee: the first edit of a new model, two edits in a row, reads under way, the moved concept shown twice, the statistics that the schema service cleared, the kitchen sinks that the GUI runs left, and renaming before creating.

**`docs/todo.md`:** workset 13 in review, and the next step: the review, its fixes, and the merge by the user.

## Validation

On a smoke stack rebuilt from clean (`pnpm stack:test:down` and `pnpm stack:test:up`):

- **HealthyData:** `main` `119a9b2` in both stacks (`pnpm healthydata:check`).
- **Integration smoke:** 73 of 73 steps.
- **Generation, typecheck, lint, formatting, and architecture:** passed.
- **Unit tests:** 1268 tests in 111 files with two workers; performance tests 6 of 6.
- **GUI tests:** 37 of 37 (5.0 minutes), the acceptance flows included; no 503 answer from the app-api during the run, and the stack held the demo model only afterwards.
- **Preview:** not updated for this workset, which changes documentation only; it runs the web app and the schema service of workset 12.

## Known limitations and follow-up

- HealthyData's schema clears the statistics of the value columns on every run of its `ALTER COLUMN ... TYPE` statements; the stacks run `ANALYZE` after it. Whether HealthyData should alter a column only when its type differs is for the user to decide (done in HealthyData pull request #30; corrected after the fact: this summary first said that the schema rewrote `dtString`).
- The follow-up of the worksets is in their commit summaries: the Properties Manager (iteration 15), the properties of diagram components without a concept (iteration 11), Set Concept Type, the drill-down, and dropping files on the tree (backlog).

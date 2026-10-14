# Commit summary: iteration 11, close

## Scope

Workset 14 of iteration 11, on the branch `iteration11`: the close of the iteration. The result goes into the development plan, the full suites run on a clean smoke stack, and the branch goes to `main` through a pull request with the review of AGENTS.md.

## Main changes

**`docs/development-plan.md`:** the result of iteration 11:

- what was delivered, per workset: the components as targets with versions, the view operations with their inverses, the editable view, moving and resizing, nesting, the palette, dragging from the tree, deleting, order and position, direct editing, and the CI change;
- the acceptance: the Playwright flows per interaction and the editing flow of a view with the export checked, the conflict of two sessions on one object of a view, the mutation budget with the view operations, and the visual checks;
- the findings that the refinement did not foresee: the gaps in the stored places of a container's children, a resized figure drawn at its old size, Rename from the menu closed by the menu's focus, the virtualised tree in the flows, and the faster import of the large model;
- the deviations from Archi recorded in the commit summaries.

**`docs/todo.md`:** workset 14 in review, and the next step: the review, its fixes, and the merge by the user.

## Validation

On a smoke stack rebuilt from clean (`pnpm stack:test:down` and `pnpm stack:test:up`):

- **HealthyData:** `main` `a7c0f3a` in both stacks (`pnpm healthydata:check`).
- **Integration smoke:** 75 of 75 steps (`pnpm smoke:integration`), the view operations and their round trips among them; the dataset conforms to the shapes after the edits and after the deletes, and the stack held no model of the suite afterwards.
- **Generation, typecheck, lint, formatting, and architecture:** passed in the full check of workset 11; no code changed since.
- **Unit tests:** 1361 tests in 116 files with the performance tests 6 of 6, in the full check of workset 11.
- **GUI tests:** 48 of 48 (5.7 minutes, `pnpm test:gui`), the acceptance flows of iterations 10 and 11 included, on the stack of the smoke run.
- **Preview:** not updated for this workset, which changes documentation only; it runs the web app and the app-api of workset 11.

## Known limitations and follow-up

- The follow-up of the worksets is in their commit summaries: the ARM question on nesting, the Connection tool, the Magic Connector, and bendpoints (iteration 12); the editor's font and the figure's font, and the default figure type per class (iteration 13); Cut, Copy, Paste, and Select Objects of Same Type in a view (iteration 14); locking (iteration 19); the Legend tool (backlog).
- The backlog keeps the import of the large model near the app-api's write timeout and the branch protection that requires the CI jobs.

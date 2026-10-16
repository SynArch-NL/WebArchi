# Commit summary: iteration 14, close

## Scope

Workset 10 closes iteration 14 (copy, paste, generate view, and find; phase C, milestone M2):

- the result of the iteration in the development plan;
- the final validation on a clean smoke stack with HealthyData at the current `main`;
- `docs/todo.md` brought to the state of the pull request.

It changes documentation only.

## Main changes

- **`docs/development-plan.md`:** the result of iteration 14, with:
  - what was delivered per workset;
  - how the acceptance is met: Archi's test cases, a paste into another model, generated views without overlap on Archisurance and the large model, the Playwright flow of every feature with the export checked, the conflict of two sessions on a Replace All, the mutation budget, and the golden images;
  - the findings that the refinement did not foresee;
  - the deviations from Archi;
  - what waits for the user.
- **`docs/todo.md`:**
  - every workset of iteration 14 done;
  - the pull request as the next step, with the review and the merge, which waits for the user.

## Validation

All runs are on a smoke stack made clean (`pnpm stack:test:down`, `pnpm stack:test:up`), with HealthyData `main` `a7c0f3a`, which `pnpm healthydata:check` confirmed as `origin/main`.

- **Smoke tests:** `pnpm smoke:integration` passed 82 of 82 steps, among them the snapshot read and the paste, the generated view, the find read of the demo model and the kitchen sink, the round trip, and the dataset's conformance to the shapes after the imports, the edits, and the deletes.
- **GUI:** the full GUI suite passed, 89 of 89 flows in 19.8 minutes, among them the flows of `clipboard.spec.ts`, `generate-view.spec.ts`, `find-replace.spec.ts`, `select-actions.spec.ts`, and `quick-add.spec.ts`, the acceptance flows with the conflict of two sessions on a Replace All, and the visual checks in both themes and on a phone.
- **Pixel comparison:** `pnpm compare:archi` passed for all 38 views of the four reference models at workset 9, each within the tolerance of 10%, with the shares of iteration 13.
- **Checks:** `pnpm check` passed in full at workset 9: `pnpm test` (1854 tests in 154 files), `pnpm test:performance` (6 tests), and the generators, typecheck, lint, format, and dependency rules. This workset changes documentation only.
- **Measurements:** see `docs/measurements/iteration14-mutations.md` (worksets 3, 5, and 9).
- **Preview:** rolled out with `pnpm stack:preview:update` after workset 9, its data and the install profile `demo` kept.

## Known limitations and follow-up

- **The preferences dialog** (backlog): Paste Special's preference, Quick Add's "hide by viewpoint", and the other preferences of earlier iterations.
- **Find/Replace... and the other actions of Archi's Edit menu** wait for a menu bar; they are in the context menus now.
- **A paste of a whole view** stays over the mutation budget, as the duplicate of a view does (the backlog item on writes that add many triples).
- **An image of legends from Archi 5.10** still waits for the user (`docs/todo.md`).

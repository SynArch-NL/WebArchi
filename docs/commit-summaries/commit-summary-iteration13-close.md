# Commit summary: iteration 13, close

## Scope

Workset 12 closes iteration 13 (formatting and presentation; phase C, milestone M2):

- the result of the iteration in the development plan;
- the final validation on a clean smoke stack with HealthyData at the current `main`;
- `docs/todo.md` brought to the state of the pull request.

It changes documentation only.

## Main changes

- **`docs/development-plan.md`:** the result of iteration 13, with:
  - what was delivered per workset;
  - how the acceptance is met: Archi's test cases, the formatted reference model drawn by Archi and compared with the workbench, the kitchen sink, the Playwright flows with the export checked, the conflict of two sessions on one format, and the mutation budget;
  - the findings that the refinement did not foresee;
  - the deviations from Archi;
  - what waits for the user.
- **`docs/todo.md`:**
  - every workset of iteration 13 done;
  - the pull request as the next step, with the review and the merge, which wait for the user.

## Validation

All runs are on a smoke stack made clean (`pnpm stack:test:down`, `pnpm stack:test:up`), with HealthyData `main` `a7c0f3a`, which `pnpm healthydata:check` confirmed as `origin/main` for both stacks.

- **Smoke tests:** `pnpm smoke:integration` passed 78 of 78 steps, among them the format operations of workset 3 with their inverses, the round trip, and the dataset's conformance to the shapes after the imports, the edits, and the deletes.
- **GUI:** the full GUI suite passed, 75 of 75 flows in 8.5 minutes, among them the nine flows of `formatting.spec.ts`, the acceptance flows with the conflict of two sessions on one format, and the visual checks in both themes and on a phone.
- **Pixel comparison:** `pnpm compare:archi` passed for all 38 views of the four reference models (Archisurance, the kitchen sink, the fan router, and the formatting model), each within the tolerance of 10%, with the shares of workset 11.
- **Checks:** `pnpm check` passed in full at workset 11: `pnpm test` (1680 tests in 140 files), `pnpm test:performance` (6 tests), and the generators, typecheck, lint, format, and dependency rules. This workset changes documentation only.
- **Measurements:** see `docs/measurements/iteration13-mutations.md` (worksets 3 and 11) and `docs/measurements/iteration08-archi-images.md` (workset 11).
- **Preview:** rolled out with `pnpm stack:preview:update` after workset 11, its data kept.

## Known limitations and follow-up

- **An image of legends from Archi 5.10** would let the comparison cover legends and label offsets, which Archi 5.5 does not draw (`docs/todo.md`, "Waiting for the user").
- **The preferences dialog** (backlog): a legend's custom labels and the defaults of new legends; the default font, gradient, size, and text alignment and position of new objects; the word wrap of figures; and Archi's connection preferences.
- **The formatting actions of Archi's Edit menu** wait for a menu bar.
- **Uploading an image** comes with iteration 15.

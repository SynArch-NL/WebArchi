# Commit summary: iteration 15, close

## Scope

Workset 10 closes iteration 15 (specializations, the Properties Manager, and images; phase D, milestone M3):

- the result of the iteration in the development plan;
- the final validation on a clean smoke stack with HealthyData at the current `main`;
- `docs/todo.md` brought to the state of the pull request.

It changes documentation only.

## Main changes

- **`docs/development-plan.md`:** the result of iteration 15, with:
  - what was delivered per workset;
  - how the acceptance is met: Archi's test cases, the archive round trip of uploaded images, specializations with images, and changed property keys, the Playwright flow of every manager and of the upload with the export checked, the conflict of two sessions in the Specializations Manager, the mutation budget, and the golden images;
  - the findings that the refinement did not foresee;
  - the deviations from Archi;
  - what waits for the user.
- **`docs/todo.md`:**
  - every workset of iteration 15 done;
  - the pull request as the next step, with the review and the merge, which waits for the user.

## Validation

All runs are on a smoke stack made clean (`pnpm stack:test:down`, `pnpm stack:test:up`), with HealthyData `main` `a7c0f3a`, which `pnpm healthydata:check` confirmed as `origin/main`.

- **Smoke tests:** `pnpm smoke:integration` passed 89 of 89 steps, among them the reads of the specializations and the property keys of the demo model, the steps of the property keys, the specializations, and the images with their inverses, the export of an SVG image through Archi's checker, and the dataset's conformance to the shapes after the imports, the edits, and the deletes.
- **GUI:** the full GUI suite passed, 93 of 93 flows in 24.9 minutes, with the Chromium of Playwright's cache (`WEBARCHI_CHROMIUM`), among them the flows of `images.spec.ts`, `specializations.spec.ts`, and `properties-manager.spec.ts`, the acceptance flows with the conflict of two sessions in the Specializations Manager, and the visual checks in both themes and on a phone.
- **Pixel comparison:** `pnpm compare:archi` passed for all 38 views of the four reference models at workset 9, each within the tolerance of 10%, with the shares of iteration 14.
- **Checks:** `pnpm check` passed in full at workset 9: `pnpm test` (1947 tests in 162 files), `pnpm test:performance` (6 tests), and the generators, typecheck, lint, format, and dependency rules. This workset changes documentation only.
- **Measurements:** see `docs/measurements/iteration15-mutations.md` (workset 9).
- **Preview:** rolled out with `pnpm stack:preview:update` after workset 9, its data and the install profile `demo` kept.

## Known limitations and follow-up

- **Two edits over the mutation budget** wait for the user (`docs/todo.md`): an image of 2 MiB (1.9 to 2.1 s) and the change of a key of 1,688 properties (10 to 12 s); making them faster would need a change in HealthyData (the backlog item on writes that add many triples).
- **Archi's preferences of specializations** and the other preferences of earlier iterations wait for the preferences dialog (backlog).
- **The Properties Manager and the Specializations Manager** are in the model tree's menu; they move to a Tools menu once WebArchi has a menu bar.
- **An image of legends from Archi 5.10** still waits for the user (`docs/todo.md`).

# Commit summary: iteration 15, Codex review fixes

## Scope

The fixes of the Codex review of pull request [#19](https://github.com/SynArch-NL/WebArchi/pull/19) (iteration 15, specializations, the Properties Manager, and images), posted at `31eb9ad` as a comment review on GitHub with three P2 findings, in addition to the Claude review (`commit-summary-iteration15-review-fixes.md`). All three were checked in the code and are fixed here, each with a regression test that fails without its fix. The cause of the second finding reaches further than the review names: `setProfile` had it too, and any inverse that the contract does not take was stored before the answer failed. Both are fixed with it.

## Fixed

- **1. [P2] A path that a dry run told could be stale at the commit** (`apps/app-api/src/models/operations.ts`, `buildCompound`). When another session stored the same bytes between the dry run and the edit, the compound's `addImage` changed nothing and answered the other path, while the next operation still named the path asked for, so the whole edit was 404 and the Specializations Manager lost its changes. In a compound, an operation after such an `addImage` that names the path asked for (`setFormat`, `createProfile`, `setProfile`) now takes the path that the model holds. This covers Set Image of the Image tab and the Specializations Manager alike. ADR-0007 says so. Test: `apps/app-api/test/image-operations.test.ts`, the same bytes stored between the dry run and a compound of a Set Image and a new specialization with the image.
- **2. [P2] An imported specialization could not always be put back** (`operations.ts`, `operations-contract.ts`).
  - The import and Archi's checker take a specialization with a blank name, without a concept type, or with a name that another of its type has; the inverse of its delete was a plain `createProfile`, which refuses all three (400 `InvalidName`, or for one without a type an answer that broke after the delete was stored: 500, and no undo).
  - `createProfile` and `setProfile` have a new `restore`, which the inverses of `deleteProfile` and `setProfile` set: the specialization goes back as it was stored, without the checks of its name, its concept type, its image's type, and the classes of its concepts. Its version and its concepts' versions are still expected.
  - A concept type of `''` means none, as the reads answer it; only a restore takes it. A `setProfile` of a specialization without a concept type no longer stores an empty one.
  - Test: `apps/app-api/test/profile-operations.test.ts`, three imported specializations (a blank name, no concept type, a name shared without case), each deleted and changed and undone, with the export byte for byte as before; a new specialization without a type or with a blank name is still refused.
- **The same cause in every operation: no edit is stored without an undo** (`operations.ts`, `operations-contract.ts`). An operation now checks its inverse against the operations contract (`isOperation`, TypeBox's compiled check) before it writes anything, and after a rebuild of a retry; an inverse that does not fit, because a stored value is beyond what the contract takes, is 500 `StoredModelInvalid` and changes nothing. ADR-0014 says so. Test: `profile-operations.test.ts`, the delete of an imported specialization whose concept type is longer than the contract takes is refused and leaves it.
- **3. [P2] OK did not wait for the image chosen** (`apps/web/src/workbench/SpecializationsManager.tsx`). The manager counts the images chosen whose file is still read or whose path a dry run still tells, and OK is disabled until they are done, so that a slow answer no longer drops the image from the edit. Test: `apps/web/test/specializationsManager.test.tsx`, the dry run held until OK has been tried, then the edit with the image.

## Also in this commit

- **A specialization without a concept type** shows an empty Restricted To in the Specializations Manager, rather than the first type of the list. Test: `specializationsManager.test.tsx`.
- **The OpenAPI document and the client** are generated again (`restore` on `createProfile` and `setProfile`, a concept type that may be empty).
- **Documents:** ADR-0007 (a compound takes the path that the model holds), ADR-0014 (inverses restore, and are checked before a write), `docs/todo.md`.

## Validation

- **Regression tests:** each new test was run against the code before these fixes and failed there (the three of the app-api and the two of the manager), and passes with them.
- **`pnpm check`:** passed in full: the generators (with the OpenAPI document and the client), typecheck, lint, format, dependency rules, `pnpm test` (1965 tests in 162 files), and `pnpm test:performance` (6 tests).
- **Smoke tests:** `pnpm smoke:integration` on a clean `webarchi-smoke` with these fixes passed 89 of 89 steps; every operation of the smoke now checks its inverse against the contract before it writes, against HealthyData.
- **GUI:** on that stack, the flows that these fixes touch passed, 22 of 22 in 5.0 minutes: `specializations.spec.ts`, `images.spec.ts`, `properties-manager.spec.ts`, `acceptance.spec.ts`, and `formatting.spec.ts`, with the Chromium of Playwright's cache (`WEBARCHI_CHROMIUM`). The full suite passed at the Claude review fixes (93 of 93); these fixes touch no other flow.
- **Not run:** `pnpm compare:archi`, as nothing in the drawing changed (38 of 38 at the Claude review fixes).
- **Preview:** updated with `pnpm stack:preview:update`, with the install profile `demo` and the imported models kept.
- **HealthyData:** `main` `a7c0f3a`, confirmed by `pnpm healthydata:check`.

## Known limitations and follow-up

- **A restore takes what the client sends,** as `addImage` with `restore` does: a client can create a specialization with a blank or shared name through it, which the Specializations Manager does not offer. Archi's checker accepts such a model.
- **The merge of pull request #19** is the user's, with green CI.

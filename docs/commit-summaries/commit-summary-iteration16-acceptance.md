# Commit summary: iteration 16, the acceptance

## Scope

Workset 7 of iteration 16 (the validator): the acceptance of the iteration against the criteria of its refinement, with the full smoke and GUI suites on a clean smoke stack.

## Acceptance

- **The translated hammer tests pass:** the 16 concrete test classes of `com.archimatetool.hammer.tests`:
  - `ValidatorTests` in `packages/archimate-io/test/validator.test.ts` (Archisurance: 120 elements, 176 relationships, 17 views, and categories);
  - `InvalidRelationsCheckerTests`, `JunctionsCheckerTests`, `UnusedElementsCheckerTests`, `UnusedRelationsCheckerTests`, `EmptyViewsCheckerTests`, `NestedElementsCheckerTests`, `DuplicateElementCheckerTests`, and `ViewpointCheckerTests` in `packages/core/test/validator.test.ts`, with the adapter cases of `AbstractIssueTypeTests`;
  - `ErrorTypeTests`, `WarningTypeTests`, `AdviceTypeTests`, and `OKTypeTests` (on `AbstractIssueTypeTests`: the name, description, explanation, and the hint's title and content) and `ErrorsCategoryTests`, `WarningsCategoryTests`, and `AdviceCategoryTests` (on `AbstractIssueCategoryTests`: the names) in `apps/web/test/validator.test.tsx`, where WebArchi holds the texts. The images of the types and categories are Archi's, generated (`apps/web/public/icons/hammer/`). `AllTests` is the suite and has no cases of its own.
- **The budgets:** the checks take 0.3 s of 2 s on the large model (`packages/core/test/validator.performance.ts`); the validation of Archisurance takes 0.20 to 0.50 s of 1 s, and of a model at the capacity budget 4.2 to 5.2 s of 10 s ([measurements/iteration16-validation.md](../measurements/iteration16-validation.md)).
- **The Playwright flows:** `validator.spec.ts` (the panel from the tree's menu, the hint, the reveal of a concept, a view, and a component, Ctrl+Shift+8; the rules to check, kept after a reload, and Restore Defaults) and `import-results.spec.ts` (Error in model, and the warnings of an accepted import), each with the export through Archi's checker.
- **The acceptance test** (`apps/app-api/test/acceptance-iteration16.test.ts`): a file with an issue of every check and a warning of every kind (a later model version, an unknown feature, a value that cannot be read, a missing image) imports with its four warnings; its validation answers the issues of all eight checks in Archi's order, equal to the checks on the file; deleting the illegal assignment removes its two issues and answers the delete as the last change, and its undo gives them back; a file that the model checker refuses answers its model's name.
- **Archisurance, for the comparison with Archi 5.5's Validator:** 72 issues: 8 Possible duplicate (the warnings: phone twice, LAN twice, Unix Server twice, Firewall twice) and 64 Visual Nesting (advice); no errors, unused concepts, empty views, or concepts out of their viewpoint. Archi has no command line for its Validator; the comparison by hand is offered to the user (`docs/todo.md`).

## Main changes

- `apps/app-api/test/acceptance-iteration16.test.ts`.
- `docs/todo.md`: the acceptance and the comparison with Archi 5.5 among what waits for the user.

## Validation

- **`pnpm check`:** passed: 2028 tests in 167 files and the 7 performance budgets.
- **Smoke tests:** `pnpm smoke:integration` on a clean smoke stack: 91 of 91 steps passed, with the validation of the demo model and the kitchen sink.
- **GUI tests:** `pnpm test:gui` on a clean smoke stack: 96 of 96 tests passed in 14.8 minutes.
- **Golden images:** `pnpm compare:archi` runs only on Windows with Archi 5.5 and was not run on this Linux machine; the iteration does not change the drawing of views, and the GUI suite's view tests passed.
- **HealthyData:** `main` `a7c0f3a`; `pnpm healthydata:check` passed before the smoke run.

## Known limitations and follow-up

- The counts of Archisurance wait for the user's comparison with Archi 5.5's Validator.

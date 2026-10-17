# Commit summary: iteration 16, review fixes

## Scope

The fixes of the Claude review of pull request #20 (`main...iteration16`, the code-review skill, effort high), posted on GitHub as a comment review with nine inline findings. Six are fixed; three stay as they are, with the reason below.

## Fixed

| # | Finding | Fix |
| --- | --- | --- |
| 1 | Reopening a closed Validator with Ctrl+Shift+8 showed the cached result without validating, although Archi's view validates when it is created. | Ctrl+Shift+8 validates again when the Validator is closed, and brings an open one to the front with its results (`Workbench.tsx`); the Playwright flow closes the panel, deletes the empty view through the app-api, and finds its issue gone after Ctrl+Shift+8. |
| 2 | `validate` ran the read of the model and the load of the rules at once, so an unknown model could answer `503 MetamodelUnavailable` instead of `404 ModelNotFound`. | The model is read first, then the rules (`catalog.ts`); `validation.test.ts` asks for an unknown model while the rules are not loaded and gets `404`. |
| 5 | Issue rows were keyed by their index, so for one render a selection pointed at another issue of a new result. | The key of a row is its check and its object's ID, which an issue has once (`validation.ts`). |
| 6 | The validation parsed the model's last change with a copy of the reader's code and type. | One `lastChangeFrom` in `apps/app-api/src/models/last-change.ts`, which the reader and the catalog use, with the contract's `LastChange` type. |
| 7 | The web redefined the levels and the grouping of `issueCategories`, which no production code used. | `categoryRows` groups with core's `issueCategories`, so the levels and their order are core's. |
| 8 | Visual Nesting looked up a parent's element, drawn connections, and relationships again for every child. | They are computed once per parent (`NestingParent` in `validator.ts`); the issues are the same, as the tests of Archi's checker and the counts of Archisurance show. |

## Not fixed

| # | Finding | Reason |
| --- | --- | --- |
| 3 | The last change of a validation may be newer than the issues when two writes come during the read of a large model. | The read is the export's, which repeats once when the model's own triples changed, as every read of ADR-0011 does; the case needs two writes within the few seconds of one read, and the next Validate shows the current state. A third attempt for every read is not in proportion to it. |
| 4 | The viewpoint check uses core's generated viewpoints, not the installed ones. | The editor does the same: it checks the installed viewpoint IDs for existence only (`UnknownViewpoint`), and decides what a viewpoint allows with core's `getViewpoint` and `isAllowedConcept`, which the palette and the view use too. Both come from Archi's `viewpoints.xml` through the same generator, so the validator agrees with the editor. |
| 9 | The `select` of a view takes a component's ID as well as a concept's, and a hidden connection given by its own ID would be selected. | Archi IDs are unique within a model, so the two cannot be confused; the validator reveals ArchiMate objects only, never connections, as Archi's checks name no connection. A second field would add a parameter that every opening of a view carries without a case that needs it. |

## Validation

- **`pnpm check`:** passed: 2028 tests in 167 files and the 7 performance budgets. A first run failed once on the wait of `views.test.tsx` for the properties of the view after a right click on its background, which its comment names as slower under the load of the full check (5 s); it passed alone three times and in the next full run, and this workset does not touch that flow.
- **GUI:** `validator.spec.ts` and `import-results.spec.ts` passed on a rebuilt smoke stack.
- **Smoke tests:** `pnpm smoke:integration` on a clean smoke stack: 91 of 91 steps passed.
- **GUI suite:** `pnpm test:gui` on a clean smoke stack: 96 of 96 tests passed.
- **HealthyData:** `main` `a7c0f3a`.

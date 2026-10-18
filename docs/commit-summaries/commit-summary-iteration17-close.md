# Commit summary: iteration 17, close

## Scope

Workset 14 of iteration 17 (exchange): the close of the iteration. Documentation only.

## Main changes

- **`docs/development-plan.md`:** the result of iteration 17: what was delivered, the acceptance, the findings that the refinement did not foresee (among them the package `packages/exchange`, `libxml2-wasm`, and the own CSV reader and writer), the deviations from Archi, and what waits for the user.
- **`docs/todo.md`:** every workset done; the merge of the pull request, Archi 5.5's reference exports, the licence of The Open Group XSDs, and the import into a model above the import budget wait for the user; the next step.

## Validation

- **`pnpm check`:** passed on the acceptance (workset 13): 2195 tests in 187 files and the 10 performance tests. This workset changes documentation only; `pnpm format:check` and `git diff --check` passed.
- **Smoke and GUI suites:** passed on a clean smoke stack with HealthyData `main` `a7c0f3a`, after the acceptance: 98 of 98 smoke steps and 103 of 103 GUI tests, the golden images among them.
- **Preview:** rolled out with the worksets that changed the app-api, the web, or the semantic assets; current with the branch.

## Known limitations and follow-up

- The review of the pull request follows on GitHub, with its fixes in `commit-summary-iteration17-review-fixes.md`.
- After the merge: the refinement of iteration 18 (visualiser, navigator, and sharing), on a new branch that the user asks for.

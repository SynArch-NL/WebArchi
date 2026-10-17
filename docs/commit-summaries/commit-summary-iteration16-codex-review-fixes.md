# Commit summary: iteration 16, Codex review fixes

## Scope

The fixes of the Codex review of pull request #20 (at `b81a63a`), a comment review with three findings on the Validator panel. All three are fixed, each with a regression test that fails without its fix.

## Fixed

| # | Finding | Fix |
| --- | --- | --- |
| 1 | **[P2] A validation asked for while the first one was under way reused that request.** `invalidateQueries` does not restart a fetch of a query without data, so Validate Model after an edit or a change of the rules could take the answer of the request that began before them. | `requestValidation` uses `readAgain`, which cancels a read under way and starts it again, as the model's reads after an edit do (`validation.ts`). Test: the first answer is held back, a second validation is asked for, and the panel shows the second answer after a second GET. |
| 2 | **[P2] Show Explanation Hint could show another object's hint.** The panel kept its selected issue while the workbench's selection moved on, and the action only brought the Hints panel to the front. | The action selects the issue in the workbench again before it shows the Hints panel, in the toolbar and in the context menu (`ValidatorPanel.tsx`). Test: an issue is selected, then another object, then Show Explanation Hint shows the issue's explanation. |
| 3 | **[P3] An object ID with a quote or a backslash broke the focus of its row.** The row's key, which holds the object's ID, was put into a CSS selector without escaping, so `querySelector` threw. | The row is found by comparing its `data-key`, not through a selector (`ValidatorPanel.tsx`). Test: an issue of an object with the ID `actor"1\\x` is selected with the arrow keys and has the focus. |

## Comparable paths

- **Selectors with values:** the only other selector built from a value is the Quick Add list's, with a numeric index (`QuickAdd.tsx`); the model tree and the views find their items without selectors.
- **Reads asked for again:** the model's reads already go through `readAgain` after an edit (`invalidateModel`); the validation was the only query invalidated without it.
- **A panel's own selection:** only the Validator keeps one apart from the workbench's.

## Validation

- **`pnpm check`:** passed: 2031 tests in 167 files and the 7 performance budgets.
- **GUI:** `validator.spec.ts` and `import-results.spec.ts` passed on a rebuilt smoke stack.
- **The new tests** fail without the fixes (all three) and pass with them.
- **Smoke tests:** not affected: web only, no contract changes.
- **Preview:** rolled out after this commit.
- **HealthyData:** `main` `a7c0f3a`.

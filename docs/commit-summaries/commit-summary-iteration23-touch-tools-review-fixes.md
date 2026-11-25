# Commit summary: the external review of the model's tools in the touch shell (iteration 23, T8)

## Scope

This commit holds the fix for the external review of `dcfda35` on pull request #198 (#176), the merge of `main` with the build fix of #196. The finding was first refuted where possible; it stands and is fixed here.

## Finding and change

1. **Replace in the model read the name from the shown object's label.** For an object whose sheet shows a default name, or a relationship's text, the label is not the stored name that the find searches. Replace could then try to rename an object whose stored name does not match, and find no match where one was meant.

   The touch shell now keeps the stored name of the match that the find showed, and Replace uses it for that object. On another object's sheet, Replace finds on from it, rather than renaming it by its label. The renames still come from the names as they are now (`readCurrent`), as before.

   Test: Replace on the model's sheet, which no find showed, finds the next match and renames nothing (`touchTools.test.tsx`).

## Validation

- `pnpm check` passed: 3106 unit tests, with 1 skipped.
- The tools' GUI flows (`touch-shell-tools.spec.ts`) ran on the smoke stack with HealthyData at `origin/main` `b0ec028`: 9 of 9 passed in the three touch projects.
- CI's run on `dcfda35` failed in one classic unit test, `views.test.tsx` "opens the menu of the selection…". It waits for the view's properties under load, and passes here three times out of three. This commit does not touch it.

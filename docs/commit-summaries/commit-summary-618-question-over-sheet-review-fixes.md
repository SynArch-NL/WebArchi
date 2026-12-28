# Commit summary: the review fixes of a question over a sheet (#618)

The own review of [the change](commit-summary-618-question-over-sheet.md) had one finding (P2), not refuted, fixed here.

## Finding

**The menu of an object that stays under ARM's question became the menu of the new object once the question was answered.** The new object is selected as the view shows it, and the menu went by the selection alone. Nothing on the screen said so, and Delete from View in it then took the new object away. Now a menu of what is selected keeps to what it opened for (`apps/web/src/touch/TouchView.tsx`), and closes once none of that is selected any more. That covers the menu whose object the answer deletes too, for which the rule came, and the same change of a menu behind a slow create that asks nothing, which `main` has as well.

A menu of several objects of which some are left stays, for those.

## Tests

`apps/web/test/touchMenus.test.tsx`: the menu of an object closes as a pasted one is selected in its place. It fails with the rule from before, which closed a menu only when nothing was left of the selection. The held paste is a helper now that two tests share.

## Validation

- The tests of the touch shell and of the question over a sheet, 14 files with 229 tests, pass; so do the types, the lint rules, and `pnpm docs:check`. The full check ran on the change itself, and runs again in the pull request's CI, as the smoke and the GUI suite do.

## Archi

Nothing ported.

## Known limitations and follow-up

Those of the first summary.

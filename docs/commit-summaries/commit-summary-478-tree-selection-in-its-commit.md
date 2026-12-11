# Commit summary: the tree hands its selection to the workbench in the commit that shows it (#478)

## Scope

Issue #478: the web test "opens the menu of the selection with Archi's items, and Select in Model Tree shows the concept" (`apps/web/test/views.test.tsx`) failed once in CI. After Select in Model Tree, a right click on the view's background was expected to select the view, and the Properties heading stayed `Client (Business Actor)` for the whole wait.

## Cause

The model tree, and the filtered tree, hand their selection to the workbench in `useSelection` (`apps/web/src/workbench/tree/TreeRows.tsx`). That ran as a passive effect (`useEffect`), which React runs in a later task than the commit that shows the rows selected. Between the two, the tree's row shows the concept selected while the workbench still has the view's selection, and an input handled then is lost:

1. Select in Model Tree reads the concept's place and reveals it; the tree reads the folders, and the commit that shows the row `Client` selected also schedules the hand-off.
2. A right click on the view's background arrives in between. The view's editor clears its engine's selection and selects the view in the workbench.
3. React runs the pending hand-off before it renders that update, and the tree's selection of `Client` is queued after the view's: the workbench ends with `Client`, and the view's engine, whose selection is already empty, gives no other change. A later right click on the background changes nothing either.

The test waited for the row's `aria-selected`, which the commit shows, and right-clicked at once; usually the scheduler's task ran first, but on a busy runner it did not. The same order can happen in a browser: an input event that the browser handles between the commit and React's task for the passive effects, for example while React yields during a long render, has its selection taken back. So the product, not only the test, loses the later selection.

## Changes

- **`apps/web/src/workbench/tree/TreeRows.tsx`:** `useSelection` hands the selection over in a layout effect, in the commit that shows the rows selected and before the browser takes any input. Its comment says why. The data that the hand-off waits for, and the serial that makes it run once per selection, are unchanged.
- **`apps/web/test/views.test.tsx`:** the test forces the order that failed: its right click on the background comes inside the `waitFor` callback, at the first moment that the tree shows `Client` selected, before React's later task can run. It then expects the view's menu and the heading `Layered View`, as before.

The comparable places:

- The Validator's reveal of an object in the model tree (`ValidatorPanel.tsx`) goes through `useRevealInTree` and the tree's `useReveal`, and so through `useSelection`: fixed by the same change. Its reveal of a component of a view selects in the view's engine and hands a selection over in the same effect, which draws nothing before it runs; that is not the same defect.
- The filtered tree (`FilteredTree.tsx`) uses `useSelection` too: fixed by the same change.
- The touch shell has no model tree and no hand-off of a tree's selection. Its Show in Model (`Browse.tsx`) marks rows in the render that shows them, and a move by the user during its reads wins (`moved`); its Validator sheet (`ValidatorSheet.tsx`) shows the object or the view from its own handler, after its read, with no hand-off in a later effect. Neither has this defect.
- `useReveal` in `TreeRows.tsx` stays a passive effect: until it runs, the tree shows nothing new, so no input sees a selection that the workbench does not have.

## Validation

- The forced test fails before the fix (the tree's hand-off in `useEffect`), 5 of 5 runs, with the CI's failure: `expected 'Client (Business Actor)' to be 'Layered View'`, after the 20 s wait.
- With the fix it passed 30 of 30 runs alone and 20 of 20 runs with every processor busy.
- A probe before the fix: delaying the hand-off by 300 ms passed the original test, as its selection then came after the test had seen the view's; forcing the right click into the window between the commit and the effect is what reproduces the failure.
- The web's unit tests passed: 78 files, 871 tests.
- `pnpm check` passed: 380 test files, 5,570 tests passed and 2 skipped, and a second run of 7 files with 31 tests passed.
- The smoke suite passed 169 of 169 steps on a fresh smoke stack, with HealthyData at `origin/main` (7befee5).
- The GUI specs of the tree's selection passed, 18 of 18: `selection`, `tree`, `select-actions`, `validator`, `properties`, and `search`.

## Known limitations

- The forced order depends on the test's `waitFor` seeing the commit before React's task for the passive effects, which is how happy-dom and React behave today. If that changes, the test still checks the plain order, which passes.

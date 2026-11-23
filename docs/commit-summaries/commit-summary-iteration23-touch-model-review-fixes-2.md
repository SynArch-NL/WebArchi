# Commit summary: the agent's second review of the touch shell's model without a view (iteration 23, T5)

## Scope

The fixes for the agent's review of the fix commit `302a25d` of pull request #189 (#173), a COMMENT review at medium effort, as those fixes change behaviour (`commit-summary-iteration23-touch-model-review-fixes.md`). Each finding was first refuted where possible. Five findings stand, and all five are fixed here. Three were refuted.

## Findings and changes

1. **A pending Add to Current View could still reach the next view.** The parent cleared the request in an effect that runs after the child's, and the view remounts per view. The request now holds the view it was asked for, and `TouchModel` passes it only to that view.
2. **The delete's `after` closed whatever sheet showed.** A delete now closes the sheet of the deleted object only when that sheet still shows (`onGone`).
3. **An undone copy or create kept its sheet.** The sheet now closes when the read of its object answers that it is not in the model (404): an undo of its creation or of its copy, or a delete by someone else (`useObjectRead` in `ObjectSheet.tsx`, which also gives the title).
4. **Fixes without regression tests.** New tests for overlapping creates, and for a copy shown in place of its original, closed when undone, and not shown again on a redo.
5. **A top-level folder's match named its class.** Its aside now names the model, where an element's match names its folder.

Refuted, not changed:

- *The map of creates in flight keeps an entry for a refused create.* It holds a few bytes per refused create, and ends with the open model.
- *Move To… is now a modal nested in the sheet's dialog.* Nesting is React Aria's own pattern for a modal over a modal, and the GUI flow with Move To… passed in the three touch projects on `302a25d`.
- *PropertyList gives `useOwners` a new selection on every render.* `useOwners` keys nothing on the array: `useQueries` is keyed by the query keys.

## Tests

New unit tests in `apps/web/test/touchModel.test.tsx`: "opens the sheet of each new object, also when its creates overlap" and "shows a copy in place of its original, closes it when undone, and not again on a redo".

## Validation

- `pnpm check`: green (262 test files, 3,060 tests passed and 1 skipped; the 20 performance tests).
- The smoke stack with HealthyData at `origin/main` `b9b68fa` (`pnpm healthydata:check`): `pnpm smoke:integration` 151 of 151 steps, and `pnpm test:gui` 150 passed and 4 skipped (the switch between the shells and the mouse in the touch shell run on the PC only), `touch-shell-model.spec.ts` in the three touch projects among them.

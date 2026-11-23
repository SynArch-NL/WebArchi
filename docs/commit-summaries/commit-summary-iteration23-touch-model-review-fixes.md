# Commit summary: the agent's review of the touch shell's model without a view (iteration 23, T5)

## Scope

The fixes for the agent's own review of pull request #189 (#173), a COMMENT review at high effort. Each finding was first refuted where possible. Nine findings stand, and all nine are fixed here. One finding was refuted.

## Findings and changes

1. **Open View from a concept's views left the sheet and the search open.** `ConceptDetails` opened a view by the route itself. It now asks `onOpenView`: the touch shell then closes the sheet and the search, and the view's details sheet navigates as before. The sheet's Open View, Add to Current View, and Generate View's new view now close the sheet in `TouchModel` too, in one place.
2. **A late delete question could land on the next object's sheet.** The questions of a delete and of Generate View, and Move To…, lived in the sheet that stays mounted. They now live in its content, keyed by the object shown (`SheetContent` in `ObjectSheet.tsx`). Another object, or the sheet closed, ends them, also while a dry run is still being read.
3. **Folder matches were hidden from the search.** The search route answers a folder whose name matches among its matches. The touch shell's search now lists it, and its sheet opens, as the classic tree shows it.
4. **One shared ref for every create in flight.** The shared `useCreate` now answers the ID of the object it creates. The touch shell keeps what it creates by that ID, so that each stored object opens its own sheet, also when creates overlap.
5. **A redo of Duplicate opened the copy's sheet.** The copy now shows only in place of its original's sheet (`onCopied`). A redo later selects nothing in the touch shell.
6. **A misplaced comment in TouchView.** The comment of a view that left the model is back above its effect.
7. **A pending Add to Current View could outlive its view.** A change of the view now ends the request (`TouchModel`), and a reader's view ends it at once without adding.
8. **Dead branches for several owners in the properties list.** The rows now take one owner, as the touch shell's sheet shows one object, without the checks and the placeholder for several.
9. **The same edit wiring three times.** `useObjectEdits` gives the fields of a concept, a folder, and the model their edits, with a memoised selection.

Refuted: that the touch shell reads the model's top-level folders eagerly only for New Element. The view reads the same query whenever it is open, so no extra request is made then. The "still being read" notice is the one that a create in a view gives (T3). Not changed.

## Tests

New unit tests in `apps/web/test/touchModel.test.tsx`: a view of the concept leaves the sheet and the search; no delete question for an object whose sheet closed before the dry run's answer; a folder found by its name shows its sheet.

## Validation

- `pnpm check`: green (262 test files, 3,058 tests passed and 1 skipped; the 20 performance tests).
- The smoke stack with HealthyData at `origin/main` `b9b68fa` (`pnpm healthydata:check`): `pnpm smoke:integration` 151 of 151 steps, and `pnpm test:gui` 150 passed and 4 skipped (the switch between the shells and the mouse in the touch shell run on the PC only), `touch-shell-model.spec.ts` in the three touch projects among them.

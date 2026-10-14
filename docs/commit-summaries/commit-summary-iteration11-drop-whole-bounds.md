# Commit summary: iteration 11, whole bounds for a drop from the model tree

## Scope

A defect that the user found on the preview, fixed on the branch `iteration11` at the user's request: adding objects by dragging them from the model tree onto a view failed again and again, with the message that Add Elements was not done.

## Cause

The view editor turns the drop point of the window into a point of the model (`pointAt` of the engine). At 100% without a pan that is a whole number of units; after zooming, Fit, or most pans it lies between units, such as 92.33 and 22.5 at 150%. The drop plan (`dropPlan` in `apps/web/src/workbench/views/treeDrop.ts`) put that point into the bounds of the new objects as it was, and the app-api, which stores whole bounds as Archi does, refused them as `400 InvalidObject` ("has no whole bounds"). The preview's log showed the user's failed adds refused within 1 to 4 ms, before anything was read. The tests dropped at 100% on whole pixels only, so they did not see it.

Other paths checked: creating from the palette, moving, resizing, nesting, aligning, matching, default size, and the arrow keys all round their bounds already; the drop from the tree was the only path that sent a point of the window as it was. Archi's `AbstractDNDEditPolicy.getDropLocation` works in draw2d's whole points and does not snap a drop to the grid, so the drop is rounded and not snapped.

## Fix

**`apps/web/src/workbench/views/treeDrop.ts`:** the drop point is rounded to whole units before it is made relative to the container under it.

## Tests

- `apps/web/test/treeDrop.test.ts`: a drop at 92.33 and 22.5 places two objects at whole bounds, 150 apart; a drop between units inside a group is rounded before it is made relative to the group.
- `apps/web/test/views.test.tsx`: a drop on the Layered View zoomed in to 150% sends whole bounds.
- `tests/gui/specs/diagram-editing.spec.ts`: on an imported copy of Archisurance zoomed in to 150%, Customer is dropped from the tree twice at different places, each time added without a message and undone.
- The three unit regressions fail on the code before the fix.
- `tests/gui/specs/acceptance.spec.ts`: the editing flow of a view waits before each gesture until no request has been under way for 300 ms. Its earlier wait, `waitForLoadState('networkidle')`, answers at once after the page has loaded, so it did not wait for the view to be read again after an edit; a read that landed during the next gesture cancelled it (the engine lets a scene from outside win, ADR-0008), and the resize step failed at times, also in the run of this fix. The commit summary of the Claude review fixes, which described the earlier wait as effective, is corrected.

## Validation

- **`pnpm check`:** passed: generation, typecheck, lint, formatting, architecture, 1376 unit tests in 116 files, and the 6 performance budgets.
- **GUI tests:** `diagram-editing.spec.ts` (10 of 10, the new flow included) and `acceptance.spec.ts` (4 of 4, the editing flow 3 of 4 in the first run, then 5 of 5 with the wait above) on the smoke stack rebuilt with the fix (`pnpm stack:test:up`), with the Chromium of Playwright's cache (`WEBARCHI_CHROMIUM`).
- **Visual check:** on the preview, Customer dropped from the tree on the Layered View at 100% and at 150%, with the save intercepted so that the data does not change: the bounds sent are x 504, y 498 and x 92, y 23, where they were x 92.33, y 22.5 at 150% before the fix.
- **Integration smoke:** not run again: no app-api, contract, fixture, or semantic change.
- **Preview:** updated with `pnpm stack:preview:update`, install profile `demo` and its data kept.
- **HealthyData:** `main` `a7c0f3a`.

## Known limitations and follow-up

- A read of the view that arrives during a gesture cancels the gesture, by design (ADR-0008: a scene from outside wins). A user who starts a gesture right after an edit, before the view is read again, can lose it; whether the engine should keep the gesture and take the read afterwards is a decision for later.

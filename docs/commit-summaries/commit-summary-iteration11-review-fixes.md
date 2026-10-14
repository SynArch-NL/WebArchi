# Commit summary: iteration 11, review fixes

## Scope

The findings of the Claude review of pull request [#15](https://github.com/SynArch-NL/WebArchi/pull/15) (iteration 11, basic diagram editing), fixed on the branch `iteration11` as AGENTS.md asks. The review was posted as a comment review with one inline comment per finding; every finding is fixed here, none is left.

## Findings and fixes

1. **Every pan or zoom re-rendered the whole view editor** (`apps/web/src/workbench/views/ViewEditor.tsx`): the viewport tick that keeps the label editor over its label fired on every viewport event. It now fires only while a label is under edit (`editingLabel`, set with the edit and cleared with its commit or cancel).
2. **Delete from View (keep children) with nested selected containers deleted grandchildren:** the children of a selected container moved to its direct parent, also when that parent was a selected container that the same compound deleted. The children now move to the nearest container above that the delete does not take, as Archi's `DeleteContainerAction` ends up after handling the containers one after the other; their bounds are relative to that container.
3. **The pending direct edit of a new object was cleared by any read in between** (the mount effect): the flag is now cleared only together with the pending selection it belongs to.
4. **The click-count check on `pointerup` was a no-op** (`packages/diagram/src/dom.ts`): pointer events carry no click count, so the condition always held. The check is gone, the comment says what happens (the second click of a double click asks for the edit as well, and the double click once more; the editor keeps the edit it has), and the commit summary of workset 11 no longer claims the check (`commit-summary-iteration11-direct-edit.md`, corrected as factually incorrect).
5. **`componentIn` was defined twice** (`PropertiesTab.tsx` and `ViewEditor.tsx`): one shared helper, `apps/web/src/workbench/componentIn.ts`.

## Tests

- `apps/web/test/views.test.tsx`: the group "Business processes and internal actors / roles" and Handle Claim inside it, both selected, Delete from View (keep children): every child of both goes to the view, Register at its place on the canvas, and both containers are deleted (finding 2).
- The other findings change no behaviour that a test observes (1, 3, 5) or that the existing tests did not already cover (4: the engine's tests of the click on a label and the double click pass unchanged).
- `tests/gui/specs/acceptance.spec.ts`: the editing flow of a view was meant to wait for the network to settle after each edit before the next gesture, since the view is read again after an edit and a read that lands during a gesture cancels it (ADR-0008); the wait it used, `waitForLoadState('networkidle')`, answers at once after the page has loaded, so it did not wait (corrected in `commit-summary-iteration11-drop-whole-bounds.md`); and the new element is placed well left of the palette, so that its resize stays within the canvas. The flow failed once in three runs on the rebuilt stack before this; after it, three of three.

## Validation

- **`pnpm check`:** passed: generation, typecheck, lint, formatting, architecture, 1362 unit tests in 116 files, and the 6 performance budgets.
- **GUI tests:** `diagram-editing.spec.ts` (8 of 8) and `acceptance.spec.ts` (4 of 4) on the smoke stack rebuilt with these fixes (`pnpm stack:test:up`), with the Chromium of Playwright's cache (`WEBARCHI_CHROMIUM`); the editing flow of a view three more times after its stabilisation (3 of 3).
- **Integration smoke:** not run again: no app-api, contract, fixture, or semantic change.
- **Preview:** updated with `pnpm stack:preview:update`, install profile `demo` and its data kept.
- **HealthyData:** `main` `a7c0f3a`.

## Known limitations and follow-up

- None beyond the follow-up of the worksets.

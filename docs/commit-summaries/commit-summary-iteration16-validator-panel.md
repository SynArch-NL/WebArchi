# Commit summary: iteration 16, the Validator panel

## Scope

Workset 4 of iteration 16 (the validator): the Validator panel of the workbench on the validation read of workset 3, "Validate Model" in the model tree's menu, Ctrl+Shift+8, Archi's validator icons, and a view that selects a component by its ID. The rules to check follow in workset 5; the panel asks for all eight until then.

## GUI slice (development agreements §11)

1. **Screen intent:** a modeller checks the quality of a model as Archi's Validator does: what is illegal, unused, empty, out of its viewpoint, nested without a relationship, or possibly a duplicate, and goes to each object to fix it. The panel does not fix anything itself and does not validate on its own after an edit. Archi's reference: `view/ValidatorView`, `view/ValidatorViewer`, `ValidateHandler`, `ShowValidatorViewHandler`, `plugin.xml`, and the help page `validator.html`.
2. **Information architecture:** the panel is not in the default layout; "Validate Model" or Ctrl+Shift+8 opens it as a tab next to Properties (below the editor area when Properties is closed), and it validates when it opens. Visible: a toolbar (Validate, Show Explanation Hint, Reveal Object), a status line ("<model>: validated at <time>", and "The model has changed since." when the model's last change differs from the one validated), and a tree grid of the categories, expanded after every validation, and their issues. States: validating, the result, OK ("Everything is OK"), a failed validation (an alert with the reason), and an issue whose object is gone ("The object of this issue is no longer in the model.").
3. **Contract matrix:**
   - validate: `GET /api/models/:modelId/validation` (workset 3), its own query outside the model's queries, so that an edit does not read it again; fresh until the next Validate;
   - the changed mark: the model's `lastChange` of `GET /api/models/:modelId`, which an edit reads again;
   - reveal a concept: `GET .../tree-path/:objectId` (`useRevealInTree`), `404` as gone;
   - reveal a view or a component: `GET .../views/:viewId`, `404` or a component without a version as gone;
   - no new contract, and no write.
4. **App-api slice:** workset 3.
5. **Mock/fixture slice:** `apps/web/test/fixtures/validation.ts`, the validation of the demo model recorded from the smoke stack (72 issues); `scripts/record-web-fixtures.mjs` records it from now on; the MSW handler answers the asked checks.
6. **GUI slice:** below; the visual check is a screenshot of the panel over Archisurance on the smoke stack, which matches Archi's view (the categories with their counts and icons, the three columns, the explanation in Hints).
7. **Validation and commit summary:** below.

## Main changes

- **`apps/web/src/workbench/validator/validation.ts`:** the query (`validationQuery`, `requestValidation`); the texts of every issue from Archi's messages, with the values of the HTML explanations escaped (`issueTexts`); the category rows "Errors (3 items)" in Archi's order, and the sort of the issues of every category by the text of a column (`categoryRows`); where an issue's object is revealed (`placeOf`).
- **`apps/web/src/workbench/validator/ValidatorPanel.tsx`** and its styles: the toolbar, the status line, and the tree grid: categories that expand and collapse (a double click, Enter, or the arrow keys), issues with their level's icon, description, and object with its class's icon; the column headers sort ascending and descending (`aria-sort`); a click selects an issue and makes its object the workbench's selection, so the Properties panel shows the concept (a component's element with the component), with the issue's explanation as the hint; a double click, Enter, Reveal Object, or the context menu reveals it: a concept in the model tree (which comes to the front), a view opened, a component's view opened with the component selected.
- **The workbench:** the panel `validator` (`layout.ts`, `panels.tsx`), placed within the group of Properties when it is restored; `Selected.hint`, which the Hints panel shows instead of the class's hint (`HintsPanel.tsx`); `showPanel` for the hints and the Validator; Ctrl+Shift+8 (`Workbench.tsx`).
- **The model tree's menu:** "Validate Model" after the managers (`treeMenu.ts`, `TreeRows.tsx`), which validates and shows the panel, as `ValidateHandler` does.
- **The view:** the ID that a view is opened for may be a component's, which it selects; otherwise the figures of the concept, as before (`ViewEditor.tsx`).
- **Icons:** Archi's validator images (`icon`, `error`, `warning`, `info`, `greentick`, with their `@2x`) through `IHammerImages.java`, generated into `apps/web/public/icons/hammer/` (`scripts/lib/archi-icons.mjs`).
- **The i18n catalogue:** the texts of the Validator; **the client:** the types `ValidationResponse`, `ValidationIssue`, `IssueObject`, and `ValidationCheckName`.
- **Tests:**
  - `apps/web/test/validator.test.tsx`: the texts of every check and the escaping of the explanation; the categories, their counts, and the sort; where each kind of object is revealed; the panel over the fixture (the categories, the issues, the status line), the keys and the collapse, the hint of a selected issue, the sort of a column, the reveal of a concept in the tree and of a component in its view, a gone object, OK, a failed validation, and the changed mark;
  - `tests/gui/specs/validator.spec.ts`: on a model with issues of every level that the test imports: "Validate Model" in the tree's menu shows the panel with the counts of the app-api, the explanation of a selected issue, a Junction revealed in the tree, an empty view opened, a component's view opened with the component selected, Ctrl+Shift+8, and the export through Archi's checker.
- **`THIRD_PARTY_NOTICES.md`:** the images and the rebuilt view.

## Archi source files

Archi's own code (MIT): `com.archimatetool.hammer/src/com/archimatetool/hammer/view/ValidatorView.java`, `ValidatorViewer.java`, `ValidateHandler.java`, `ShowValidatorViewHandler.java`, `IHammerImages.java`, `plugin.xml`, `plugin.properties`, and the `messages.properties` of `validation/checkers/`, `validation/issues/`, and `view/`; `com.archimatetool.help/src/com/archimatetool/help/hints/HintsView.java` for the hint of an `IHelpHintProvider`. The view is rebuilt in React; SWT's tree viewer is not ported.

Tests translated: the rest of `AbstractIssueTypeTests` (the hint's title is the issue's name, its content the explanation) and the names of the category tests, in `validator.test.tsx`.

## Deviations from Archi

- "Validate Model" is in the model tree's menu, after the managers, and Ctrl+Shift+8 brings the panel to the front; WebArchi has no menu bar or views toolbar.
- The panel validates the open model; Archi validates the model of the active part.
- The status line shows when the model was validated and whether it changed since; Archi shows the model's name and keeps its results silently.
- An issue whose object was deleted meanwhile says so instead of revealing it.
- One issue is selected at a time; Archi's tree selects several, and reveals them together.
- Show Explanation Hint brings the Hints panel to the front, which WebArchi shows from the start.
- The texts correct Archi's typing errors "vaild" and "duplicate..".

## Validation

- **`pnpm check`:** passed: 2021 tests in 166 files and the 7 performance budgets; the menu tests of `contextMenu.test.tsx` and `treeSelection.test.tsx` now expect Validate Model after the managers.
- **GUI:** `tests/gui/specs/validator.spec.ts`, `selection.spec.ts` (whose menu list now has Validate Model), and `specializations.spec.ts` passed on a rebuilt smoke stack.
- **Smoke tests:** not affected beyond workset 3: the panel only reads.
- **Preview:** rolled out after this workset (`pnpm stack:preview:update`).
- **HealthyData:** `main` `a7c0f3a`.

## Known limitations and follow-up

- The rules to check (workset 5) and the results of the import's checks (workset 6) follow.

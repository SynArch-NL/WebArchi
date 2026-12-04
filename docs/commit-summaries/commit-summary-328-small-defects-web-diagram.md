# Commit summary: the small defects of the web app and the diagram engine (#328)

## Scope

Issue #328, a low finding of the quality review 2026-12 (#333): eight small defects that the review read from the code of the web app and the diagram engine, none of them run. Each was reproduced first, by a test that failed, and for the one that only a browser shows by a check in Chromium. All eight were real.

The branch is `fix/328-small-defects-web-diagram` from `main` at `7ff3b19`.

## Changes

### 1. A screen that fails while it is drawn

Reproduced: `routeOf('#/models/%')` threw `URIError: URI malformed` from the first render of the app, and nothing caught an error of a render, so React took the whole app off the page.

- **`apps/web/src/routing.ts`:** a part of a hash whose escapes are no text names no model or view; the route is the library's, as for every other hash that is no route.
- **`apps/web/src/ErrorBoundary.tsx` (new):** a boundary that shows one screen in place of what failed, the same in both shells, in the texts of the catalogue (`app.error.*` in `packages/texts/src/en.ts`): that something went wrong, what is kept and what is lost, the error's message, and "Try again" and "All models". A change of the route draws anew as well. The error goes to the console with the components it came through.
- **`apps/web/src/session/SessionGate.tsx`, `apps/web/src/main.tsx`:** the boundary stands around the screens of a session, within what the gate builds anew per user (#301), so that a failed screen ends with the session or the change of user and is never shown to the next user; and around the whole page, for the gate and the login.
- **Unsaved state:** every edit is sent when it is made, so the model holds what the user changed; the reads of the page stay, as the query client stands above both boundaries, and the user stays signed in. What the failed screens held goes with them: a text still being typed, the selection, and the steps of Undo. The screen says so.
- **`docs/adr/README.md`:** a row in "Other decisions".

### 2. The in-place editor of a connection

Reproduced: for a route of two points the editor was centred on the target end, 100 from the middle of a route 200 long.

- **`packages/editing/src/direct-edit.ts`:** the editor is centred on the connection's label, where `placeConnectionLabel` of `@webarchi/notation` puts it for the label's text position and the route; a connection without a text has no label in the scene, and its editor is centred on the middle of the route (`midpoint`), which for a route without bendpoints is the middle between its ends.
- **`packages/editing/test/direct-edit.test.ts`:** the test that repeated the formula is replaced by tests against places read from a drawing of two notes 200 apart: without bendpoints, with one bendpoint, and with a label in the middle, at the source, and at the target.

### 3. The space bar, and a mouse's lost capture

Reproduced: after the space bar went down on the diagram and the focus left it, the next drag on the background moved the view and a press selected nothing, until the key was pressed and released on the diagram again.

- **`packages/diagram/src/dom.ts`:** the space bar counts as released when the focus leaves the diagram's host (`focusout` to something outside it), when the window loses the focus (`blur`), and when the tab is hidden (`visibilitychange`). The listeners on the window and the document go with `destroy`.
- **Comparable states checked.** The modifier keys are read from each event and are no state. The tool in hand stays in hand without the focus, as Archi's does. A finger's gesture ended with its lost capture already. **A mouse's or pen's did not:** a drag, resize, bendpoint, reconnection, marquee, creation, or drawn connection whose capture was lost without a release stayed under way and followed the pointer without a button. It now ends without its result, as on a cancel; the loss of capture that the browser reports after every release ends nothing, so a connection that waits for its second click stays.
- No code of draw2d or GEF was read or used for this.

### 4. Custom properties that nothing defines

Reproduced: a scan of the stylesheets found `--color-focus` (Quick Add without a fallback, the view's canvas with one) and `--color-link` (the administration of users, with one) read and defined nowhere, and no property defined and not read. In Chromium, `outline: 1px solid var(--color-focus)` computes to `outline-style: none`: the chosen entry of Quick Add had no focus outline.

- **`QuickAdd.module.css`, `ViewEditor.module.css`, `Users.module.css`:** they read `--color-accent`, as every other focus outline and link does, which also follows the dark theme.
- **`apps/web/test/styles.test.ts` (new):** fails for a property that is read and defined nowhere, also when the read has a fallback, and for one that is defined and never read.

### 5. Classes that the touch stylesheet lacks

Reproduced: the same test found `cls('browse')` and `cls('filterGroup')`, and no other.

- **`apps/web/src/touch/Browse.tsx`, `ModelSearch.tsx`:** the two elements have no class; nothing was styled by them.
- **`apps/web/test/styles.test.ts`:** every name that a call of `cls` writes is a class of `Touch.module.css`, and a name built from a value begins as one of its classes does. `cls` itself is unchanged: in a component test the stylesheet answers a name for anything asked, so a failure there would never show.

### 6. Counts and dates

Reproduced: the touch Validator's button was named "The Validator: 1 issues"; the Access dialog formatted its dates with the browser's language, and the touch Validator its time, against ADR-0013.

- **`packages/texts/src/en.ts`, `apps/web/src/touch/TouchView.tsx`:** `touch.validator.countOne`.
- **`packages/texts/src/en.ts`, `packages/editing/src/validator.ts`:** the Validator's category row has `validator.category` and `validator.categoryOne` in place of a text with a unit and the two words `item` and `items`; the texts on the screen are the same.
- **One way for a text with a count:** its singular is a text of its own beside it, named with `One`, as `editing.laterDroppedOne` was already, and the caller chooses. A row in "Other decisions" of `docs/adr/README.md`. No plural rule for the catalogue was designed.
- **`apps/web/src/access/AccessDialog.tsx`, `apps/web/src/touch/ValidatorSheet.tsx`:** `Intl.DateTimeFormat` with the interface's language, as the other six places.

### 7. `canEdit` and `access` are required

Reproduced by reading and by the typecheck: `EditingProvider` and `EditingFor` defaulted to `canEdit = true`, `WorkbenchProvider` allowed everything without an `access`, the menus of the model tree and of a view allowed everything without their options, and `canEditWith` and `isOwnerWith` allowed everything until the access was read.

- **`apps/web/src/editing/EditingContext.tsx`, `workbench/WorkbenchContext.tsx`, `workbench/Workbench.tsx`:** `canEdit` and `access` are required; the workbench passes the access as read, or `undefined` until then.
- **`apps/web/src/workbench/tree/treeMenu.ts`, `workbench/views/viewMenu.ts`:** `canEdit` and `isOwner` are required options.
- **`apps/web/src/model/access.ts`:** nobody may edit, and nobody is the owner, until the access is read. `apps/web/src/views/viewEdits.ts` is unchanged and stays the one place that makes a view read-only from the access.
- **`apps/web/test/render.tsx`:** `OWNER`, the standing that a test of a panel gives the workbench it renders; 23 test files pass it, and the two menu tests name their standing.

### 8. The system status

- **`apps/web/src/health.ts`:** the read goes through the generated client (`getApiHealth`, `expectData`) as a query, with the generated `HealthResponse`; the own `fetch`, the hand-written type, and the hand-written guard are gone. The web reads `status`, `service`, and `revision`, and nothing of `dependencies`.
- **`apps/web/src/StatusPanel.tsx`, `packages/texts/src/en.ts`:** one row for the app-api, in the catalogue's texts (`status.*`): checking, running, running with degraded dependencies, or unavailable, with the service and the revision, or the refusal's reason. The row of HealthyData, which was read from `dependencies`, is gone; a dependency that fails shows as "Running with degraded dependencies".
- **`apps/web/test/health.test.tsx`** replaces `health.test.ts`; the fixture answer in `test/mocks/handlers.ts` is typed by the client. **`tests/gui/specs/touch-shell-library.spec.ts`** expects the new row.

### Documentation

- **`docs/adr/README.md`:** the two rows, after "A second shell".
- **`docs/testing.md`:** `OWNER` of `test/render.tsx` and `test/styles.test.ts`.

## Archi sources

Nothing was ported. For the editor's place: `com.archimatetool.editor/…/diagram/editparts/DiagramConnectionEditPart.java` (`createDirectEditManager` opens the editor on `getFigure().getConnectionLabel()`) and `…/diagram/figures/connections/AbstractDiagramConnectionFigure.java` (`setLabelLocator`: the label's place by its text position). Deviation from Archi: the editor is a box of a fixed size centred on the label, as before, where Archi's takes the label's own bounds; and a connection without a text is edited in the middle of its route whatever its text position, as the scene holds no label for it.

## Validation

- **`pnpm check`** (format, lint, typecheck, the generated files, the unit and component tests): passed; 305 test files, 3736 tests passed and 2 skipped, and the scripts' 6 files with 20 tests.
- **Each test fails without its fix.** The mutations tried: the old `routing.ts` (the route test and the broken link in both shells fail with `URIError`); the boundary moved outside what is built anew per user (the test of the change of user fails); the old `direct-edit.ts` (the editor is 100 from the middle); the old `dom.ts` (the space bar's test and the mouse's lost capture fail); the stylesheets and the two `cls` calls as they were (`styles.test.ts` names the two properties and the two classes); the browser's language in the Access dialog and `toLocaleTimeString` in the touch Validator; `canEditWith` allowing everything without an access.
- **In a browser:** Chromium computes `outline-style: none` for an outline whose colour is a property that nothing defines, and `solid` with `--color-accent` (a check by hand with Playwright, not kept).
- **Smoke stack**, fresh, with HealthyData at `f6071c6` (`origin/main`, checked by `pnpm healthydata:check`): `pnpm smoke:integration` 161 of 161 steps; the GUI flows that the change touches, `views.spec.ts`, `connections.spec.ts`, `touch-shell-tools.spec.ts`, `touch-shell-library.spec.ts`, and `read-only.spec.ts`: 43 passed.
- **Not run:** the rest of the GUI suite, which CI runs; `pnpm compare:archi` (no drawing changed); the lost focus and the lost capture in a real browser, which the engine's tests give as events.
- **The preview** is rolled out after the merge.

## Known limitations and follow-up

- An error outside a render (a handler, a promise, an effect's callback later) reaches no boundary; the screens report those themselves, as before.
- A connection without a text whose text position is an end is edited in the middle of its route (above): [#368](https://github.com/SynArch-NL/WebArchi/issues/368).
- Texts with a count that were left as they are, because their count is more than one where they are shown or because the limits that show them make one unlikely: `workbench.tree.openManyViews`, `workbench.tree.limited`, `findReplace.tooMany` and `truncated`, `touch.views.limited`, `touch.add.limited` and `allMatches` (shown from nine matches on, so never for one), `touch.edit.actionsOfSeveral`, `touch.details.several`. A rule for the catalogue's singulars and plurals is the owner's question of the review, now [#367](https://github.com/SynArch-NL/WebArchi/issues/367). (Corrected with the review fixes: this said that "Show all 1 matches" is possible, which it is not.)
- The form controls of the touch shell and of the Properties panel (`TextInput`, `TextArea`, `NumberInput`, `StyleField`, `TextField`) keep `readOnly = false` as their default: it is the attribute of an input, and they are also used where no model is edited. Every use on a model was checked in the review: of the 23 uses, 17 pass `readOnly`; the four `StyleField`s of `StyleDetails` are reachable only by a user who may edit (`TouchView.tsx` gives the sheet its style tab only then); and the two `TextField`s without it (`StrengthField`, `ComponentTextField`) stand inside the Properties panel's `fieldset`, which is disabled for a reader. So no reader gets a field to type in, and this is no work. (Corrected with the review fixes: this said that the uses were not checked one by one; and with the second review's fixes: the count said 18.)
- `cls` still answers an empty string for a class that the stylesheet lacks; the test holds the names instead.

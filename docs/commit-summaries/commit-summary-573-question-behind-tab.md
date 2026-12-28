# Commit summary: a question of a view behind another tab does not hold the edits unseen (#573)

Closes #573.

## Scope

A question of a view, such as ARM's, follows a read, so it may come once the user has gone to the tab of another view. What waits for the answer waits in every view: Undo, Redo, the direct edits behind them, and since #566 every gesture that is built on a scene. The user was not told why nothing happened.

Two more things came out in a browser, which the unit tests did not show:

- **The question did not wait for the user, it failed.** Dockview takes a panel behind another tab off the page, and there a browser refuses `showModal()` with an error. React took that for a failure of the screen, so "Something went wrong" came in place of the whole workbench, and the history of Undo was gone. This held for ARM's question, the New Connection question, and the warning before a reconnect.
- **The Magic Connector's menu opened over the view in front,** as it is drawn over the page and not in the panel.

Now the user is told which view asks, with a way to it, and the question opens there once the view is in sight.

## Main changes

- **Whether a panel is in sight** (`apps/web/src/shells/inSight.tsx`, new): each panel of the dock tells what it shows (`workbench/panels.tsx`). Outside a panel, and in the touch shell, everything is in sight.
- **The hook of the modal dialogs** (`apps/web/src/dialog/useModalDialog.ts`): a dialog opens once its panel is in sight. One whose panel goes behind another tab closes without an answer and opens again with the panel. Neither takes the focus from where the user went.
- **The view's edits** (`apps/web/src/views/viewEdits.ts`): `ask` counts the questions that are open, and the model's editing hears of a view that asks out of sight (`asksUnseen`).
- **The model's editing** (`EditingContext.tsx`, `EditingControls.tsx`): a message for each such view, which cannot be dismissed, with the button Show the View. `AskedOrder.stepsWaitIn` tells in which views an Undo or a Redo waits, so the notice of a gesture that is not made names the view only when the step waits there.
- **The classic view editor** (`ViewEditor.tsx`): the title of the tab says that the view asks a question, and the Magic Connector's menu waits until the view shows.
- **ADR-0014** has the choice with its alternatives, and the limitation is out. `docs/testing.md` says where the tests hold what.

## Choices

- **A message and a mark on the tab,** not the view brought to the front, not the answer "none", and not the mark alone. The reasons are in ADR-0014.
- **The mark is the title of the tab, in words.** Dockview names a tab for a screen reader by its title alone, so a sign in the tab would not be read. A title is part of the kept layout, so when the page is loaded again while a view asks, its tab keeps the words until the view is read.
- **The message is no dismissable notice,** and does not count among the three notices that show at most.
- **The fix of the dialogs is in the one hook that opens them,** so it holds for every dialog of every panel, such as those of the model tree and the Properties.

## The comparable places

- **The other dialogs of a view:** Delete from Model asks after a dry run and failed in the same way. It waits for its view too now. Nothing waits behind it, so no message tells of it.
- **The model tree and the Properties:** their dialogs use the same hook.
- **The touch shell:** it shows one view, and the questions end with it (#510), so none is out of sight. In a browser, a question that comes while a sheet is open lies over the sheet. The test of the questions there holds that no message shows.
- **Two views in areas beside each other:** both are in sight, so a question opens at once, whichever is the active one.

## Archi

No Archi code was ported, and nothing deviates from what Archi does: its questions come within the gesture, as modal dialogs over the workbench, so nobody can go to another editor before they come.

## Tests

- `apps/web/test/unseenQuestions.test.tsx` (new, 13 tests, over the view as stored): each of the four kinds of question; back by the tab; the message that stays the same element while notices come and go; an Undo that waits, and the notice that names the view; the same notice without a name when the Undo waits for something else; two views that ask; a tab that closes; a refusal that drops the question; a view that goes behind another tab with its question open; and a view beside the other.
- `apps/web/test/modalDialog.test.tsx` (3 more), `apps/web/test/askedOrder.test.ts` (1 more), and a check in `apps/web/test/touchConnectDropped.test.tsx`.
- `tests/gui/specs/arm.spec.ts`: a flow with two view tabs, from the nesting to the Undo that waited for the answer.
- What fails when a part is taken out: with the old hook, the tests of the three dialogs and of the hook; with the menu drawn at once, that of the Magic Connector; without the message, all four kinds; without the mark, the tests that read the tab; with a notice that names any view that asks, the one of an Undo that waits for something else; with the active panel in place of the one in sight, the one of the view beside the other; and with a focus that always goes back, two of the hook.

## Validation

- `pnpm check`: green, with 7,342 unit tests passed and 2 skipped.
- On a fresh smoke stack with Trilibre `main` at `f1d63cd`: `pnpm smoke:integration`, 174 of 174 steps, and the GUI specs `arm`, `connections`, and `quick-edits`, 22 flows passed, the new one among them.
- In Chromium, on a page of its own with the dock, the dialog, and the menu, not in the repository: the error of the old hook, the dialog and the menu that open as the panel comes back by its tab or by the message, the focus after the answer, and a question of the touch shell over an open sheet.
- Not run locally: the rest of the GUI suite, which CI runs, WebKit, and the comparison with Archi's images (`pnpm compare:archi`), as nothing is drawn in another way.

## Known limitations and follow-up

- A direct edit that waits behind a question shows no notice of its own; the message is what tells of it.
- Relationships that ARM reads before a delete under way is stored: #609, which follows this change.

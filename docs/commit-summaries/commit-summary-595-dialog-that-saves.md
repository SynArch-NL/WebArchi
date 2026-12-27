# Commit summary: a dialog that saves stays on the screen, however often Escape is pressed (#595)

Closes #595. A finding of the review of pull request #588 (#560).

## Scope

A dialog that saves holds Escape back by preventing the `cancel` event of its `<dialog>` element. A browser honours that only a few times between two actions of the user. After that it closes the dialog, whose component went on with nothing on the screen: the outcome of the save was not shown, and the button that opens the dialog did nothing.

## What a browser does

Measured in headless Chromium 153, with real presses of Escape:

- The first `cancel`, or the first two, can be prevented. The next one cannot (`cancelable` is false), and the browser closes the dialog after it. The `close` event comes in a task of its own.
- The browser puts the focus on what had it before the dialog opened.
- A dialog that is shown again without an action of the user shares its close requests with the dialog under it. The next one that cannot be prevented cancels and closes both.
- A key that comes between the closing and the `close` event goes to the dialog underneath. With Escape pressed fast, the gallery under the template manager took the key as its own Cancel, and both dialogs were gone. So showing a dialog again is not enough by itself.
- Escape held down repeats the key, and each repeat closed the dialog again.
- With `closedby="none"` on the dialog, Escape neither closes it nor sends it a `cancel`: only the key gets to the page.

Read in the HTML standard, and not measured: Escape and back on an Android phone are both close requests, which a browser takes in the same way, so back closes a dialog that holds it back as Escape does; and a dialog with `closedby="none"` watches for no close request, so that the browser may take back as a step in the history.

## Changes

- `apps/web/src/dialog/useModalDialog.ts`, the one way that a modal dialog opens in both shells:
  - Escape that no control or dialog took becomes a `cancel` that the component can always prevent, sent to the dialog on top. It does not get to the browser. This is the case after OK: the button that had the focus is disabled, so the key goes to the page's body.
  - A dialog that is closed while its component is there is shown again at once, with the focus where it was and its fields as they were. When no `cancel` came before the `close`, the component is asked as by Escape, so that a dialog with nothing under way ends as its Cancel does.
  - A dialog under another one does not take the browser's `cancel`, and is shown again before the one on top.
- `apps/web/src/templates/TemplateManagerDialog.tsx`: it takes Escape itself while the focus is in it, as all the other dialogs did already. It was the one that left the key to the browser.
- `docs/testing.md` and the index of decisions (`docs/adr/README.md`).

## The dialogs that hold Escape back

All of them open with `useModalDialog`; the lint rule on `showModal()` (#305) lets no dialog open in another way. Both shells use the same components.

| Dialog | Holds while | Opens |
| --- | --- | --- |
| Manage Templates (`TemplateManagerDialog.tsx`) | OK, Add Template..., or Cancel is under way | by itself |
| Save As Template (`SaveAsTemplateDialog.tsx`) | it draws the thumbnails and saves | by `ConfirmDialog` |
| Export to the Open Exchange format (`ExportExchangeDialog.tsx`) | it exports | by `ConfirmDialog` |
| Export to CSV (`ExportCsvDialog.tsx`) | it exports | by `ConfirmDialog` |
| Import of CSV files (`ImportCsvDialog.tsx`) | it imports | by `ConfirmDialog` |
| Import of a model into the open one (`ImportModelDialog.tsx`) | it imports | by `ConfirmDialog` |
| The change of a password after a sign-in that asks for it (`ChangePasswordDialog.tsx`) | always, as it has no way out | by itself |

The other dialogs end on every `cancel`, also while a request of theirs is under way, such as the dialogs of a user and of the access to a model. That is as it was. The sheets and menus of Modern UI are no `<dialog>` elements, and the browser does not close them.

## Archi

Nothing ported.

## Tests

- `apps/web/test/modalDialog.test.tsx`: the hook with a `cancel` that cannot be prevented, on a dialog that saves, one with nothing under way, one whose save ends in the same moment, one with another dialog under it, one that was closed without a `cancel`, and the forced change of a password; and Escape with the focus nowhere, over another dialog, and taken by a control.
- `apps/web/test/templates.test.tsx`: Escape in the template manager while it saves, and the refusal of Save As Template that comes while the browser had closed the dialog.
- `tests/gui/specs/templates.spec.ts`: a flow with real presses of Escape while the save of the template manager is held, three with the focus nowhere and three with it in a field, which do not close the dialog; and six that the page does not get, which the browser answers as it answers back on a phone.

Mutations that make them fail:

- the code before this change: 9 of the unit tests, and the flow;
- a dialog not shown again; the one underneath cancelled too, or not shown again; the focus not put back; Escape left to the browser, in the hook or in the template manager: unit tests, each of them, and the flow, which catches the hook's Escape only in about half of its runs;
- a `close` without a `cancel` that asks nothing, or one after a `cancel` that asks again; a dialog that has gone shown again; a dialog that is not on top answering Escape; a key that a control took answered as well: unit tests.

## Validation

- `pnpm check` passes: 7,335 unit and component tests (2 skipped) and the 32 of the performance suite.
- The smoke suite on a fresh smoke stack with Trilibre `f1d63cd` (`origin/main`): 174 of 174 steps.
- The GUI specs `templates`, `specializations` and `touch-shell-back` on that stack: 18 of 18 tests, the last spec in the three touch projects.
- The new flow ran 20 times in a row in Chromium against a stand-in for the app-api, without a failure.
- Not run: the other GUI specs, which run in the pull request's CI.

## Known limitations

- Back on an Android phone was not tried. The flow gives the browser its close requests by Escape, which the HTML standard has it take in the same way.
- Firefox and Safari were not tried.

Corrected by the review fixes of #595, which also changed the code ([their summary](commit-summary-595-dialog-that-saves-review-fixes.md)): what was measured and what was read, `closedby="none"`, and how often the flow catches the hook's Escape.

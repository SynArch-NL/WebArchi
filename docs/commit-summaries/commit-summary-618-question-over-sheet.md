# Commit summary: one press answers a question that comes over a sheet of the touch shell (#618)

Closes #618.

## Scope

A question of the touch shell follows a read, so a sheet can be open by the time it comes: ARM's question after a nesting, the warning before a reconnect, or the question before a deletion. React Aria closes a sheet at a press outside it and lets that press do nothing else, and it took the question's dialog for a place outside. So the first press on an answer closed the sheet, and the second one answered.

Now the first press answers, by a finger, a mouse, or a pen, and the sheet stays as it was, with what is typed in it and the focus.

## Main changes

- **The one hook of the modal dialogs** (`apps/web/src/dialog/useModalDialog.ts`) gives every dialog the attribute `data-react-aria-top-layer`, with the props that each dialog spreads already. React Aria counts nothing in such an element as outside its sheets, menus, and lists. The web used the attribute already for the managers and Find/Replace in the touch shell, and for the message of a session that is not answered.
- **A menu of what is selected in the view closes when that goes** (`apps/web/src/touch/TouchView.tsx`), as when the answer to the question over it deletes the object. It would stay as a menu of no objects, now that the answer does not close it. It closes at another user's delete too, and since the [review fixes](commit-summary-618-question-over-sheet-review-fixes.md) when something else is selected in its place.
- **ADR-0014:** the known limitation is out, and the bullet says what holds.
- **`docs/testing.md` and `docs/touch-shell-plan.md`** name the new tests.

## Choices

- **The mark is on the dialogs, in the hook that opens them all,** not on the sheets. Not chosen: `shouldCloseOnInteractOutside` on each of the twelve sheets, which is one more rule for each, and for every new one; and a shared component around React Aria's `ModalOverlay`, which does the same with a larger change and leaves out the popovers.
- **A menu or a list under the question stays open too.** The `⋯` menu of the bar, the menu at a point on a wide screen, and the list of layers in the picker are popovers, which closed by themselves as the question took the focus. On a phone the menu at a point is a sheet, and that one stayed. Now they all stay. Not chosen: closing the popovers alone, which would need a rule beside the attribute.

## The comparable places

- **Every modal dialog of the web** spreads what the hook gives, so none is left out: the questions, the managers, Access…, the exchange dialogs, and those of the users' screen.
- **Archi's New Connection question in the touch shell,** and the choice of a relationship after `⊕`, are sheets of React Aria themselves. React Aria knows which of its own is on top, so one press answered them already; a test now holds it for the first.
- **What else React Aria does by the attribute** is to leave such an element out of what it makes inert, and to let the focus go there. A page with the app's own question, menus, and a sheet of React Aria was driven in Chromium, with the attribute and without it. Tab and Shift+Tab stay in the question in both, also over a menu. Escape and back answer the question alone, and are for the sheet or the menu after that. A question that a menu's own entry asks is as it was. A sheet or menu that opens under a question that is there already now stays at the answer; the press closed it before.
- **The sheet of an object that the answer deletes** closes as its object is gone, as before.
- **The classic shell** has nothing of React Aria, and the attribute means nothing to it. Its Magic Connector's menu closes at a press in a dialog over it by a rule of its own: #619.

## Archi

No Archi code was ported, and nothing deviates from it: Archi's questions come within the gesture, and it has no sheets.

## Tests

- `tests/gui/specs/touch-shell-questions.spec.ts` (new, two flows in the three touch projects), with `penPress` in `tests/gui/touch.ts`. Run on the web without the change, with checks that go on after a failure: in each project the first press of a finger, of a mouse, and of a pen left ARM's question open and closed the search, as did the one on the question of Delete from Model, and the `⋯` menu closed as the question came. Escape and back did what they do now.
- `apps/web/test/questionOverSheet.test.tsx` (new, seven tests). Without the attribute five fail: the three presses, the press beside the buttons, and the popover.
- `apps/web/test/touchMenus.test.tsx`: a menu closes as the answer to the question over it deletes what it is of. Without the rule in `TouchView.tsx` it fails.

## Validation

- `pnpm check` green: 446 test files with 8,365 tests passed and 2 skipped, and the 7 timed files with 32 tests.
- GUI on a fresh smoke stack with Trilibre `4dbfd38`: 51 passed, none failed, in the desktop and the three touch projects: `touch-shell-questions`, `touch-shell-edits`, `touch-shell-connect`, `touch-shell-menus`, `touch-shell-back`, `touch-shell-tools`, and `arm`.
- `pnpm smoke:integration` in that run: 173 of 174 steps. "The dataset still conforms to the shapes after the imports and edits" ran into its limit of 10 seconds, on a machine under a heavy load; the step took 4.0 seconds in the run without the change. The suite alone, run again on the same code and the same Trilibre: 174 of 174, that step in 4.7 seconds.
- Not run: the rest of the GUI suite, which CI runs, and WebKit. The screenshots were not compared: nothing that a view draws changes.

## Known limitations and follow-up

- Back goes by the order in which things opened. A sheet that opens under a question that is there already, which takes two slow reads that end the other way round, is closed by the first back, and the question by the next. A press and Escape are for the question in that order too. This is as it was.

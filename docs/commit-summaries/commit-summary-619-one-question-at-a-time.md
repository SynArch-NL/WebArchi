# Commit summary: the questions of a view come one after the other (#619)

Closes #619.

## Scope

A question of a view's edits follows a read, so two edits made in a row can ask at the same time. Two questions of one kind came one after the other already (#510), and two of different kinds did not. ARM's question could open while the Magic Connector's menu was open. The menu then lay under the dialog, the press that answered the dialog closed it, and the connection was not made.

Now one question of a view is open at a time, whatever it opens, in both shells. The user answers each, and each edit is made.

## Main changes

- **`ask` of `apps/web/src/views/viewEdits.ts`** keeps one queue for a view, and the kinds of the questions are gone. A question comes once the one before it is answered or ended. One whose edit was dropped by a refusal meanwhile is not asked: each caller says how to see that.
- **The message above the panels and the mark on the tab** (#573) count the questions that wait too, so they stay until the last one is answered.
- **The touch shell's picker of `⊕`** (`apps/web/src/touch/touchConnect.ts`) opens inside its question, so it comes in its turn. A picker that a second `⊕` replaced while it waited is not shown. Closing the picker of `Add…` leaves one of `⊕` that waits.
- **ADR-0014,** "One question at a time", has the rule, which questions can meet, and what was not chosen. `docs/testing.md` names the tests.

## Why nothing waits for ever

An open question waits for the user alone. What an edit reads, and what it waits for of the edits before it, comes before its question or after the answer. So no question waits for one that waits for it.

## Choices

- **One queue for all questions of a view.** Not chosen: a menu that stays while a dialog lies over it, by not counting a press in a dialog as one outside the menu. The user would see two questions and could answer one, and a menu that comes under a dialog does not get the focus.
- **In the order in which they come.** Not chosen: ARM's question before the others. It would have to close a menu that the user is looking at, or wait for it, which is the queue.
- **The dialog of Delete from Model stays outside the queue,** as no edit waits behind it: see the limitations.

## The comparable places

- Every question of a view's edits goes through `ask`: ARM's, Archi's New Connection question, the Magic Connector's menu, and the warning before a reconnect; in the touch shell also the picker and the relationships of `⊕`.
- In the classic shell ARM's question meets New Connection's and the menu, and the warning meets the menu. The warning does not meet New Connection's question, as a connection drawn waits for a reconnect before it (#609). ARM's question and the warning do not meet, as both are asked by an edit in its turn.

## Archi

No Archi code was ported. In Archi a question comes within its gesture, so two never meet.

## Tests

- `apps/web/test/oneQuestion.test.tsx` (new, 15 tests): each pair of the classic shell with either one first, and the ends without an answer: Escape, a press outside, None, No, a refusal, the view that closes, and objects that are deleted. Undo waits for both.
- `apps/web/test/touchConnectDropped.test.tsx`: 13 more for the touch shell, with the pairs and the replaced pickers.
- `apps/web/test/unseenQuestions.test.tsx`: the message stays until the second question of a view behind another tab is answered. This test takes the place of the one in which both kinds were open at once.
- `apps/web/test/viewQuestions.ts` (new) holds the gestures and the answers that the two files of the classic shell share.
- `tests/gui/specs/arm.spec.ts`: two flows with ARM's question and the Magic Connector's menu, either one first, answered with the pointer.

Each of the 29 new unit tests fails with the sources of `main`. One-line changes of the rule that fail a test: no queue, no look at a dropped edit, no look at a view that closed, a count without those that wait, a picker that stays after its end, and a replaced picker that is shown.

One such change passes: a reconnect that does not look whether its edit was dropped. A reconnect asks only once the edits before it are answered, so none of them can still drop it while it waits.

## Validation

- `pnpm check` green, before the last merge of `main`, which brought only a script of the certificate sidecars and documents: 447 test files with 8,399 tests passed and 2 skipped, and the 7 timed files with 32 tests.
- On a fresh smoke stack with Trilibre `main` at `3a8ae0b`: `pnpm smoke:integration`, 174 of 174 steps, and the GUI specs `arm`, `connections`, `touch-shell-connect`, and `touch-shell-edits`: 28 passed and 2 skipped, a flow of the mouse that only the project of the PC runs.
- Not run: the two new flows on the web without the change, where the unit tests show the failure; the rest of the GUI suite, which CI runs; and the comparison with Archi's images, as nothing is drawn in another way.

## Known limitations and follow-up

- **A dialog behind which no edit waits takes no part,** such as that of Delete from Model, and neither does the question of a view in an area beside this one. The press that answers one of these still closes a menu of the Magic Connector that is open with it, and its connection is not made. This is as it was, and ADR-0014 names it.

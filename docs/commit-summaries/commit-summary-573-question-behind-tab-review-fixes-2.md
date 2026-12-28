# Commit summary: the second review fixes of a question of a view behind another tab (#573)

The second own review of the pull request for #573, of its review fixes. Two findings stood after the check of each, one P2 and one P3; none was refuted. Both are fixed. The pull request also takes in `main` and the changes of #595 and #571, which touch the same code.

## Scope

A text that the user applied in the Properties stays in its field while its edit waits behind a question that a view asks behind another tab. The documents say for each kind of question whether the view that asks shows what is read meanwhile. And a dialog follows both its panel (#573) and the browser that closes it against its will (#595).

## Findings

1. **A text that waited behind the question disappeared from its field** (P2). Since the first review fixes, what the user makes in the view in front is read while the question waits. A text field took each such read for the end of its own edit and showed the stored text again, although the typed one still waited and was stored after the answer. Now a text that was applied stays while an edit is under way or waits, as the numbers and the colours do since #305 (`apps/web/src/model/draft.ts`).
   - It also stays until the reads after its edit are in. Before, the old text came back for that moment at every edit.
   - When the edit is refused in the end, the stored text comes back, as before. A refusal that reads nothing again still leaves the text, unless something was read again since it was applied.
   - The text applied last is no second edit while it waits: not when the field is left once more, nor when the same is typed, unless something else was asked of the editing since. The stored text is one, as the user then takes the applied one back, but in the property list of the touch shell, which sends no text that its row had as read.
   - Once the text is read back, a change by someone else shows at once, also while another edit still waits.
2. **ADR-0014 said of all four questions what holds for two** (P3). ARM's question and the warning before a reconnect are asked by an edit under way: the view that asks shows no read and keeps the scene of the gesture, and a change by someone else to it is a conflict. Archi's New Connection question and the Magic Connector's menu hold no reads: the view shows what comes, and the connection expects no version of its ends. The bullet on a drop from the model tree now names the question behind another tab. The summary of the first review fixes had the same sentence, which is corrected there.

## The merge

The hook of the modal dialogs (`apps/web/src/dialog/useModalDialog.ts`) had changed on both sides. What holds now:

- **A dialog of a panel out of sight** is not open, and answers nothing: Escape is for the panel in front, and nothing that the browser sends reaches it. It does not count among the open dialogs, so it is never the one on top. It opens once the panel is in sight, with what was typed in it and the focus where that was. Its going is no answer, and sends no `close`.
- **A dialog in sight that the browser closes** is shown again at once and is asked once, as before the merge. This holds after its panel came back or was moved too.
- **Both at once:** the browser closes a dialog and its panel goes, or is moved, before the `close` comes. The `close` is then no answer: out of sight nobody hears it, and a dialog that is open again takes it for one of the time before. The dialog is there again with its panel, as it was.
- **The focus** goes back at the end to what had it when the dialog opened first, unless the panel is out of sight then: it stays where the user went.
- Two dialogs of one panel open again in the order in which the panel draws them. No panel has a dialog within another one.

What is typed in a field (#571) and a question behind another tab meet in three places. No code had to change for them, and each has a test:

- **Show the View** moves the focus, so what is typed in the Properties applies, once. It waits behind the question, and stays in its field.
- **A tab that comes to the front by itself** opens its question, which takes the focus as a question in sight does. What is typed applies then, as at every loss of the focus.
- **The Properties behind another tab,** as when the Validator comes in front of them by its key: what is typed is still there when they come back, and applies once, to its object, when the user selects another one.

## Choices

- **A text waits as a value does. Chosen,** as the swatches and the number fields have the rule already. **Not chosen:** following the field's own edit alone, which would need its outcome from every place that applies a text. The difference shows while others still wait: a text that was refused stays until these are done, with the message of the refusal, and so does one that was stored and that another user changed before it was read.
- **A late `close` of a dialog that is open again asks nothing. Chosen,** as nothing tells which opening it belongs to, and the user sees the dialog. **Not chosen:** taking it for a Cancel, which would answer a question that the user sees again.

## Changes

- `apps/web/src/model/draft.ts`: finding 1. The two comments that name its rule follow (`appliedValue.ts`, `sections.tsx`).
- `docs/adr/0014-operations-api.md`: finding 2, the text that waits, and the dialog that opens again as it was. `docs/testing.md` says where the tests hold what.
- In the merge: `apps/web/src/dialog/useModalDialog.ts`, `apps/web/test/modalDialog.test.tsx`, and `apps/web/test/browserDialogs.ts`, which also tells which dialogs opened.

The text fields and the dialogs are one for both shells. In the touch shell no view asks out of sight, but a text may wait there behind an Undo or a drop too.

## Archi

Nothing ported. Archi's text fields apply on leaving them (`PropertySectionTextControl`), and its command is done at once, so that nothing waits.

## Tests

- `apps/web/test/unseenQuestions.test.tsx` (31 tests, from 22): a documentation that waits behind the question of a drop, one that waits behind an Undo that waits for the answer, and one that is refused in the end, all while something else is read; the four kinds, each with what someone else made meanwhile; and the first two meetings with #571. The three tests of finding 1 fail with the hook as it was.
- `apps/web/test/appliedValue.test.tsx`: 11 tests of a text field, beside those of a swatch and a number field.
- `apps/web/test/leavingWorkbench.test.tsx`: the Properties behind the Validator.
- `apps/web/test/modalDialog.test.tsx`: 5 tests of a dialog that both changes reach: the text and the focus after a hiding, Escape out of sight, a close by the browser after a hiding and after a move, and a `close` that comes late.
- Mutations, each of which fails at least one test:
  - of the text field: an edit under way not looked at, the reads after the edit not waited for, a rest that sets the text back, the applied text taken for an edit again, a typed text compared with the stored one alone, a typing given up that shows the stored text, a text read back that is not seen, and a rest from just before the edit taken for its own;
  - of the dialog: a `close()` as the panel goes, the listeners left as it goes, the opener taken anew, the focus forgotten at a hiding or at a move, a late `close` taken for an answer, a moved dialog left, a closed one not shown again, and one opened out of sight.

## Validation

- `pnpm check`: green on the final code. Unit suites: 437 files, 7,769 tests passed and 2 skipped; performance suite: 7 files, 32 tests.
- On a fresh smoke stack with Trilibre `main` at `337f3a1`: `pnpm smoke:integration`, 174 of 174 steps, and the GUI specs `arm`, `connections`, `quick-edits`, `templates`, `touch-shell-back`, and `formatting`, 50 flows passed.
- In Chromium, on a page of its own with the real dock, not in the repository: a dialog with a text typed in it, whose panel goes behind another tab, comes back, and is moved, with real presses of Escape and with close requests of the browser between these, one of which it could not prevent. It was open, modal, and as it was after each, and was asked once for each request. A dialog closed by a program as its panel went, came back, or was moved in the same task was there again, and was asked nothing.
- Not run locally: the rest of the GUI suite, which the pull request's CI runs, WebKit and Firefox, and the comparison with Archi's images (`pnpm compare:archi`), as nothing is drawn in another way.

## Known limitations and follow-up

- Only the text fields, the number fields, and the colours keep what was applied. A choice, a check box, and a cell of the classic Properties tab show the stored value until the read after their edit, so also while the edit waits. That is as it was.
- A field that shows again, as after the user selected another object and came back, has the stored text until the read, also while its edit waits. That is as it was too.
- #618 and #619, as in the first review fixes.

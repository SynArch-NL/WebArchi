# Commit summary: the third review fixes of a question of a view behind another tab (#573)

The third own review of the pull request for #573, of its second review fixes. Five findings stood after the check of each, two P2 and three P3; none was refuted. All five are fixed.

## Scope

Which text a field of the properties sends, and at which version, while an edit waits; which of two open dialogs is on top once one of them was opened anew; and the statements and the tests about both.

## Findings

1. **A text typed over one that waits overwrote another user's change that the field did not show** (P2). The edit took the version of the text as read, not of the text in the field. Now a typing goes on from the version of what the field shows. That is the version as read when the field shows the stored text, and otherwise the version that the waiting text was typed at. The change of the other user is then a conflict.
   - The number fields had the same cause, which a test showed, and have the same fix: `begin` of `apps/web/src/model/appliedValue.ts` tells whether a typing starts on the stored value. Each number field also has versions of its own now, as the two opacities shared theirs, and so did the two numbers of a legend (`apps/web/src/views/styleControls.ts`).
2. **Enter did not send a refused text again while another edit was under way** (P2). It does now, and so does typing it again and leaving the field.
3. **A dialog that was opened anew after its panel moved lay on top, and Escape went to the one under it** (P3). A dialog that opens, for the first time or anew, now goes to the end of the list of open dialogs (`apps/web/src/dialog/useModalDialog.ts`). One that the browser closes is asked only when it was on top at that moment.
4. **Three statements about the text field did not hold in every case** (P3). The header of `apps/web/src/model/draft.ts` is new, and two sentences in the summary of the second review fixes are corrected.
5. **No test held that an applied text is an edit again after an Undo of it** (P3). One does now, for the text, the numbers, and the colours.

## Choices

- **The text fields follow the rule of the numbers and the colours. Chosen:** `draft.ts` uses `useAppliedValue` and adds only what a text needs: it stays after a refusal that reads nothing again, Enter without a typing sends such a text, and leaving the field without a typing sends nothing. The file goes from 134 lines to 97. **Not chosen:** repairing the rule that the text field had of its own, which said the same as the shared one in other words and differed from it in the cases of findings 1 and 2.
- **Enter sends a text that still waits a second time once something else was asked of the editing. Chosen,** as with the numbers and the colours: the field cannot tell a text that waits from one that was refused, and the second edit changes nothing. Leaving the field without a typing never does. **Not chosen:** telling each field what became of its own edit, which needs a new answer from the editing.

## Behaviour that changed

- Another user's text that is read after the field's own text was stored and read shows once the other edits that wait are done, as with the numbers and the colours. Since the second review fixes it showed at once.
- The Label field of the classic workbench sends nothing when it is left without a typing, as the other text fields and the touch shell's Label field. Before, leaving it sent a refused expression again.

## Changes

- `apps/web/src/model/draft.ts`, `appliedValue.ts`, `numberField.ts`, and `colourPicker.ts`; `apps/web/src/views/styleControls.ts` and `componentEdits.ts`; `apps/web/src/workbench/properties/labelSection.tsx` and a comment in `sections.tsx`; `apps/web/src/dialog/useModalDialog.ts`.
- `docs/adr/0014-operations-api.md`: the version that a typing over a waiting text or number expects. `docs/testing.md`: what `appliedValue.test.tsx` holds.

Both shells share these modules, so the touch shell has the same rule. No panel moves there.

## Archi

Nothing ported.

## Tests

- `apps/web/test/appliedValue.test.tsx` (88 tests, from 59): the tests of the shared rule run for the text field too, with those that only the text field had before; the version that a number and a text expect; and what a text has of its own.
- `apps/web/test/appearance.test.tsx`: an opacity typed over one that waits, and the other opacity at its own versions. `apps/web/test/label.test.tsx`: the Label field left after Ctrl+Enter and an Undo that waits. `apps/web/test/modalDialog.test.tsx`: two panels of the real dock that ask, of which the first is moved. The versions of the two numbers of a legend have no test of their own.
- Mutations, each of which fails at least one test: a typing that always takes the version as read, or never does; what was asked since not looked at; an edit under way not looked at; a refused text that does not stay, or stays whatever is read or stored; Enter that sends no refused text, or sends one that nobody typed; a field left without a typing that sends; the Label field left as by Enter; one set of versions for both opacities; a dialog opened anew that keeps its place in the list; and one under another that is asked when the browser closes it.

## Validation

- `pnpm check`: green on the final code. Unit suites: 437 files, 7,801 tests passed and 2 skipped; performance suite: 7 files, 32 tests.
- On a fresh smoke stack with Trilibre `main` at `337f3a1`: `pnpm smoke:integration`, 174 of 174 steps, and the GUI specs `arm`, `properties`, `formatting`, and `quick-edits`, 27 flows passed.
- Not run locally: the rest of the GUI suite, which the pull request's CI runs, WebKit and Firefox, and the comparison with Archi's images (`pnpm compare:archi`), as nothing is drawn in another way.

## Known limitations and follow-up

- A colour chosen over one that waits still expects the version as read, so a change of another user that the swatch did not show is overwritten. The swatches hand over no version with a colour, which is older than this pull request. It is reported for an issue of its own.
- The property list of the touch shell sends no text that its row had as read. The text from before an edit that waits, typed again there, does not take that edit back. That is as it was.
- #618 and #619, as in the first review fixes.

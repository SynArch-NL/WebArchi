# Commit summary: an Undo and a Redo give their texts as an edit does (#663)

Handles the fifth review of the agent on pull request #668, which read the change of the [previous commit](commit-summary-663-review-fixes-5.md) again and found one thing.

## Finding

**An Undo or a Redo made the client forget every own text** (P2), also those of labels that it did not change, and the one that a Redo put back. Two sequences, in both shells, while no read of the view shows the edits yet:

- The user edits the label of one figure, then that of another, takes the second back with an Undo, and edits the first again.
- The user takes the edit of a label back with an Undo, makes it again with a Redo, and edits the label again.

The editor began with the text from before the first edit, although the new one is stored. A name that was entered there was refused as someone else's change, and lost; the content of a note went over the user's own text without a word. The previous commit added a case, for edits that wait for another one. The case of edits that were answered before the Undo was there since the texts are kept.

**Fixed at its cause.** An Undo and a Redo are edits too: their operation says which text it gives to which object. The client now keeps that text as it keeps one of an edit, in its place in the order, until a read shows it, and drops it when the step is refused. Nothing has to be forgotten any more, so `stepMade` of the previous commit is gone.

A comparable case came up on the way and is fixed with it: a rename that waits for an Undo compared the name that it reads with the texts known when the editor opened, which are not those that the Undo gives. It compares with those too now.

## Changes

- `apps/web/src/editing/ownTexts.ts`: `stepSent` keeps the texts of an Undo or a Redo, after the edits before it and before those that wait behind it.
- `apps/web/src/editing/EditingContext.tsx`: calls it when a step is sent, and `made` or `notMade` when it is answered. Asking for a step forgets nothing.
- `apps/web/src/views/viewEdits.ts`: the start of a rename also compares with the texts of the steps that it waited for.
- ADR-0014: the bullet on the own texts, and a known limitation.

Both shells use these modules, so the fix holds for both.

## Tests

- `labelEditorEnds.test.tsx`, for a name and a note in both shells: a label edited again after an Undo of another one, when both edits were answered and when both wait for a third; after an Undo and a Redo; after an Undo that waits for another Undo; and after an Undo that is refused. Each holds what the editor begins with, and that the next text is stored.
- `ownTexts.test.ts`: the place of the text of an Undo, and an Undo that is refused. They replace the test of `stepMade`.
- Each of these changes makes the new tests fail: forgetting the texts when a step is asked for, as before; keeping no text of a step; keeping that of a refused one; and leaving out the comparison after the steps.

## Archi

Nothing ported. Archi edits the model itself, so its editor always begins with what is there.

## Validation

- `pnpm check` passes: 9,454 unit and component tests (2 skipped) and the 32 of the performance suite.
- The smoke suite and the GUI suite were not run here: they run in the pull request's CI, with Trilibre at its current `main`.

## Known limitations

- An editor that opens while an Undo of its text waits for the answer of the edit before it begins with the text that the Undo will take back. What the user stores there is stored rightly. ADR-0014 names it, and issue #567 settles it, as an Undo is bound to its edit there from when it is asked for.
- Those of the previous commit.
- WebKit was not tried (#206).

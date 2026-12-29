# Commit summary: the review fixes of two quick changes to parts of one stored value (#570)

The own review of [the change](commit-summary-570-parts-of-a-value.md) had five findings (1 P2, 4 P3), none refuted, all fixed here.

## Findings

1. **Six of the changed controls had no test of two quick changes** (P2, `tests-1`). Fixed: the list of places in `wholeValues.test.tsx` has the derived line colours and the button that sets a default colour back, both in both shells, the default figures of the classic shell, and the relationship types of the ARM settings in the touch shell. Two more callers had none: the default figures of the touch shell and the on/off settings of ARM in the classic shell. The list now has eighteen places, and each of the twelve callers in the tabs and sections of a model's settings fails a test when it builds its value from the read again.
2. **A conflict of one of several objects also ended the following of the others** (P3, `correctness-1`). Fixed: the client forgets only the objects that the answer names (`conflicts`, which `OperationFailure` carried already), or every object of the edit when it names none. A 409 of another kind, such as `ObjectExists`, is about no version and forgets nothing. The method is called `forget` now.
3. **A quick choice was not taken back by the one from before it** (P3, `correctness-2`). Fixed: the default figures and the figure of an object are sent whatever the read shows, and the app-api finds when nothing changes. The same guard stood at the text alignment and the text position, and at the image chosen from the gallery, in both shells. It is gone there too.
4. **The classic properties table still dropped the text from before a change that is not read yet** (P3, `correctness-3`). Fixed by the rule of the other text fields (`model/appliedValue.ts`): a text typed again is no edit only when the cell was opened at rest and nothing was asked of the editing since. An untouched cell stays no edit (issue #632). The sentence of the first summary is corrected.
5. **ADR-0014 said that every Undo and Redo is followed** (P3, `docs-1`). Fixed: it names those of an import as the exception. It also says which objects a conflict is about.

## What a user sees of it

- A press on the figure, the alignment, or the image that shows already sets it on the other selected objects that have another. Before, nothing happened. Archi does the same: its command for each object asks whether that object changes.
- When nothing changes, there is nothing to undo and no message. When someone else changed the object since it was read, such a press meets the usual conflict.

## Tests

- `wholeValues.test.tsx`: the seven more places; eight quick choices, each taken back before the read and chosen when it is stored already; the name and the value of a property in the classic table; and a cell that was not touched, or whose text was typed again at rest. Its app-api names the object of a conflict and tells when nothing changed, as the real one does.
- `editing.test.tsx`: an edit of two objects after a conflict that names one, after one that names none, and after a 409 that is about no version.
- `storedView.ts`, the app-api of the tests of a view, names the object of a conflict too.
- Twenty-seven one-line changes each fail a test: the twelve callers, five of what a refusal forgets, the seven guards, and three of the classic table.

## Validation

- `pnpm check` passes: 8,551 unit and component tests (2 skipped) and the 32 of the performance suite.
- Not run: the smoke suite and the GUI suite, which the pull request's CI runs.

## Archi

Nothing ported.

## Known limitations and follow-up

- The app-api names the first conflicting object of a compound only. When someone else gave several objects back exactly what they held before the user's change, an edit of all of them meets one conflict for each. The components of an open view do not meet this.
- A list (`<select>`) shows the stored value until the read, so the earlier choice cannot be made again before that; its guard stays.

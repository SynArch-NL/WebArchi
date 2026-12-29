# Commit summary: two quick changes to parts of one stored value are both kept (#570)

Closes #570, with the three findings of its comment.

## Scope

Some values are stored as a whole while a control changes a part of them. A second change made before the read after the first was built from the old value. It took the first back without a word, or was refused as a conflict with the user's own change. Now both are kept, and Undo takes them back one by one.

The places, in both shells: the default colours, the default figures, and the derived line colours of a model; its ARM settings; the options of a legend; the line of a plain connection with its arrows; and the font with its colour in the font dialog, after a font colour chosen in the swatch. The issue names the first, the legend, and the connection; the others were found by looking for more.

The comment of the issue adds two things, which are here too:

- A default colour of the model is a conflict when someone else changed the model while the colour was being chosen, as for the colours of figures (issue #596).
- In the property list of the touch shell, the text from before a change that is not read yet takes that change back.

## Main changes

- `packages/editing/src/own-versions.ts`: the client keeps, beside the versions that it follows, what its own edits left of these values (`Wholes`), as one record per version, and gives it with the version to expect (`left`). An Undo and a Redo are followed for every object, no longer only for views and their components. A conflict ends the following to the version that the refused edit expected (`forgetNamed`), also a conflict of a dry run.
- `apps/web/src/editing/EditingContext.tsx`, `packages/editing/src/command-stack.ts`: `run` takes an operation, or what makes it when its turn comes (`EditInTurn`).
- The callers, each a module that both shells share: `model/appearanceDefaults.ts`, `model/armSettings.ts`, `views/componentEdits.ts`, and `views/styleControls.ts`. A control now says what it changes of the value, and not what the whole value becomes. The tabs of the classic shell and the sections of the touch shell pass that on.
- `packages/editing/src/property-rows.ts`, `touch/PropertyList.tsx`: the text of a property is sent also when the row had it as read. The app-api finds when nothing changes. The classic table asked its own question before that, so there the text from before a change still took nothing back, which [the review fixes](commit-summary-570-parts-of-a-value-review-fixes.md) mend. It changes for a selection of several objects too: one that had the text already is in the edit, as for every other field of several objects.
- [ADR-0014](../adr/0014-operations-api.md) has the decision with what was not chosen. The row of issue #304 in the [index](../adr/README.md) is now about whole lists of properties alone. `docs/testing.md` names the tests.

No Archi source was ported.

## Tests

- `apps/web/test/wholeValues.test.tsx`: eleven places, each with a first change that is not answered yet, not read yet, undone, refused, or without an answer (stored or not), a change by someone else between the two, and an object that someone else gave back what it held. The app-api of the test keeps the values as they are stored and refuses an edit that expects another version. Then a selection of two legends, a default colour chosen over a change by someone else in both shells, and the property list of the touch shell.
- `packages/editing/test/whole-values.test.ts`: what the own edits leave of each kind of value, and until when.
- `mainTab.test.tsx`: the second quick change of the ARM settings, which was held to the conflict before, keeps the first. `editing.test.tsx`: a dry run meets one conflict at most. `property-rows.test.ts`: the text that a row had as read is sent.

## Validation

- `pnpm check` passes: 8,473 unit and component tests (2 skipped) and the 32 of the performance suite.
- The smoke suite passes on a fresh stack with Trilibre `main` at `4dbfd38`: 174 of 174 steps, and the GUI specs `arm`, `formatting`, `quick-edits`, `touch-shell-model`, `touch-shell-style`, and `touch-shell-views`: 54 passed, 1 skipped.
- Eighteen mutations each fail a test: nine of what the client keeps and ends (`own-versions.ts`, `EditingContext.tsx`), eight of the callers, and one of the text of a property.
- Not run: the rest of the GUI suite, which the pull request's CI runs.

## Known limitations and follow-up

- A whole list of properties stays as issue #304 decided: New Multiple, and the removal or the move of several properties, are refused with a message right after another change of the properties, and the first change stays.
- When someone else gives an object back exactly what it held before the user's change, the user's next edit of it is refused once. The one after it goes through. The components of an open view do not meet this.

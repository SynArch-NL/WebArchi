# Commit summary: the second review fixes of a panel in which nothing can be changed (#596)

The fourth own review of the pull request for #596, of [the fixes of the third](commit-summary-596-panel-keeps-content-read-only-review-fixes.md). Seven findings stood after the check of each: six P2 and one P3. Six are fixed, and one is behaviour that stays and is now said.

## Scope

What was left in a panel that waits for its next answer, in the moment after that answer; the version that a colour is sent at; and what counts as known of the model while its read has an error.

## Main changes

- **What was left counts as "the user went to something else"** (`apps/web/src/model/leaving.ts`). When its field goes after the answer, it applies if its value stands, whatever takes the field away and without waiting for an edit that is under way. So a cell applies as another one is opened. Whether the value stands is asked with the stored value of the field's own render.
- **An edit of the rows ends the open cell first** (`PropertiesTab.tsx`): New, New Multiple..., Remove, and the sort. In normal use the press has done so by its blur. A double click in an open cell chooses a word, and does not open the cell again over what is typed.
- **F2 on another row applies the name that was being typed** (`treeRename.ts`), also when its row was scrolled out of sight. When the app-api finds that object gone, the notice is that of a dropped text.
- **A colour is sent at the versions of when it was chosen,** as a text and a number are, in both shells (`colourPicker.ts`, `styleControls.ts`). A change by someone else that the swatch did not show, such as of another selected figure, is a conflict and is not overwritten. The five colours of a figure make their edit in one place now.
- **Back and Escape tell of a text that was left and still waited** in the touch shell. One function gives a field up, for them and at the answer.
- **An own edit that is answered while the model's read has an error** does not count as what was read of the model (`EditingContext.tsx`). So the model's answer after it has everything read again when someone else changed something meanwhile.

The default colours of the model go on taking the version of the last read: the edit sends all of them, as they were read then.

The second point of [the comment on #570](https://github.com/SynArch-NL/WebArchi/issues/570#issuecomment-8128258869), a colour that is chosen over one that waits, is settled by this for the colours of a figure and a connection.

No Archi source was ported.

## Findings

1. **After an outage, an own edit that was answered before the model hid what someone else changed meanwhile** (P2). Fixed.
2. **A cell that was left was dropped, though its value stood, as the user opened another cell or pressed New** (P2). It applies, and before New.
3. **F2 on another row dropped a name that would still apply, also in normal use when its row was out of sight** (P2). It applies.
4. **With several figures selected, a colour that was left replaced one that someone else stored for another of them** (P2). It is a conflict.
5. **Back threw away a text that was left in a waiting sheet, without a notice** (P2). The notice tells, also for Escape.
6. **A text that was left is refused when anything else of its object was changed meanwhile** (P2). This stays: it is sent at the version that it was typed on, so the change is a conflict with its message, as in normal use. [ADR-0016](../adr/0016-end-user-authentication-and-https.md) and the header of `leaving.ts` say so.
7. **A default colour of the model that was left was judged by the colour of the item chosen next** (P3). It is judged by its own.

## Tests

- `keptWaits.test.tsx`: a cell that was left, as the user goes to another cell, to the name of its row, to New, New Multiple..., Remove, and the sort, each while an edit elsewhere is under way; a double click in a cell; a default colour of the model as another item is chosen; and a rename as another row is renamed: with the row in sight, scrolled out of it, not in the answer, and gone.
- `leaving.test.tsx`: a colour for two figures in both shells; a text whose object got another version; and back and Escape.
- `answeredAgain.test.tsx`: an own edit before the model's answer.
- `appliedValue.test.tsx`: the version that an edit expects, now for a swatch too; `colourPicker.test.tsx`: also for a choice that is reported without a move.
- Mutations: 31 one-line changes, which take out the parts of the changes above one at a time. Each fails a test.

## Validation

- `pnpm check` passes: 8,128 unit and component tests (2 skipped) and the 32 of the performance suite.
- The smoke suite on a fresh smoke stack with Trilibre `main` at `337f3a1`: 174 of 174 steps. The GUI specs `properties`, `formatting`, `touch-shell-sheet`, and `touch-shell-style`: 35 of 35 flows, on the desktop and the three touch projects.
- Not run: the other GUI specs, which run in the pull request's CI; WebKit; a screen reader; and the comparison with Archi's images, as nothing is drawn in another way.
- After these runs only this summary changed.

## Known limitations and follow-up

- **In the touch shell, New pressed while a property that was left still waits** for an edit elsewhere is stored first. The property is then a conflict, with its message.
- **Escape in a cell of the classic table or in a rename** cancels what is typed there without a notice, also when it was left and waits: it is the key that throws that text away, and the editor still shows it.
- The other limitations are those of the summaries before.

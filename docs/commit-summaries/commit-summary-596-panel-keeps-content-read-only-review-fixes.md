# Commit summary: the review fixes of a panel in which nothing can be changed (#596)

The third own review of the pull request for #596, of the commit that carries out [the owner's decision](commit-summary-596-panel-keeps-content-read-only.md). Nine findings stood after the check of each: eight P2 and one P3. All nine are fixed.

The branch has the branch of #573 (pull request #616) merged in, with the notice of a dropped text of #571 (pull request #620).

## Scope

What becomes of what a user leaves in a panel that waits for its next answer, what ends that waiting, and the tests that were missing.

## Main changes

- **One rule for what was left while the panel waited**, in `useLeaving` of `apps/web/src/model/leaving.ts`: a field by a blur or Enter, the choice of a colour picker, a cell of the classic Properties tab, and a name in the filtered model tree. It is done with once the panel is read again:
  - it applies then, once, when the stored value is still the one that it was typed or chosen over, and at the version that it was typed on, so that another change of the same object is a conflict with its message, as in normal use;
  - otherwise it is dropped with the notice of #571, and the stored value shows: someone else changed the value, or the user did elsewhere, or the object is gone or not for the user any more.
- While an edit of the user is under way, the rule waits for it and its reads, as it can be of the same value. What is typed on meanwhile is no longer left.
- A field that still has the focus goes on being typed in. What is typed when the user goes to something else before the answer is dropped with the notice. Nothing is sent while the panel waits.
- What is no edit, such as a text that was typed back, ends as it is left, and nothing is told.
- `apps/web/src/model/appliedValue.ts` tells of a value whether it was left and whether the one below it still stands. The cell and the rename tell the same of theirs. The two places that applied a cell or a name when the next one was opened are gone.
- **The rename in the classic model tree leaves by the same module** (`apps/web/src/model/treeRename.ts`). So a name that is typed as the tree goes, as by the browser's Back, applies like that of a field; it was lost without a word before.
- **A menu that closes because its panel waits stays closed** (`apps/web/src/menu/MenuButton.tsx`), for every chooser.
- **The last change that an edit puts in the cached model**, or in the list of models, leaves a read that failed as it is (`apps/web/src/editing/EditingContext.tsx`).
- **The question whether to open many views goes on** (`GoesOn` of `apps/web/src/KeptContent.tsx`), without a second note.

No Archi source was ported.

## Findings

1. **A menu opened again by itself with the next answer, took the focus, and turned a key into an edit** (P2). It closes for good.
2. **A text or a colour that was left stayed pending, and was sent later over a newer edit of the user** (P2). It is done with at the answer.
3. **A chosen colour replaced one that someone else stored meanwhile** (P2). It is dropped with the notice.
4. **New and Remove dropped the text of a cell without a message** (P2). The cell applies at the answer, so before them.
5. **A name in the filtered tree was lost when the user went on after the answer** (P2). It applies at the answer.
6. **The model's own sheet could be edited after any edit elsewhere, without having been read** (P2). It waits until the read is answered.
7. **No test held that a panel goes on once the part whose read failed has gone** (P2), and
8. **four places that wait had no test** (P2): New ▸ and Paste in the filtered tree, and both kinds of rows in the picker of Add…. They have one each. The statement about the mutations in the summary before is corrected.
9. **The question of opening many views waited, though it edits nothing** (P3). It goes on.

## Tests

- `leaving.test.tsx`: each kind of field in both shells, left or not, with the user going on before the answer, an answer with the same value, and one with a value of someone else. Then what was left beside an edit that is under way, over a value that was applied just before, and for a user who may only read or an object that is gone.
- `keptWaits.test.tsx`: the same for a cell and a rename; the menus; the model's sheet; the part of a panel that is left; New ▸ and Paste; and the question.
- `keptPlaces.test.tsx`: the rows of the picker of Add….
- `touch-shell-sheet.spec.ts`: a text whose field is left while the sheet waits, which applies with the answer.
- Mutations: 45 small changes of what this commit adds and of the places of the findings 7 and 8. Each fails a test.

## Validation

- `pnpm check` passes: 8,177 unit and component tests (2 skipped) and the 32 of the performance suite.
- The smoke suite on a fresh smoke stack with Trilibre `main` at `337f3a1`: 174 of 174 steps. The GUI specs `properties`, `touch-shell-sheet`, `formatting`, and `touch-shell-style`: 35 of 35 flows, on the desktop and the three touch projects.
- Not run: the other GUI specs, which run in the pull request's CI; WebKit; and a screen reader.
- After these runs only this summary changed.

## Known limitations and follow-up

- **A name that is still being typed in the filtered tree** goes without a notice when its row is not in the next answer, as that of a rename does without a failed read. The notice comes when the tree goes or another row is renamed.
- The other limitations are those of [the summary of what waits](commit-summary-596-panel-keeps-content-read-only.md).

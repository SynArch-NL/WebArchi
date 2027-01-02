# Commit summary: a model that is opened again shows what was answered only then, in the model tree too (#423)

Closes #423.

## Scope

A user closes a model while an edit, an Undo, or a Redo is under way or waits, and opens it again. Pull request #583 had the reads that the query cache knows read again after the last answer. What was left is everything that hears of a change only from the editing that it stands in. The editing of the model opened again had not asked for the edit, so the model tree kept the state from before it.

Now the closed editing hands over what the answers changed to the one that has the model open. With no workbench open, nothing more is read than before.

## What heard of a change only through the editing

Looked up in both shells. They share one editing, above the shell (ADR-0020), so the fix has no counterpart to change.

- **The model tree of the classic shell** reads its folders itself and follows the stale counts. It is read again now.
- **The folders of the touch shell** (`Browse.tsx`), its search, its sheets, and its views follow the query cache, so they were read again since #583. They wait now while a gesture is under way, which they did not.
- **A gesture that depends on every child of a container** (Order ▸, Delete from View (keep children), a nesting, a drop) asks the editing whether an object came (`childrenMayDiffer`). It counts a new object that an edit of the closed workbench brought now, from the answer on; one that was nested counts since the review (`commit-summary-423-review-fixes.md`).
- **A view that opens** asks the editing when the last edit was answered (`ModelEdits`). One that opens before the read waits for it now.
- **A field of the Properties and of the details sheet** that keeps a text that was refused gives way once something is read again (the revision of the editing). It does so now too.

The names that the user's own edits gave (`OwnTexts`) and the last change that is known (`KnownChange`) are kept per model already. The history, the notices, and the versions of the open editing stay its own.

## Changes

- `apps/web/src/editing/openEditing.ts` (new): which editing has a model open now, by the query client and the model, and what it hears from one that has ended.
- `apps/web/src/editing/EditingContext.tsx`: an editing says that it has the model open from its beginning to its end. One that ended hands over what its edits changed after their last answer, a refusal or a lost answer that has everything read again, and at each answer that objects may have come. The open one reads it as another tab's change: once, when its own edits and gestures leave the reads free.
- `apps/web/src/editing/staleReads.ts` (new): what is stale and how two such sets go together, which three places need now. It was written out in two of them.
- ADR-0014 has the rule with what was not chosen. Its two known limitations that named this issue now say what is left of them: an edit of the closed model is not known until it is answered. It has a third one in the new bullet: what such an edit changed may be read twice. `docs/testing.md` names the tests.

No Archi source was ported. Archi's edits are made at once, and its command stack goes with the model as that is closed (`EditorModelManager.closeModel`).

## Tests

- `apps/web/test/modelOpenedAgain.test.tsx` (new, 12 tests):
  - for the model tree and for the folders of the touch shell: with an edit under way and one that waits, nothing is read at the first answer, and each folder shown is read once after the last, with nothing to undo and no notice; they wait for a gesture that is under way; after a refusal that says that the model changed they are read at once, and once;
  - the second edit is sent in the name of the stream that is open by then, so that the app-api does not tell of it;
  - a move has its own view read alone; a model that was closed and opened twice tells the last one;
  - Order ▸ counts an object that came before the view has read it, and a view that opens before that read is still being read; both after an answer and after one that was lost.
- `apps/web/test/openEditing.test.ts` (new, 2 tests): by client and model, and an editing that ends late takes no other one away.

On the code of `main`, 9 of the 12 fail. The other three hold what stays: the touch shell's folders after the last answer and after a refusal, and the move. Each of these changes makes at least one test fail: a last answer, a refusal, or the objects that came (after an answer, and after a lost one) not handed over; a view that opens not told of the answer, or not of the refusal; handing over at each answer; every view read in place of the one that the move was made in; and reading without waiting for the gesture.

## Validation

- The full check passes (`pnpm generate:check`, `pnpm format:check`, `pnpm docs:check`, `pnpm depcruise`, `pnpm typecheck`, `pnpm lint`, `pnpm test`, and `pnpm test:performance`): 10,042 tests passed and 4 skipped, and the 32 of the performance suite.
- Not run: the smoke suite and the GUI flows, so there is no Trilibre commit to name. The pull request's CI runs both. No step or flow of them closes a model with an edit under way and opens it again, so none had to change.
- Not tried in a browser against a slow app-api.

## Known limitations and follow-up

- Until an edit of the closed workbench is answered, the model opened again does not know of it: it shows what is stored, and a view that opens does not wait for it, as it does for an edit of the open workbench (#587, #599). ADR-0014 has this.
- Of an edit that was sent before the model was closed, the event stream of the model opened again tells as well. What it changed may then be read twice, as the view was before this change.

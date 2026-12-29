# Commit summary: a view that opens starts from what the edits of the model left (#599, #587)

Closes #599. It builds #587 but for one case: a workbench that is closed and opened again on the same model, which #587 puts with #423.

## Scope

A view that was closed and opened again, or that the other shell took over, showed its last read and knew nothing of the edits made before. Now it is still being read until it has a read that shows all that the edits of the model left, wherever they were made: in the view before it closed, in another view, in the model tree, or by an Undo or a Redo. So a gesture there is made on the view as it is stored. A view that was read after the last edit shows that read at once, as before.

The owner of the repository decided on 2026-12-29 that every edit of the model holds back every view that opens (#587, option 2), and not only the edits that the view itself had made. An edit may change what a view shows from anywhere, such as the ends of a connection or the type of an element, and a view that waits for all of them needs to know none of them.

## Main changes

- **What a view that opens waits for is in one place** (`ModelEdits` of `modelEdits.ts`, one for the editing of a model): every edit that is under way or waits, and when the last one was answered. An edit counts from when it is asked for, and an Undo or a Redo from when it is handed over to the command stack, as nothing of it is stored before that.
- **A view that opens** (`useStarted` in `viewScene.ts`, for both shells) has no scene before it has such a read. It shows "Reading the view…" until then, also when an edit from before is handed over after the read was taken and before the view is drawn (`startLater`), as moves by the keys are that a change of shell ends.
- **An open view goes by its own edits and the Undos and Redos,** as before (`ViewReads`). The Undos and Redos are counted once for all open views (`EditsMade`), from when they are handed over, and a view that opens while one has not ended follows it as an open view does (`historySteps.ts`).
- **A read under way that began after the last answer** has all that the view waits for, so it is not started again (`readViewUnless`). Before, a view that dropped a read gave up every read under way.
- **A gesture that only adds objects does not hold the view back while it waits for what it adds.** A paste counts from when it has its copy, and a drop from the model tree from when it has read its relationships. It changes nothing that a view shows, and what it waits for may have no end of its own, such as a question in another view.
- **An edit that waits in a view that asks a question behind another tab does not either** (#573), nor what waits behind it: nothing of it is stored, and the user may want to look in the view that opens before they answer.
- **A Cut that waits for its copy** counts from when it is asked for (`takesAway` of `placeInOrder`), as it takes away what the view shows. Otherwise an object nested in the view opened again was deleted with what was cut.
- **A read that fails** while the view waits for one to start from is asked for again after a moment, as after an answer that was lost.
- **An edit that a view hands over after it closed** holds the reads of the open views no longer: its guard released them only when the view closed, not when it was made after that.
- **Each opening of a view has its own group of edits** in the command stack (`viewGroup`), so a paste or a drop of the closed view that is refused drops no edit made in the view opened again.
- **While an Undo waits for its turn,** the open views show what someone else changes. They showed no read then, which ADR-0014 had as a known limitation.
- ADR-0014 has the rule as a bullet of its own, with the owner's decision, and lost the limitations that named #587 and #599. ADR-0008 and `docs/testing.md` refer to it.

No Archi source was ported. Archi's commands change the model at once, so a diagram that is opened again there has every edit; the web waits for the answer and one read.

## Tests

- `viewOpenedAgain.test.tsx` (new, 46 tests), over the view as stored:
  - after a drag, its Undo, and its Redo, answered and not read; after an Undo or a Redo asked for once the view was closed; a read that fails and is asked for again; a read under way that is not started again;
  - Delete from View (keep children) after a nesting that is under way, that is not read, and that waited as the view closed; no second connection of a relationship; a drag that waited behind a paste; a Cut that waited for its copy; an edit that changes nothing or is refused;
  - after an edit made elsewhere, in another view or outside the views, under way or answered and not read, refused, or one that changes nothing; what it moved is where a gesture starts, which is no conflict;
  - at once while a paste waits for its copy and while a drop waits for its relationships, with what the view does with its own edits as such an edit is handed over, answered, refused, or loses its answer; at once with nothing made since its last read;
  - in the touch shell, and from each shell to the other, after moves by the keys that were sent and that were not.
- `unseenQuestions.test.tsx`: a view that opens while another asks a question out of sight waits until the question is asked and no longer, also with an edit that waits behind it; one opened while an Undo waits shows itself, reads what someone else changed, and makes a gesture only after the Undo.
- `modelEdits.test.ts` (new), `historySteps.test.ts`, and `view-reads.test.ts`: what a view that opens waits for, which views follow a step, and what counts for the reads of which view.
- Two tests of `relationshipsBefore.test.tsx` used a view opened again as another view. They make their relationship in another view now. Two of `addedObjects.test.tsx` make their gesture once the view opened again shows itself; what they expect of it is the same.

The tests of a nesting make their gesture on the first scene that the view shows, whatever that is. On the code from before, they fail at what is stored: the nested object is deleted, and the relationship has two connections.

## Validation

- All 3,244 tests of the web and the editing package pass, with the type check, the linter, and the check of the documents.
- Not run on this state: the full `pnpm check`, the smoke suite, and the GUI flows, which follow before the pull request is ready or in its CI. Before the owner's decision, the smoke suite passed with Trilibre `main` at `7ef01d0`: 174 of 174 steps.

## Known limitations and follow-up

- After an edit, an Undo, or a Redo anywhere in the model, a view that was read before it opens with one new read, also when nothing in it changed. That is the price of the owner's choice.
- An edit that waits, and not behind a question out of sight, keeps every view that opens at "Reading the view…" for as long as it waits: a nesting whose relationships are never answered (#574), or a drag behind a paste whose copy waits.
- A workbench that is closed and opened again on the same model has an editing of its own, which does not know what was under way in the one before: #423.

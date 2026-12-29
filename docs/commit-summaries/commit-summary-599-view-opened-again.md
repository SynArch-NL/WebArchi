# Commit summary: a view that opens starts from what the edits of the model left (#599, #587)

Closes #599. It builds #587 but for one case: a workbench that is closed and opened again on the same model, which #587 puts with #423.

## Scope

A view that was closed and opened again, or that the other shell took over, showed its last read and knew nothing of the edits made before. Now it is still being read until it has a read that shows all that the edits of the model left, wherever they were made: in the view before it closed, in another view, in the model tree, or by an Undo or a Redo. So a gesture there is made on the view as it is stored. A view that was read after the last edit shows that read at once, as before.

The owner of the repository decided on 2026-12-29 that every edit of the model holds back every view that opens (#587, option 2), and not only the edits that the view itself had made. An edit may change what a view shows from anywhere, such as the ends of a connection or the type of an element, and a view that waits for all of them needs to know none of them.

## Main changes

- **What a view that opens waits for is in one place** (`ModelEdits` of `modelEdits.ts`, one for the editing of a model): every edit that is under way or waits, and when the last one was answered. An edit counts from when it is asked for, also while its gesture still reads or asks, as a connection drawn does and a Cut that waits for its copy, and an Undo or a Redo from when it is handed over to the command stack, as nothing of it is stored before that.
- **A view that opens** (`useStarted` in `viewScene.ts`, for both shells) has no scene before it has such a read. It shows "Reading the view…" until then, also when an edit from before is handed over after the read was taken and before the view is drawn (`startLater`), as moves by the keys are that a change of shell ends.
- **An open view goes by its own edits and the Undos and Redos,** as before (`ViewReads`). The Undos and Redos are counted once for all open views (`EditsMade`), from when they are handed over, and a view that opens while one has not ended follows it as an open view does (`historySteps.ts`).
- **A read under way that began after the last answer** has all that a view that opens waits for, so it does not start another.
- **A gesture that only adds objects does not hold the view back while it waits for what it adds.** A paste counts from when it has its copy, and a drop from the model tree from when it has read its relationships. It changes nothing that a view shows, and what it waits for may have no end of its own, such as a question in another view.
- **An edit that waits in a view that asks a question behind another tab does not either** (#573), whether it was made there or outside the views: nothing of it is stored, and the user may want to look in the view that opens before they answer. A gesture of another view that waits for it does.
- **A read that fails** while the view waits for one to start from is asked for again after a moment, as after an answer that was lost.
- **An edit that a view hands over after it closed** holds the reads of the open views no longer: its guard released them only when the view closed, not when it was made after that.
- **Each opening of a view has its own group of edits** in the command stack (`viewGroup`), so a paste or a drop of the closed view that is refused drops no edit made in the view opened again.
- **While an Undo waits for its turn,** the open views show what someone else changes. They showed no read then, which ADR-0014 had as a known limitation.
- ADR-0014 has the rule as a bullet of its own, with the owner's decision, and lost the limitations that named #587 and #599. ADR-0008 and `docs/testing.md` refer to it.

No Archi source was ported. Archi's commands change the model at once, so a diagram that is opened again there has every edit; the web waits for the answer and one read.

## Tests

- `viewOpenedAgain.test.tsx` (new, 53 tests), over the view as stored:
  - after a drag, its Undo, and its Redo, answered and not read; after an Undo or a Redo asked for once the view was closed; a read that fails and is asked for again; a read under way that is not started again;
  - Delete from View (keep children) after a nesting that is under way, that is not read, and that waited as the view closed; no second connection of a relationship; a drag that waited behind a paste; a Cut that waited for its copy; a connection drawn that still read its relationships, or asked as the view closed; a gesture that a refusal or a lost answer dropped; an edit that changes nothing or is refused;
  - after an edit made elsewhere, in another view or outside the views, under way or answered and not read, one that waits itself, one that marks no read of the view stale, one that is refused, or that changes nothing; what it moved is where a gesture starts, which is no conflict;
  - at once while a paste waits for its copy and while a drop waits for its relationships, with what the view does with its own edits as such an edit is handed over, answered, refused, or loses its answer; at once with nothing made since its last read;
  - in the touch shell, and from each shell to the other, after moves by the keys that were sent and that were not.
- `unseenQuestions.test.tsx`: a view that opens while another asks a question out of sight waits until the question is asked and no longer, also with an edit that waits behind it, but does wait for that edit once it is handed over; one opened while an Undo waits shows itself, reads what someone else changed, and makes a gesture only after the Undo.
- `modelEdits.test.ts` (new), `historySteps.test.ts`, and `view-reads.test.ts`: what a view that opens waits for, which views follow a step, and what counts for the reads of which view.
- Two tests of `relationshipsBefore.test.tsx` used a view opened again as another view. They make their relationship in another view now. Two of `addedObjects.test.tsx` make their gesture once the view opened again shows itself; what they expect of it is the same.

The tests of a nesting make their gesture on the first scene that the view shows, whatever that is. On the code from before, they fail at what is stored: the nested object is deleted, and the relationship has two connections.

On the code of `main`, 44 of the 53 tests of `viewOpenedAgain.test.tsx` fail; the others hold what stays. Each of these changes makes at least one test fail:

- an edit of a view, or a gesture that reads or asks first, that does not count, that never ends (sent, given up, dropped by a refusal, or made in a view that takes no change), that counts although it only adds objects, or that counts without the view that it waits in;
- an edit elsewhere that does not count from when it is asked for or once it is handed over, that never ends, or that counts without the views that it is behind or goes on waiting behind them; an Undo that does not count or never ends; an answer that is not kept, or not after a failure;
- a view that opens and never looks at once, never hears that an edit ended or that a question is asked, never reads, reads again although a read under way will do, is drawn without a last look, or joins no step that has not ended;
- a failed read that is not asked for again, one group for all openings of a view, and the holds of an edit made after the close that stay.

## Validation

- `pnpm check` passes, with `main` at `da6638ac` merged in: 8,904 unit and component tests (2 skipped) and the 32 of the performance suite; three tests were added after it, and pass.
- The smoke suite passes with Trilibre `main` at `7ef01d0`: 174 of 174 steps. So do the 33 GUI flows of the views, the choice of a shell, the live updates, the redraw, and the touch shell's views, edits, and questions.
- The review of the pull request after the owner's decision: three P2 and six P3. Eight are fixed here, among them the connection drawn that did not count; one is recorded as a limitation, ARM's settings. A second review of those fixes found no fault in the code, and two ways in which a gesture ends that no test held (P2), which have one now.
- Not run: the rest of the GUI suite, which the pull request's CI runs, and a flow in a browser that closes a view and opens it again under a held answer.

## Known limitations and follow-up

- After an edit, an Undo, or a Redo anywhere in the model, a view that was read before it opens with one new read, also when nothing in it changed. That is the price of the owner's choice.
- An edit that waits, and not behind a question out of sight, keeps every view that opens at "Reading the view…" for as long as it waits: a nesting whose relationships are never answered (#574), a connection drawn that reads them, or a drag behind a paste whose copy waits.
- Right after a change of ARM's settings or the fill colours, a view that opens shows with the old ones until the model is read, as an open view does.
- A workbench that is closed and opened again on the same model has an editing of its own, which does not know what was under way in the one before: #423.

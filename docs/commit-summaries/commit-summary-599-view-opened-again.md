# Commit summary: a view that opens starts from what its edits left (#599, #587)

Closes #599. It builds #587 but for one case: a workbench that is closed and opened again on the same model, which #587 puts with #423.

## Scope

A view that was closed and opened again, or that the other shell took over, showed its last read and knew nothing of the edits made in it before. Now it is still being read until it has a read that shows all that those edits left, and every Undo and Redo with them. So a gesture there is made on the view as it is stored. A view of which nothing was answered since its last read shows that read at once, as before.

## Main changes

- **One rule in one place.** What is under way and what was answered was known by the view that showed it (`ViewReads`). The editing of the model keeps it now, one for each view (`MadeOfView`, from `madeOfView` of `EditingContext.tsx`), so it outlives the view and the shell. Whether an editor takes no change, after an answer that was lost, stays its own (`ViewReads`): an edit of the closed view does not hold back the view opened again, nor the other way round. Nothing is counted per kind of edit: an own edit, a nesting and its connections, and an edit that waits in the order of the closed view all count by the guard that they had already.
- **A view that opens** (`useStarted` in `viewScene.ts`, for both shells) has no scene before it has such a read. It shows "Reading the view…" until then, also when an edit from before is handed over after the read was taken and before the view is drawn (`startLater`), as moves by the keys are that a change of shell ends.
- **A read under way that began after the last answer** has all that the view waits for, so it is not started again (`readIfMissed`). Before, a view that dropped a read gave up every read under way.
- **An Undo and a Redo** count for every view, open or not, from when they are handed over to the command stack (`historySteps.ts`), in one `MadeOfView` that all views share. A view that opens while one has not ended follows it as an open view does.
- **A gesture that only adds objects does not hold the view back while it waits for what it adds.** A paste counts from when it has its copy, as in an open view. A drop from the model tree that still reads its relationships as its view closes counts from when it is handed over (`letReadsGo` in `viewEdits.ts`), and so does a paste behind it that gets its copy after the close. What they wait for may have no end of its own, such as a question in another view. The view shows itself at once meanwhile, as it is stored.
- **A read that fails** while the view waits for one to start from is asked for again after a moment, as after an answer that was lost.
- **A Cut that waits for its copy** counts from when its view closes (`takesAway` of `placeInOrder`), as it takes away what the view shows. Otherwise an object nested in the view opened again was deleted with what was cut.
- **Each opening of a view has its own group of edits** in the command stack (`viewGroup`), so a paste or a drop of the closed view that is refused drops no edit made in the view opened again.
- **While an Undo waits for its turn,** the open views show what someone else changes. They showed no read then, which ADR-0014 had as a known limitation.
- ADR-0014 has the rule as a bullet of its own, and lost the limitations that named #587 and #599. ADR-0008 and `docs/testing.md` refer to it.

No Archi source was ported. Archi's commands change the model at once, so a diagram that is opened again there has every edit; the web waits for the answer and one read.

## Tests

- `viewOpenedAgain.test.tsx` (new, 40 tests), over the view as stored:
  - after a drag, its Undo, and its Redo, answered and not read; after an Undo or a Redo asked for once the view was closed, under way and answered; after an Undo that is refused; a read that fails, also after an answer that was lost, and is asked for again, which it is not in a view that shows or that is read for the first time; a read under way that is not started again;
  - Delete from View (keep children) after a nesting that is under way, that is not read, and that waited as the view closed; no second connection of a relationship; a drag that waited behind a paste, whose copy comes or fails; a Cut that waited for its copy, which comes or fails; an edit that changes nothing or is refused;
  - at once while a paste waits for its copy, which comes or fails, and while a drop waits for its relationships; also a paste behind a drop, copied before or after the view is opened again; what the view does with its own edits as such an edit is handed over, answered, refused, or loses its answer, and what such an edit does when one of the view loses its answer;
  - at once with nothing made, with an edit in another view, and with one outside the views;
  - in the touch shell, and from each shell to the other, after moves by the keys that were sent and that were not.
- `unseenQuestions.test.tsx`: a view opened while an Undo waits for an answer in another view shows itself, reads what someone else changed, and makes a gesture only after the Undo.
- `historySteps.test.ts` and `view-reads.test.ts`: which views follow a step, and what counts for the reads of which view.
- Two tests of `relationshipsBefore.test.tsx` used a view opened again as another view. They make their relationship in another view now. Two of `addedObjects.test.tsx` make their gesture once the view opened again shows itself; what they expect of it is the same.

The tests of a nesting make their gesture on the first scene that the view shows, whatever that is. On the code from before, they fail at what is stored: the nested object is deleted, and the relationship has two connections.

On that code, 31 of the 40 tests of the new file fail; the others hold what stays. Each of these changes makes at least one test fail: the reads kept by each editor again, Undo and Redo that do not count or count from when they are asked for, a view that does not follow a step that has not ended, a view that shows itself at once, one that never does, no read after one that was dropped or after an edit that ended, a read under way that is started again, a view that says nothing while it waits after all, a drop that counts while it reads or that never counts again, no waiting edit that counts, one group for all openings of a view, a Cut that does not count from the close on or that never ends, and a paste that counts from when it gets its copy after the close.

## Validation

- `pnpm check` passes: 8,758 unit and component tests (2 skipped) and the 32 of the performance suite.
- Before the fixes of the last two reviews, the smoke suite passed with Trilibre `main` at `7ef01d0`: 174 of 174 steps.
- On the same state, the GUI flows of what the change touches: 65 passed and 2 skipped as they are for a mouse, of `diagram-editing`, `quick-edits`, `redraw`, `shell-choice`, `live-updates`, `views`, `connections`, `quick-add`, and the touch shell's `edits`, `views`, `many-views`, and `questions`.
- Three independent reviews before the pull request, the later two of the state after the fixes of the one before: three P2 and four P3, two P2 and two P3, and one P2 and one P3. All are fixed here.
- Not run: the smoke suite and the GUI flows on the last state, and the rest of the GUI suite, which the pull request's CI runs, and a flow in a browser that closes a view and opens it again under a held answer.

## Known limitations and follow-up

- A workbench that is closed and opened again on the same model has an editing of its own, which does not know what was under way in the one before: #423.
- After an Undo or a Redo anywhere in the model, a view that was read before it opens with one new read, also when the step changed nothing in it.
- An edit that changes what the view shows and that waits as the view closes keeps the view that opens at "Reading the view…" for as long as it waits: a nesting whose relationships are not answered (#574), a drag behind a paste whose copy waits for a question in another view, or a Cut that waits for such a copy. Without it, Delete from View (keep children) would delete the nested object, which is what #587 reports.

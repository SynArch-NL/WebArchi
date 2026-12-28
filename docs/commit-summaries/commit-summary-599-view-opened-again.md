# Commit summary: a view that opens starts from what its edits left (#599, #587)

Closes #599. It builds #587 but for one case: a workbench that is closed and opened again on the same model, which #587 puts with #423.

## Scope

A view that was closed and opened again, or that the other shell took over, showed its last read and knew nothing of the edits made in it before. Now it is still being read until it has a read that shows all that those edits left, and every Undo and Redo with them. So a gesture there is made on the view as it is stored. A view of which nothing was answered since its last read shows that read at once, as before.

## Main changes

- **One rule in one place.** What is under way and what was answered was known by the view that showed it (`ViewReads`). The editing of the model keeps it now, one for each view (`viewReads` of `EditingContext.tsx`), so it outlives the view and the shell. Nothing is counted per kind of edit: an own edit, a nesting and its connections, and an edit that waits in the order of the closed view all count by the guard that they had already.
- **A view that opens** (`useStarted` in `viewScene.ts`, for both shells) has no scene before it has such a read. It shows "Reading the view…" until then.
- **An Undo and a Redo** count for every view, open or not, from when they are handed over to the command stack (`historySteps.ts`), in one `ViewReads` that all views share. A view that opens while one has not ended follows it as an open view does.
- **A gesture that reads before its edit is known,** such as a paste that waits for its copy, counts from when its view closes until its turn went by (`viewEdits.ts`).
- **While an Undo waits for its turn,** the open views show what someone else changes. They showed no read then, which ADR-0014 had as a known limitation.
- ADR-0014 has the rule as a bullet of its own, and lost the limitations that named #587 and #599. ADR-0008 and `docs/testing.md` refer to it.

No Archi source was ported. Archi's commands change the model at once, so a diagram that is opened again there has every edit; the web waits for the answer and one read.

## Tests

- `viewOpenedAgain.test.tsx` (new, 20 tests), over the view as stored: after a drag, its Undo, and its Redo, answered and not read; after an Undo asked for once the view was closed; after an Undo that is refused; Delete from View (keep children) after a nesting that is under way, that is not read, and that waited as the view closed; a paste that waited for its copy; no second connection of a relationship; an edit that changes nothing or is refused; a read that fails; and at once with nothing made, with an edit in another view, and with one outside the views. In the touch shell, and from each shell to the other, after moves by the keys.
- `unseenQuestions.test.tsx`: a view opened while an Undo waits for an answer in another view shows itself, reads what someone else changed, and makes a gesture only after the Undo.
- `historySteps.test.ts` and `view-reads.test.ts`: which views follow a step, and what counts for the reads of which view.
- Two tests of `relationshipsBefore.test.tsx` used a view opened again as another view. They make their relationship in another view now. Two of `addedObjects.test.tsx` make their gesture once the view opened again shows itself; what they expect of it is the same.

On the code from before, 17 of the 20 tests of the new file fail; the other three hold what stays. Each of these changes makes at least one test fail: the reads kept by each editor again, Undo and Redo that do not count or count from when they are asked for, a view that does not follow a step that has not ended, a paste that does not count at the close, a view that shows itself at once, one that never does, and no read after one that was dropped.

## Validation

- `pnpm check` passes: 8,445 unit and component tests (2 skipped) and the 32 of the performance suite. In a run before it, one test of the model tree failed (`answeredAgain.test.tsx`, "takes the rows of a folder away that is gone"). This change does not touch what it tests, and it passed in 15 runs of its file, also with four at the same time.
- The smoke suite passes with Trilibre `main` at `4c2ccdb`: 174 of 174 steps.
- The GUI flows of what the change touches, on the smoke stack: 65 passed and 2 skipped as they are for a mouse, of `diagram-editing`, `quick-edits`, `redraw`, `shell-choice`, `live-updates`, `views`, `connections`, `quick-add`, and the touch shell's `edits`, `views`, `many-views`, and `questions`.
- Not run: the rest of the GUI suite, which the pull request's CI runs, and a flow in a browser that closes a view and opens it again under a held answer.

## Known limitations and follow-up

- A workbench that is closed and opened again on the same model has an editing of its own, which does not know what was under way in the one before: #423.
- After an Undo or a Redo anywhere in the model, a view that was read before it opens with one new read, also when the step changed nothing in it.

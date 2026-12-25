# Commit summary: what is asked for after a gesture that waits for new objects is stored after it (#510)

Closes #510.

## Scope

Order ▸ and Delete from View (keep children) wait after an own edit that adds objects to the view, so that they count the new objects as Archi does (#476). They waited outside the view's order for the read that shows those objects, so an edit asked for meanwhile, such as a drag, was stored first, and Undo undid the gesture before the drag. The drag could not simply wait behind the gesture: the view shows no read while one of its edits is under way, so the read that the gesture waited for would never have been shown.

This workset makes the gesture read the view itself, in its turn in the view's order, instead of waiting for the read on the screen. So the edits after it wait behind it as behind every other gesture that prepares its edit, and nothing holds back what the gesture waits for. Undo, Redo, and the edits that go to the command stack directly take a turn behind it too. It applies to both shells, which share this code.

The comparable paths, every edit that can be asked for while such a gesture waits, were checked:

- **Behind the gesture in the view's order:** a drag, a resize, a nesting, moves by the keys, a bendpoint dragged, Align, Match, Default Size, Delete from View, Cut, Delete from Model run in the view, a new object, a paste, a connection drawn, the Magic Connector, `⊕`, a reconnect, a turn, a rename in place, the Format Painter, Paste Style, Find/Replace in the view, and a second Order ▸ or Delete from View (keep children).
- **By a turn in that order:** the edits that go to the command stack directly (the Properties, the touch shell's details, the model tree, the dialogs), Undo, and Redo. The first version of this workset gave the edits of another open view such a turn too; the review took it out (`docs/commit-summaries/commit-summary-510-review-fixes.md`), and the words about it are gone here.
- **Changed, as the dropped object would no longer count (#476):** objects added from the model tree counted as new objects from the drop, but joined the view's order only after their relationships were read. A gesture asked for in between would now be stored before the drop, without the dropped object. The drop takes its place at once, so a drag made while it reads is stored after it too, as after a connection drawn (#498).

## Changes

- `apps/web/src/views/viewEdits.ts`: `runOnChildren` replaces `whenNewShown`. The gesture is a function that makes its edit on a view, given as its scene, its versions, and its stored sizes. While the view shows all its own new objects, it is made on the view as shown, as before. Otherwise the gesture takes its place in the view's order and shows at once what it leaves of the view as shown; in its turn, once the edits before it are answered, it reads the view past the cache (`readView`) and is made on that read. What the old way needed is gone: the numbers of the adding edits, the list of waiting gestures, and the objects asked for after a gesture, which that read cannot hold any more.
- The same file: `enqueue` is the one way into the view's order; `takeTurn` gives a turn in it to what is asked for elsewhere; `addFromModel` takes its place at the drop, starts its reads then, and plans on the view as shown then.
- `apps/web/src/editing/EditingContext.tsx`: `queueBehind` and `turnBehind`. While a gesture waits in a view, `run` without a group, `undo`, and `redo` start in their turn in that view's order. When nothing waits, nothing changes.
- `apps/web/src/views/arrangeEdits.ts`: Order ▸ and Delete from View (keep children) give their edit for a view. The placing of later objects at the end of a list (`reorderedBefore`) is gone, as they are stored after the gesture.
- `apps/web/src/views/viewScene.ts`: `storedScene` builds the scene of a read outside React. A cast through `unknown` that the types no longer need left the list of `eslint-suppressions.json`.
- `docs/adr/0014-operations-api.md`: the bullet of #476 is rewritten with the behaviour, the reasons, and what was not chosen; the bullets of #448 and of #457 and #498 follow.

## Choices

- **How the gesture gets the new objects. Chosen:** its own read of the view, in its turn. **Not chosen:** letting the screen's read through while later edits wait, since each of them would have to be put on that read again, and a refusal would have to go back to scenes that never were on the screen; storing the later edits first and only sorting the history, since the inverse of a later edit would expect versions, and restore a state, from before the gesture.
- **What the screen shows while it waits. Chosen:** what the gesture leaves of the view as shown, at once. A later edit is then built on it: a child dragged after Delete from View (keep children) gets its place in the container above. **Not chosen:** the scene from before it, on which that drag would be stored relative to a container that is gone by then, at the wrong place.
- **When the view cannot be read. Chosen:** the gesture is not made, with its notice; the view's edits behind a Delete from View (keep children) are dropped with it, as they were made on the scene that it left (decision 10 of the performance plan), and those behind an Order ▸ are made, as it moves nothing on the canvas. **Not chosen:** dropping both kinds, which loses edits that hold without the Order; keeping both, which would store a child at the wrong place.
- **Direct edits, Undo, and Redo. Chosen:** a turn in the order of the view, only while a gesture waits there. **Not chosen:** a place held in the command stack itself, which would make the stack busy, and the reads after the edits wait for it.

## Archi

No Archi code was ported. The behaviour follows Archi's one command stack per model (`com.archimatetool.editor.model.impl.EditorModelManager.createNewCommandStack`), which holds the commands in the order in which they are executed.

## Tests

- `apps/web/test/views.test.tsx`, in the group of #448: the scenario of the issue (a new object, Order ▸ Bring to Front, a drag, and Undo twice), with the order of what is stored and of what Undo undoes; the same order for moves by the keys, Delete from View, Default Size, a connection drawn, the Format Painter, and a format in the Properties; Undo and Redo asked for while the Order waits, and Undo right after it is sent; a child dragged after Delete from View (keep children); a second Order behind the first with a delete between them; an Order that changes nothing in the view as stored; a view that cannot be read, behind each of the two gestures; a refused new object; the view closed meanwhile; and a drag while a drop from the model tree reads.
- The same file: the seven tests of #476 with objects asked for after the gesture now expect those to be stored after it. The route of the group answers an inverse with the versions after the edit, and gives the versions from before it back.
- `apps/web/test/touchMenus.test.tsx`: in the touch shell, a paste, Order… ▸ Bring to Front, a move by the keys, and Undo.
- Mutations, counted at this commit: with no turn behind the gesture, six tests fail; with direct edits, or Undo and Redo, starting at once, one and four; with the gesture made on the shown scene at once, 23; without waiting for the answers before its read, ten; with the drop joining the order after its reads, three; without the scene shown at once, four; with either rule for a view that cannot be read turned round, one each.

## Validation

- `pnpm check`: green. Unit suites: 389 files, 5855 tests passed and 2 skipped; performance suite: 7 files, 32 tests.
- Smoke on a fresh smoke stack with Trilibre `main` at `0c7ab0c`: `pnpm smoke:integration`, 169 of 169 steps passed; the GUI specs `diagram-editing.spec.ts`, `clipboard.spec.ts`, `arm.spec.ts`, `connections.spec.ts`, `touch-shell-menus.spec.ts`, and `touch-shell-picker.spec.ts`: 35 passed, and 1 passed in the project of the tests that run alone. The rest of the GUI suite was not run locally; CI runs it.
- No GUI spec makes an edit inside the wait, which lasts one write and one read; the order is held by the unit tests above.
- Not run: the comparison with Archi's images (`pnpm compare:archi`), as this changes no drawing.

## Known limitations and follow-up

- The new objects show only after the gesture's answer and the read that follows it, one write and one read later than without the gesture.
- An Undo or Redo that brings objects back into the view is still not counted as an edit that adds objects ([#506](https://github.com/SynArch-NL/WebArchi/issues/506)), the menus' entries still follow the scene shown ([#507](https://github.com/SynArch-NL/WebArchi/issues/507)), and a cancelled read of relationships still ends a drop or skips Archi's question ([#511](https://github.com/SynArch-NL/WebArchi/issues/511)).

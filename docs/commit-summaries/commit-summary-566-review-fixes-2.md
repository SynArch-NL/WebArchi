# Commit summary: the second review fixes of what a view shows after an Undo or a Redo (#566, #585)

Refs #566 and #585. It builds on `commit-summary-566-review-fixes.md`. The second review of pull request #597, at `f7c7ab2`: nine findings after the refutation (six P2, three P3), one of them found twice, and no candidate refuted. A tenth, that the read after a Redo takes a later selection away, is on `main` as well and is issue #602.

## Scope

All nine findings are fixed. Two rules are simpler for it: one place hears every read of a view, and one place knows the order in which everything was asked for.

## Findings and what changed

1. **A read that equals the one on the screen did not end the following of a version** (order2-1, P2), **nor did the first read of a view that is opened** (order2-2, P2). `onSceneShown` of `apps/web/src/views/viewEdits.ts` now hears every read that the engine takes into use, also the one that it is mounted on, and treats each alike. So an object that has an earlier version again can be edited after that read. The sizes that own edits stored go with every read too, and no longer only with one that differs.
2. **After a direct edit, every Undo overtook a drag that waited, and the drag was stored at a wrong place** (order2-3, P2). An Undo is of the edit asked for last that is not undone yet, over all open views and outside them. It goes at once when the command stack has that edit, and else waits behind it; so does a Redo. `apps/web/src/editing/askedOrder.ts` (new) works this out from when each edit and step was asked for and from what the command stack would undo now. It takes the place of the rule by the views of the last edit alone.
3. **Delete from View (keep children) made while an Undo waited gave a wrong scene** (order2-4, P2). It is refused then, with the notice of the other gestures, in both shells. Order ▸ is the only gesture that is still made: it moves nothing on the canvas and nothing to another container. The other edits that a view takes meanwhile are formats and names.
4. **The Undo of a Delete from View (keep children) that was made on the view as stored put objects back without their images** (scene2-1, P2). What the edit moved comes from the stored view, and the drawing, the images, and the size at a default size from the screen (`drawnAsShown` of `apps/web/src/views/sceneChange.ts`).
5. **No test held that a gesture reads anew after an Undo** (scene2-3, P2): below.
6. **A reconnect or a turn shown during a drag took the middle of the drag into the scene to go back to** (scene2-4, P3), on `main` too. It is shown on the scene without the gesture, so what the first round's summary says of it holds now.
7. **ADR-0014 did not say that the direct edits wait behind an Undo that waits** (scene2-5, P3). It does, and so does the comment of `queueBehind`.
8. **A rename in place read the concept at once while an Undo was under way** (scene2-6, P3). It reads after the steps under way. Of the comparable places one more did not: Replace and Replace All in a view (`apps/web/src/views/viewFind.ts`), which wait now too.

## Choices

- **What an Undo waits for. Chosen:** everything that was asked for since the edit that it would undo now, whichever way it waits. So an Undo right after a connection drawn, a cut, or a paste that still reads or asks undoes that one too, and no older edit. **Not chosen:** leaving these gestures out, as the first round did. An older drag undone under them would move what they were built on.
- **Which part of #567 this settles:** Undo and Redo, but for the two cases that ADR-0014 names. The direct edits still overtake an edit that waits in a view.
- **While an Undo waits behind a question,** such as the Magic Connector's menu, it waits for the answer, as it did behind ARM's question already.

## Tests

- `apps/web/test/askedOrder.test.ts` (new, 5 tests): where a step waits, in 3,000 random sequences over two views and the edits outside them, with edits that are not made. None overtakes an edit asked for since the one that it applies to, and none waits without need.
- `apps/web/test/afterUndo.test.tsx`, 92 tests, 12 more:
  - three cases of an equal read, two of a view opened again, and a size that is a default one again;
  - a format in the Properties beside a drag that waits: with three Undos after it, with a Redo, asked for after the Undo, and refused;
  - the image objects, and Delete from View (keep children) among the gestures that are not made.
- `apps/web/test/views.test.tsx`, 10 more:
  - two Undos after a drag in another open view, an Undo behind a drag there that is dropped, and an Undo behind a connection drawn that reads;
  - a reconnect shown during a drag, the drop of a relationship while the Undo of its turn is under way, the read after which a gesture takes the answers it has, and the rename.
- The helper of the tests of what a gesture reads keeps an answer fresh for the time that the app has, and reads the relationships before the Undo, so that a gesture which does not read anew fails.
- `apps/web/test/ownScene.test.ts` (3 more), `touchMenus.test.tsx` (1), and `findReplace.test.tsx` (1).
- **Random sequences:** 720, with direct edits and Delete from View (keep children) among the drags, the menu actions, the Undos, and the Redos, with pauses, refusals, and lost answers. None of the 4,711 drags that were stored is at a place where it was not dropped, and no sequence lost a drag without a notice. Afterwards the screen shows what is stored, and every object can be dragged. Another 360 are built around an Undo after a format beside a drag that waits. On the code from before this round 21 of them store a drag at a wrong place, and none now.
- **Pauses:** the four files over the stored view (172 tests) pass with a pause of 5, of 25, and of 150 ms before an edit arrives, before it is stored, before it is counted, before its answer leaves, before a read arrives, and before a read is answered: 18 runs.
- **Mutations:** 29, over the files that hold the rule, each failing at least one test. One survived at first, and a test holds it now: an Undo whose turn has come, and that does not look again where it waits. The files were run one after the other until one failed, so most numbers are of one file.
  - The reads: an equal one is not heard: 3 fail; the first one is not: 2; an equal one leaves the sizes: 1.
  - The order: a step never waits: 38; it waits for all: 8; for what is asked for later: 2, one of them for ever; a step that waits does not count: 2; a Redo looks at the edit and not at its Undo: 1; a Redo with nothing to make again waits for all: 1; an Undo is not noted for its Redo: 2; a connection drawn is not waited for: 2; the direct edits overtake a step that waits: 1.
  - The scene: Delete from View (keep children) is made while an Undo waits: 1; Order ▸ is not: 4; what comes back is drawn as the stored view has it: 1, with its width: 1, with its height: 1; every size comes from the screen: 1; the middle of the drag at a reconnect: 2, at a refusal: 2.
  - What is read: ARM's relationships not anew: 1, those of a drop: 1, a dropped relationship: 1, those of a connection drawn: 1, of the Magic Connector: 1; the time of the steps never ends: 1; a rename at once: 1, a replace: 1.

No Archi source was ported.

## Validation

- `pnpm check`: green. Unit suites: 426 files, 7,274 tests passed and 2 skipped; performance suite: 7 files, 32 tests.
- **Not run: the smoke suite and the GUI specs.** The smoke stack started with Trilibre `main` at `f1d63cd`, and `pnpm healthydata:check` stopped the run there: the preview still runs `0c7ab0c`, as Trilibre's `main` had moved. So nothing ran in a browser for this round. The pull request's CI runs the smoke suite and the whole GUI suite.
- The flow "quick moves by the keys keep their place" of `quick-edits.spec.ts`, which failed once in the first round, was therefore not run again, and its cause is still not known.
- Not run either: the comparison with Archi's images (`pnpm compare:archi`), as this changes no figure, connection, or text; and the time from the key to the app-api at an Undo was not measured again.

## Known limitations and follow-up

- ADR-0014 names what stays of the order (#567): the direct edits; an Undo of an edit under way that is then refused, which undoes the one before it; and the second of two Undos that wait, which may meet an edit made in another view after them.
- #602 is new: the read after the Redo of a new object selects it, also when something else was selected since.
- A preparation outside a view, such as a delete, a move, or a replace in the model tree, still reads its versions at once.

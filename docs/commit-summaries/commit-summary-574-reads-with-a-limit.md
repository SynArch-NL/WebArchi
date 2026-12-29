# Commit summary: a read that an edit of a view waits for has a time limit (#574)

Closes #574.

## Scope

The edits of a view go to the app-api in the order in which they were made, so an edit that first reads something holds the ones behind it, and after some gestures also Undo, Redo, and the views that open (#498, #510, #599). Only the read of the view itself had a time limit. Every other read that an edit waits for has one now too: the 10 s of `docs/development-agreements.md`. When it passes, the edit is not made, a notice names it, and what waits behind it goes on. This holds in both shells.

Not included: the time that the user takes to answer a question (#573), and the edits that read before they take a place in the order, behind which nothing waits (#567).

## The reads, and what happens when the limit passes

| The edit waits for | Of | When it is not answered in time |
| --- | --- | --- |
| the relationships | a nesting, a move out of an element | not made, and what it showed goes off the canvas |
| the view as stored | the same, for the connections that they add | the same; it is tried twice, 20 s in total |
| the relationships, the view | a new element in an element | not made |
| the relationships, the view, the ends of a dropped relationship | a drop from the model tree | not made |
| the dropped elements, the relationships of the element around them | ARM's question at a drop | the drop is not made |
| the view as stored | Order ▸, Delete from View (keep children) | as before (#510): not made |
| the relationships | a connection drawn, the Magic Connector's menu, the touch shell's `⊕` (its picker, and the element chosen in it) | not made, and no menu or picker opens |
| the dry run | a reconnect | not made; the notice says that nothing was changed, and the model is read again (#455) |
| the ends of the relationships | Invert Connection Direction | not made |
| the snapshot of the selection | a Cut | nothing is deleted |
| the snapshot of the selection | a paste right after a Copy or a Cut | not made |

## Main changes

- **The limit is one function,** `inTime` of `apps/web/src/api/queries.ts`, around a read where it is made. Its time begins with the read, so the wait for the edits before it and the time of a question do not count. A read for the one edit is aborted at the limit. One that the query cache shares goes on for others who wait for it, and the gesture made again takes its answer. The view is read twice at most, each time with the limit. The relationships and the concepts are read once more after an error by the query client, within the one limit.
- **The relationships get it in one place** (`relationshipsStored` of `viewEdits.ts`), which every gesture that goes by relationships reads through, in both shells. A new gesture there has the limit by itself.
- **What follows is in one place for each way to wait.** `guardedInOrder` tells of a preparation that fails, with the label of its edit, and the gestures that hold a place in the order give it up with `fail` (`PlaceInOrder`). The callers lost their own handling of it.
- **A nesting or a move that is not made goes off the canvas** (`takeOff`), as an Undo of it would take it off. The edits behind it stay on the screen and are stored. When one of them was made on what it left (`madeOn` of `sceneChange.ts`), such as a second drag of the same object, all of them are dropped with the message of a refusal (decision 10 of `docs/performance-plan.md`).
- **A paste whose copy cannot be read is not made.** It took the copy held before that one, which is not what the user copied last. A Cut whose copy fails says so in a notice, as every edit that is not made does.
- **A read that is answered with an error** does what it did: a nesting is stored without the connection, and a drop without ARM's question.
- One text is new, the reason in the notice (`editing.reasons.readTooLate`).
- ADR-0014 has the rule as a bullet of its own, and lost the four places that named this as a limitation. `docs/testing.md` says where it is held.

No Archi source was ported. Archi reads its model in memory, so nothing there waits.

## Tests

- `readsInTime.test.tsx` (new, 23 tests):
  - for each read of the table in the classic shell but those of #510, that the notice names the edit, that nothing of it is stored, and that a drag behind it is stored after the limit;
  - a direct edit and an Undo behind a drop, and that a question that is open longer than the limit is answered as before;
  - a nesting that goes off the canvas with a drag behind it that stays; the edits behind it that are dropped when one moved the same object, by a drag or by the keys, or ordered what is in the container that it left or came into; a drag under way that ends.
- `touchConnectDropped.test.tsx`: `⊕` without the relationships of its element, and without those of the element chosen.
- `queries.test.ts`, `clipboard.test.ts`, and `ownScene.test.ts`: `inTime` with a read of one and a shared one, why a copy could not be read, and which edits are made on another.
- `views.test.tsx`: the test of Order ▸ in time uses `readLimits.ts` too, which holds the limits so that no test waits for one.

Each of these changes makes at least one test fail: no limit at all; none on the relationships, the view, a dropped element, the dry run, the ends to turn, or the copy; a nesting or a drop that is stored without what it read; a nesting that stays on the canvas; edits behind it that go on although one is on the same object or on the order that it changed; edits behind it that are always dropped; moves by the keys that are left out; a paste of the older copy; no notice, in the order or for a place in it; and a place that is kept after the failure.

## Validation

- `pnpm check` passes, on `main` at `d70b5544`: 8,938 unit and component tests (2 skipped) and the 32 of the performance suite.
- The smoke suite passes with Trilibre `main` at `fd524bf`: 174 of 174 steps. So do the 39 GUI flows of ARM, the clipboard, the connections, the editing of a diagram, and the touch shell's connecting. A first run ended at 154 steps, as its stack was removed from outside while it ran; the second ran the same code on a new stack.
- Not run: the rest of the GUI suite, which the pull request's CI runs, and a flow in a browser with a read that is not answered.

## Known limitations and follow-up

- Each edit has its own limits in its turn. When the app-api answers nothing at all, several nestings behind each other take 10 s each.
- An edit that is sent has no limit in the web, as its outcome would not be known then.
- A gesture made again joins a shared read that still hangs, and waits for it for another 10 s.
- A drop of very many elements whose relationships take more than 10 s in total is not made at first. What was answered meanwhile is kept, so that the drop made again needs less.
- A paste may still wait without a limit for a copy that waits for a question in another view, as the time of a question does not count.
- The edits that read before they take their place in the order have no limit: a rename in place, a Replace, and Delete from Model. Nothing waits behind them, and #567 is about their place.

# Commit summary: every edit of the web takes its place in the one line of the command stack (#567)

Refs #567: the second of three pull requests. [The first](commit-summary-567-line-in-the-command-stack.md) gave the command stack its line. The third lets the edits that read first, such as a rename in place, take their place before that read.

## Scope

- Every edit, gesture, Undo, and Redo of the web takes its place in the line when the user asks for it. What comes after a gesture that still reads or asks waits for it, wherever it is made: in another view, in the Properties, or in the model tree.
- A view whose question is out of sight, behind another tab, steps aside: its later edits wait for the answer, and nothing else does (the owner's choice of 2026-12-29).
- A gesture that a refusal drops while it still reads gives its place up at once.
- The orders per view beside the command stack are gone, with the rules that kept the two in step.

## Changes

- **`packages/editing/src/command-stack.ts`:** what was asked for stays in the line until it is over, and each waits for what was before it (`Place.before`). `aside` takes a group out of the line, and its answer puts it back at the end. An Undo or a Redo is told what it is of once all before it is handed over (`StepDue`), so that the views can show it. `allSettled` waits for all that was asked for.
- **`apps/web/src/editing/EditingContext.tsx`:** `ask` gives an edit its place, and counts it for a sign-out, for the views that open, and for the texts of the label editor. `asksUnseen` lets the view step aside. A dry run and a read of relationships wait by the place of their edit. `childrenMayDiffer` also counts an edit before the gesture that adds objects and still reads. So in a view that is opened again, an Order ▸, a Delete from View (keep children), and a drop are made on what was pasted or dropped in it before.
- **`apps/web/src/views/viewEdits.ts`:** each gesture holds its place from when it is made until it is handed over or comes to nothing. The view keeps the order of its own preparations only, as they build on one scene. A refusal ends the preparations that it drops at once: `generation` is what tells them.
- **`apps/web/src/editing/ownTexts.ts`:** the texts of the own edits stand in the order of the line, those of an Undo or a Redo from when it is asked for.
- **Gone:** `apps/web/src/editing/askedOrder.ts`, `relationshipEdits.ts`, and the message that an Undo waits for the answer in another view.
- **The message of a question out of sight** says that the later changes in that view wait. Before, it said that Undo, Redo, and other changes may wait.
- **Documents:** ADR-0014 (the line, a view that steps aside, which edits a view that opens waits for, and the known limitations of the order), ADR-0016 (what a sign-out counts), and `docs/testing.md`.

The source has fewer lines than before. It is one change, as a web with some edits in the line and others in the orders per view would need the rules of both.

## Choices

- **A view whose question is out of sight. Chosen** (the owner, 2026-12-29)**:** it steps aside with the edit that asks, its later edits, and their Undos and Redos. The answer puts them at the end of the line. **Not chosen:** that every later edit waits, so that a forgotten question holds up everything; or that only the Undos and Redos wait, with the gestures in the other views refused meanwhile, about as before.
- **Edits of two views wait for each other** (proposed; the owner's answer on #567 is open)**. Chosen:** one line for the model, so the history has the edits in the order in which they were made. **Not chosen:** a line per view, as since #510. The reason for that was that a question of one view would hold back the other, which stepping aside settles.
- **A copy that waits for an edit of its view, when that steps aside** (proposed; the owner's answer on #567 is open)**. Chosen:** it is read without that edit, although the view showed it. **Not chosen:** a copy that waits for the answer: a paste of it would hold the line for the question.
- **A gesture that is dropped while it still reads. Chosen:** its place ends at once, and what it reads makes no edit any more. **Not chosen:** waiting until its read ends, as before: that held back the edits of its view alone, and would now hold every edit of the model for up to 10 s.
- **A gesture that waits behind another one. Chosen:** no notice; it shows at once, and a field keeps its value. **Not chosen:** a notice for a wait that is mostly well under a second.

## Archi

No Archi source was ported. As there, a model has one command stack (`EditorModelManager.createNewCommandStack`), and the order of the edits is the one asked for. That an edit waits, and that a view steps aside for a question, has no counterpart in Archi, whose dialogs hold up the whole application.

## Tests

New:

- `apps/web/test/lineOfEdits.test.tsx`: behind each of the ten gestures that read or ask first, an edit made elsewhere is stored after it, with its Undo and its Redo. They go out also when what the gesture reads is refused, when its view closes, and, while it still reads, when a refusal drops it. After such a refusal the view takes new edits, and shows what the Undos behind it leave.
- `packages/editing/test/line.test.ts`: a group that steps aside, and random sequences in which groups do so and come back, against a stack that does each edit at once; and what a step is told once all before it is handed over.
- `apps/web/test/appliedValue.test.tsx`: the same value chosen again while an Undo of it waits (case 6 of the issue).
- `apps/web/test/labelEditorEnds.test.tsx`: a name set in the Properties after one in place, and an Undo of a text whose edit waits for its answer. These were two known limitations of #663. Also a text that a refusal drops before its edit was sent.
- `apps/web/test/unseenQuestions.test.tsx`: a copy that waited for the edit that asks.
- `apps/web/test/viewOpenedAgain.test.tsx`: an Order ▸, a Delete from View (keep children), a drop, and a reconnect in a view that is opened again while what was pasted or dropped in it before still reads.

Tests that held the old order, and hold the order asked for now:

- `askedOrder.test.ts` went with its module. The random sequences of `line.test.ts` hold what it did.
- `views.test.tsx`: Undos and Redos with two open views. A drag in the other view, and a format in the Properties, no longer go before a gesture that waits. An Undo of a drag that is dropped undoes nothing, and not an older gesture.
- `afterUndo.test.tsx`: three tests of a format in the Properties behind a drag that waits. It is stored after the drag, and so are its Undo and its Redo.
- `viewOpenedAgain.test.tsx`: five tests of a view that opens while a paste or a drop still waits. It still opens at once, but the drag made in it is stored after the paste or the drop.
- `unseenQuestions.test.tsx`: eleven tests of what waits for an answer. The edits elsewhere, their Undos, the views that open, and a text applied in the Properties do not wait any more.
- `editing.test.tsx`, `modelEdits.test.ts`, `ownTexts.test.ts`, and `labelEditorEnds.test.tsx` follow what the functions take now, with the same cases.
- `tests/gui/specs/arm.spec.ts`: the question of a view behind another tab. A note, its Undo, and a drag in the view in front are stored while the question waits; the nesting comes after them, and an Undo is of the nesting.

Each rule was taken out by itself: nine of the command stack and 27 of the web. A test fails for each but one: the wait of a dry run for what is before the place of its edit, as the reconnect, the only one with a place, waits for that before its dry run too. Five more had no test that failed at first, and have one now. One of these showed that a view opened again made its gestures without what still had to be pasted in it, which is changed here.

## Validation

- `pnpm check`: green. 472 test files, 9,560 tests passed and 4 skipped; performance suite: 7 files, 32 tests.
- `pnpm smoke:integration` on a clean smoke stack with Trilibre `main` at `fd524bf`: 174 of 174 steps.
- The GUI specs of the edits that this touches and their Undos, on the same stack (`editing`, `quick-edits`, `diagram-editing`, `formatting`, `arm`, `clipboard`, `connections`, `touch-shell-edits`, `touch-shell-connect`, `touch-shell-questions`): 85 passed, 3 skipped. A first run failed on the test of `arm.spec.ts` above, which held the old message and the old waiting. The pull request's CI runs the whole GUI suite.
- Not run: the comparison with Archi's images, as no figure, connection, or text is drawn in another way.

## Known limitations and follow-up

ADR-0014 names them:

- An edit that reads the versions that it expects first has its place only after that read: a rename in place, a replace, and in the model tree a rename and a move. That is the third pull request of #567.
- Moves by the keys under way when a shown edit is refused are stored from the scene that is gone (#568).
- The edits made outside the views wait without a notice, and are lost when the page is closed before then, as before.

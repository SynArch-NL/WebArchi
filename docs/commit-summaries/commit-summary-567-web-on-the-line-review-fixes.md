# Commit summary: the review fixes of the web on the one line (#567)

Refs #567. The agent's own review of [the second part of #567](commit-summary-567-web-on-the-line.md), pull request #675, had 24 findings, of which two were named twice. The refutation refuted none, and a second try before each fix refuted none either. All are fixed here. One was serious: the line could stop for ever.

## The line could stop

An Undo or a Redo waited in its turn for the last answer of every open view, so that a refusal was handled before it. That answer could be of an edit behind the step in the line, or of one that had stepped aside. Such an edit waited for the step in turn, and nothing was stored any more (s-1).

Nothing waits for an answer now, only for the places before its own. A refusal is handled in the turn of its edit, before the edit leaves its place (`refused` of `CommandStack.run`). So whatever comes after it in the line finds it handled. The turn of an Undo or a Redo gives the views nothing to wait with (`StepTurn`, `StepOnView.begin`), and `lastAnswer` and `ShownStep.earlier` are gone, with the second waits of `answered` and `afterSteps`.

## Stepping aside

What stepped aside is to everything else as if it had not been asked for yet. With the answer it is asked for again, at the end of the line. Before, several states kept the order in which things were first asked for. One place does both now (`Placed` of `command-stack.ts`): it is called each time that something takes its place in the line, and what it answers is called when that leaves the line. All that counts what is in the line goes by it.

- **Whether an Undo is not read yet** (s-2): one that comes back counts again, also after the editing came to rest meanwhile.
- **Where it starts** (s-3, named twice): at the edit that asks. An earlier edit of the view that still reads stays in its place.
- **What adds objects** (s-4): what is aside counts for no gesture, and for an edit in the line only what is before it. `AddedObjects` holds one list of these. The second one, in `EditingContext.tsx`, is gone.
- **The own texts** (s-5) stand in the order in which their edits are stored, also after a view came back.
- **The rest** (s-6): it is looked for as a view steps aside, so a control that shows a refused value shows the stored one again.

A view follows an Undo or a Redo that is made elsewhere while its own edits are aside:

- **It comes before these** (v-2). The view shows it under its edits that wait, and makes each of these on it again, as its Redo would (`showBefore`). It did so only for the scenes to go back to, and drew the Undo over the edits that wait.
- **When it is refused, or loses its answer, they stay** (v-3): they come after it. The view only takes the step off its scene (`takeOff`).
- **A question whose edit is dropped closes** (v-1), and the message that the view asks something goes with it. Every question takes the edit that asks (`Asker`) for that, and the warning before a reconnect closes in both shells.

## Documents

- **ADR-0014:** when the text of an Undo counts (d-1); what the dry run of a delete waits for (d-2), and the menus of the Magic Connector and `⊕` (d-3); that a Redo is lost once an edit that had stepped aside is stored (d-4); all edits that read before they take their place (d-5, named twice); two leftovers of the order per view (d-9). The rules above are in it too.
- **`docs/development-agreements.md`:** when the reads after an edit start (d-6).
- **Comments** in `draft.ts`, `queries.ts`, `viewEdits.ts`, and `EditingContext.tsx` (d-2, d-3, d-8, d-9).
- **`docs/testing.md`:** which gestures `lineOfEdits.test.tsx` holds (d-7), and the new tests.

## Choices

- **An edit that is aside, and an Undo made elsewhere. Chosen:** the view shows the Undo at once, also out of sight, as every open view does. So its question is asked on what will be stored, and a gesture right after the answer needs no read. **Not chosen:** leaving the scene as it is, and reading the view before the next gesture on it. That needs one more state, and a gesture that waits.
- **The note after the Undo of an import** (d-10, #663): a known limitation for which no work is planned, as the next read of the view ends it. This is the agent's choice. ADR-0014 called it accepted, without saying by whom.

## Tests

- **`apps/web/test/lineOfTwoViews.test.tsx`** (new): 24 random sequences in two open views, of drags, gestures that read or ask, a format, Undos, Redos, and changes of the tab. Reads are answered or refused in any order, and edits are refused or lose their answer. In the end nothing waits, no question is open, the view shows what is stored, and the next edit goes out. Before this change 33 of the first 200 sequences stopped the line, 3 of these 24 among them. With it, all of these 200 pass, and 536 others that were run once.
- **`apps/web/test/asideEdits.test.tsx`** (new): 15 tests, for s-1 to s-6, v-1, v-2, v-3, and v-6. Each fails without the fixes but that of v-6, where a test was missing and nothing was wrong.
- **`packages/editing/test/line.test.ts`:** a refusal is handled in its place; an earlier edit of a group stays; `Placed` hears of each time. The random sequences follow the new start of stepping aside.
- **`apps/web/test/lineOfEdits.test.tsx`:** rows for Invert Connection Direction and a new element in an element (d-7).
- **`apps/web/test/touchConnectDropped.test.tsx`:** a question of `⊕` that is closed without a choice, and a new element without a folder, give their place up (v-7); the warning before a reconnect closes.
- **`apps/web/test/addedObjects.test.tsx`:** an edit that adds objects stops counting, once it was read and when it came to nothing (v-8).
- `apps/web/test/secondView.ts` has the second view that was in `unseenQuestions.test.tsx`.

Each rule was taken out by itself, 23 in all. A test fails for each but the last:

- in `line.test.ts` and in `views.test.tsx`: a refusal that is handled only after its edit left its place;
- in `line.test.ts` and in `asideEdits.test.tsx`: where stepping aside starts, what leaves the counts then, and what counts again after the return (3);
- in `asideEdits.test.tsx` alone: the rest, that an edit that is handed over while it is aside is not counted, that an Undo that comes back is one that the reads do not show, that an edit counts only what is before it, that a step is shown under what waits, that one that is refused, lost, or empty drops nothing there, and that the warning before a reconnect closes (9);
- in `asideEdits.test.tsx`, and one of them in `afterUndo.test.tsx` too: that a step is shown again once its scene is gone (2);
- in `touchConnectDropped.test.tsx`: the two places that a gesture gives up, the warning in the touch shell, and a picker that another one replaced (4);
- in `addedObjects.test.tsx`: that what was added, or came to nothing, stops counting (2).

Three of these had no test at first and have one now. A fourth was a check that nothing can reach, and is gone. The last one, which passes, tells apart two questions of one edit, of which the second is asked just before the first ends. Only `⊕` asks so, and the touch shell has no view behind another tab, so nobody can see a difference.

## Archi

Nothing ported. Archi has no edit that waits, and so none that steps aside.

## Validation

- `pnpm check`: green. 474 test files, 9,615 tests passed and 4 skipped; performance suite: 7 files, 32 tests.
- `pnpm smoke:integration` on a clean smoke stack with Trilibre `main` at `fd524bf`: 174 of 174 steps.
- The same GUI specs as for the second part, on the same stack (`editing`, `quick-edits`, `diagram-editing`, `formatting`, `arm`, `clipboard`, `connections`, `touch-shell-edits`, `touch-shell-connect`, `touch-shell-questions`): 85 passed, 3 skipped. The pull request's CI runs the whole GUI suite.
- Not run: the comparison with Archi's images, as nothing is drawn in another way.

## Known limitations

Those of [the second part](commit-summary-567-web-on-the-line.md), with the two that ADR-0014 names now: a Redo that is lost once an edit that had stepped aside is stored, and the edits of several objects and of an image from a file, which take their place only after a read. The third pull request of #567 settles the latter.

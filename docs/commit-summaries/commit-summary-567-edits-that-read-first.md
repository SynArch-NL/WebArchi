# Commit summary: an edit that reads first has its place in the line, and reads in its turn (#567)

Closes #567: the third of three pull requests. [The first](commit-summary-567-line-in-the-command-stack.md) gave the command stack its line, and [the second](commit-summary-567-web-on-the-line.md) put every edit of the web in it that is known at once or asks a question. What was left are the edits that read before they are known.

## Scope

- A rename in place of a concept, a Replace and a Replace All in a view and in the model tree, an edit of several objects at once in the Properties, an image from a file, and in the model tree a rename and a move: each has its place in the line from when the user asks for it. Before, it was in the line only once it had read, so an Undo asked for in that time undid the edit before it, which a Redo did not make again.
- Each reads in its turn, when all before it is stored. So it finds what the user's own edits left.
- A name that is edited in place again goes over nobody else's (the criterion that #663 left here): the rename compares with the last own name that was stored, and no longer with each own name.

## Changes

- **`packages/editing/src/own-versions.ts`:** an edit that is made in its turn (`EditInTurn`) may read, may come to nothing, and moves a version that it read before on over the own edits since.
- **`apps/web/src/editing/EditingContext.tsx`:** `run` hands such an edit over at once. In its turn it has 10 s for all that it reads, or the limit of its place. When the session ended meanwhile, it is not sent, and neither is the dry run of an image. One that comes to nothing is not in the history. Its maker hears of a failure whether the edit was sent.
- **`apps/web/src/editing/ownTexts.ts`:** every edit has its place now, so a text no longer waits for one. `sent` puts in the texts that were not known before, ahead of those that wait behind. `stored` tells what the last own edit left. An editor that opens behind the Undo of a Replace All began with the replaced text, and its rename met a conflict with the user's own edit; it begins with what the Undo leaves now, once that Undo is sent ([the fixes of the review](commit-summary-567-edits-that-read-first-review-fixes.md) do so from when it is asked for).
- **`apps/web/src/views/viewEdits.ts`:** a rename in place takes the name that was read with its editor when that is the name shown, so it goes out as fast as before. Otherwise it reads in its turn.
- **`apps/web/src/views/viewFind.ts`, `apps/web/src/model/modelFind.ts`, `apps/web/src/model/findReplace.ts`:** a replace finds and reads in its turn. Why it could not be made shows in its dialog, as before.
- **`apps/web/src/model/propertyEdits.ts`, `treeMove.ts`, `treeRename.ts`, `apps/web/src/views/styleControls.ts`:** the same for the Properties, the model tree, and an image.
- **Gone:** `forAnEdit` of `apps/web/src/session/session.ts`, which counted these edits for a sign-out until they had a place, and the texts without a place in `ownTexts.ts`.
- **Documents:** ADR-0014 (the edits that read in their turn, the texts, the time limits, and three known limitations that are settled), ADR-0016 (what a sign-out counts), and `docs/testing.md`.

The source has as many lines as before.

## Choices

- **The time that an image from a file has. Chosen** (by the agent)**:** 60 s for its dry run, which uploads the file. So has an image of another model, for the read of its bytes and its dry run together. Every other read keeps 10 s. **Not chosen:** 10 s, with which an image of 8 MiB could not be set over a connection that sends less than some 9 Mbit/s. **Not chosen:** no limit, as a connection that hangs would hold back every edit behind it.
- **What is asked for behind an edit whose read fails. Chosen** (by the agent)**:** it goes on, also in the same view, as the view showed nothing of the edit. **Not chosen:** dropping it, as behind an edit that the app-api refuses.
- **An edit that finds nothing to do,** such as a Replace All without a match left: an Undo of it does nothing. That is the owner's answer of 2026-12-29 for an edit that changes nothing.
- **Import Model and Import CSV** still read their file before they have a place. Their dialogs are modal until then, but the keys of an Undo still work, which is then of the edit before the import.

## Archi

No Archi source was ported. Archi has the model in memory, so none of its commands reads first, and the order of its command stack is the one asked for.

## Tests

New:

- `apps/web/test/readFirst.ts` lists the nine edits that read first, each as the user asks for it, with what it reads held. A new one gets its row there.
- `lineOfEdits.test.tsx`, for each of them: an edit made elsewhere is stored after it, with the Undos and the Redos of both. When its read is refused or is never answered, the edits behind it go out, one message says why, and its Undo does nothing. It is stored also when the user leaves the control or the view. A refusal of an edit of the view before it drops it when it is of that view, and not otherwise.
- `lineOfEdits.test.tsx`, further: a Replace All that finds nothing leaves nothing in the history; an image goes on an object as an own drag left it; and a drag behind a connection drawn that still reads, with its Undo, its Redo, and an edit made elsewhere (the criterion of the issue).
- `labelEditorEnds.test.tsx`: a rename over two own names that no read shows yet, when someone else gave the concept the name shown or an own one from between, is a conflict, in both shells (the criterion that #663 left). The user's own changes by the Properties, an Undo, or a Replace while the editor is open are none. The editor begins with what a Replace, or its Undo, left before the view has read it.
- `rename.test.tsx`: a rename in the model tree, and one of two objects in the Properties, while an own rename of the same objects is under way.
- `asideEdits.test.tsx`: a rename in place behind a question that is out of sight.
- `findReplace.test.tsx`: a Replace in the model tree goes on to the next match when someone else gave the selected one another name. That had no test.

Changed:

- `signOutEdits.test.tsx` takes its edits from `readFirst.ts`, with two more than before. It also holds that a dry run that waits for another edit is not sent for the next user.
- `ownTexts.test.ts` follows what the class takes now: no text waits for a place, and one that is known only as it is sent goes before those that wait.
- `layeredView.tsx`: a point in an object follows a canvas that scrolled, which one test did by itself.

Each rule was taken out by itself, 34 in all, and a test fails for each. Seven had no test that failed at first, and have one now. One change turned out to be needed by nothing and was taken back.

## Validation

- `pnpm check` with `main` at `2436980d` merged in: green, on all but the numbers in this section. 475 test files, 9,785 tests passed and 4 skipped; the performance suite: 7 files, 32 tests.
- `pnpm smoke:integration` on a clean smoke stack with Trilibre `main` at `fd524bf`: 174 of 174 steps.
- The GUI specs of the edits that this touches, on the same stack (`find-replace`, `diagram-editing`, `editing`, `tree`, `properties`, `images`, `quick-edits`, `touch-shell-edits`, `touch-shell-style`, `touch-shell-tools`): 77 passed, 3 skipped. The pull request's CI runs the whole GUI suite.
- Not run: the comparison with Archi's images, as no figure, connection, or text is drawn in another way. The upload of an image of 8 MiB over a slow connection was not tried; the tests hold that its limit is 60 s.

## Known limitations and follow-up

- A new view in the touch shell gets its viewpoint by a second edit, once the answer to its create is there. An Undo before that answer is of the create, and the second edit is then refused, with a notice. That is as before.
- [#568](https://github.com/SynArch-NL/WebArchi/issues/568) keeps the moves by the keys that are under way when an edit is refused.

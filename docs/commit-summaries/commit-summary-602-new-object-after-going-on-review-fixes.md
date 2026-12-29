# Commit summary: review fixes of what a new object leaves alone (#602)

The findings of the agent's own review of pull request #640, all of which hold: five P2 and one P3. It also builds what the owner was advised on typing.

## The findings

- **What the model tree selects by itself after a Delete counted as the user going on**, so a new object that was asked for meanwhile was not selected. That selection is the app's own now (`TreeRows.tsx`), as the touch shell's already was, and it is left out when the user went on since the Delete.
- **A generated view of the touch shell opened as a move of the user**, unlike a new view. It opens as a move of the app now, also from the sheet of an element (`TouchModel.tsx`, `ObjectSheet.tsx`).
- **A sheet that the user closed while a view was generated** kept that view from opening. Selecting nothing is no going on any more: it takes away what is in front, and chooses nothing in its place (`leaving.ts`).
- **A name that the user began to edit in place** in a view was replaced by that of the new object without a notice, and **one in the model tree** was stored half. Starting to edit a name in place is going on now, in a view of both shells and in the tree (`ViewEditor.tsx`, `TouchView.tsx`, `TreeRows.tsx`). The name of a new object, which the app begins to edit, is not.
- **A view behind another tab of the classic shell** selected its new object, whose properties then showed beside another view. A view that is not in sight selects no new object any more (`viewEdits.ts`).

## Typing

The first commit selected the new object over a text that the user was typing where they were already, and dropped the text with a notice. The advice to the owner, in issue #602, is the other way round: the text stays, and the new object is there without being selected. `wentOn.ts` holds that now. What is typed in any field of the page counts from the first character. A choice, a check box, or a colour applies by itself and does not count. The linked model tree follows the selection that the user made, also while they type, as it takes no field away (`movedSinceNow`).

The row in [the index of decisions](../adr/README.md), the plan of the touch shell, and `docs/testing.md` say so.

## Tests

- `newObjects.test.tsx`: the tree's own selection after a Delete, and none once the user went on; a name that the user began to edit in place in the view and in the tree; a paste that is asked for right after a note, which is the one selected.
- `leaving.test.tsx`: of a generated view and a new view or a new element, the last one asked for shows; a view generated from the sheet of an element opens once that sheet is closed, and so does a new view after it; typing goes on in the details while a new view, element, or generated view comes.
- `touchConnectDropped.test.tsx`: a name in place in the touch shell. `unseenQuestions.test.tsx`: a view behind another tab. `leavingWorkbench.test.tsx` and `create.test.tsx`: typing in the classic shell.
- `wentOn.test.ts` (new): what counts, and until when.

Each of these changes makes at least one test fail: the tree's selection after a Delete as the user's own, or made whatever they did; no going on by a rename in the tree, by `F2` in either shell, or by typing; a generated view as a move of the user, from the menu or from the sheet; selecting nothing as going on; a view behind another tab that selects all the same; and typing that counts for the linked tree.

One is not held by a test: that the app's own edit in place of a new object is no going on. A view selects only the last object that was asked for in it, so it matters only to one that was asked for elsewhere, such as in the model tree, before the view showed its own.

## Validation

- `pnpm check` passes: 8,401 unit and component tests (2 skipped) and the 32 of the performance suite.
- No stack was run for this commit. The smoke suite and the GUI flows of what it touches run again once `main` is merged in, as no stack starts until `main` has Trilibre's current script of the certificate sidecar (#62).

## Known limitations

- A press on what a view has selected already is no selection for the engine and does not count by itself. Editing its name, or typing in its properties, does.
- A switch between the two shells does not count.

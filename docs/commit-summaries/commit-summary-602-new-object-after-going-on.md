# Commit summary: a new object leaves what the user went on to alone (#602)

Closes #602, with its comment: not only what a Redo makes again, but every new object.

## Scope

A new object shows only after the app-api's answer and a read. The app selected it then, whatever the user had selected since, and the text that was being typed there went with that selection. Now the new object is there and nothing else happens when the user went on since they asked for it, or for the Redo: no selection, no name that is edited in place, no focus that moves, in both shells.

## Main changes

- `apps/web/src/model/wentOn.ts` is new and holds the rule in one place: did the user go on since? Every selection that they make counts (`useUserSelection` in `leaving.ts`), and so does another address (`useRoute` in `routing.ts`). What the app selects and where it goes by itself does not. Whoever asks for an object takes the question at that moment, and whatever shows the object asks it right before that.
- **The views, for both shells** (`viewEdits.ts`, `connectionEdits.ts`, `clipboardEdits.ts`, `touchConnect.ts`): the new objects that wait for their read wait with their question. It is from the gesture on, also when that reads or asks something before its edit is sent (`PlaceInOrder.wentOn`).
- **A Redo** (`EditingContext.tsx`) gives its question to the hook of the edit, from when it was asked for. The hooks of an edit no longer get its result, which none used.
- **The model tree** (`treeCreate.ts`, `removeAndDuplicate.tsx`, `TreeRows.tsx`): a new object or a copy is not revealed, selected, or renamed in place after the user went on. The tree also asks between its own selection and the read of the folder that holds the object, for whatever the app selects there by itself.
- **The linked model tree** (`sections.tsx`) follows a new object that a view selected once it has read where that is. When the user goes on while it reads, it stays where it is, whatever it followed.
- **The touch shell** (`TouchModel.tsx`, `ObjectSheet.tsx`): the sheet of a new element does not open, nor does a new view. That a new view opens is now a move of the app and not of the user, so of two new views the last one asked for shows.
- **A generated view** (`generateView.tsx`) opens its tab behind the active one in the classic shell, and not at all in the touch shell.

A new object of the model tree is now selected as the app's own choice, as a copy was. So a text that is typed where the user was already when it comes is dropped with the notice of #571, and no longer applied half. The same holds in the touch shell for a text in the details of a view that a new view takes the place of.

No Archi source was ported. Deviation from Archi: its commands change the model at once, so a new object is selected before the user can go on (`NewElementCommand`, `CreateDiagramObjectCommand`). The rule is a row in [the index of decisions](../adr/README.md).

## Tests

- `newObjects.test.tsx` (new), over the view as stored: a palette's object, a drop, a connection, the Magic Connector's new element, and a paste, each with its Redo, once with a folder selected and its name typed meanwhile, and once without; the question from the gesture on and from the Redo on.
- `create.test.tsx`: the model tree, held before the answer and before the read of the folder; a Redo; a new view; a generated view.
- `leavingWorkbench.test.tsx`: a copy, and the linked tree.
- `touchConnectDropped.test.tsx`: a note of `Add…` and an element that `⊕` brings into the view, with their Redo. `leaving.test.tsx`: a new view, a new element, and a generated view while the user typed in another sheet; another address; two new views.
- `diagram-editing.spec.ts`: a note while a name is typed for an element of the model tree, in a browser, with the reads of the view held.
- Tests that held the behaviour from before were changed. In `leaving.test.tsx`, `leavingWorkbench.test.tsx`, and `relationshipsBefore.test.tsx` the object is now selected before the new one is asked for, so that the new one is still selected and the text is still dropped with its notice. A new view that opened over a sheet and applied the text typed there now stays closed. In `views.test.tsx` a wait for the note goes by its figure, as the test selects another object after it.
- `storedView.ts` knows a paste, and an element that is there again after an Undo.

Each of these changes makes at least one of the tests fail: no question at all (21 tests), none in the views, in the selection of the tree, in its rename, in a duplicate, in the sheet of a new element, in a generated view, or in the linked tree; the question of a Redo from its answer on; that of a connection from when it is sent; another address that does not count; and a new view that opens as a move of the user.

## Validation

- `pnpm check` passes: 8,388 unit and component tests (2 skipped) and the 32 of the performance suite. A comment of `leaving.ts` was reworded after it, and formatting, lint, and the documents were checked again.
- The smoke suite passes with Trilibre `main` at `4dbfd38`: 174 of 174 steps, in both runs.
- The GUI flows of what the change touches, on the smoke stack: 81 passed in the first run, of `diagram-editing`, `tree`, `quick-add`, `connections`, `clipboard`, `generate-view`, `select-actions`, and the touch shell's `views`, `connect`, `edits`, `model`, `menus`, and `style`. Its one failure was the new flow, which typed in the name of a top-level folder, which cannot be changed. The flow now types in the name of an element; a second run, of the suite and of `diagram-editing` alone, passed (13 flows) on the same source code.
- Not run: the rest of the GUI suite, which the pull request's CI runs, and the new flow on the code from before.

## Known limitations and follow-up

- Typing where the user was already is no going on: the new object is selected as nothing else was, which the issue asks for, and the notice tells of the text.
- A press on an object that is the selection of a view already is no selection for the engine, and does not count.

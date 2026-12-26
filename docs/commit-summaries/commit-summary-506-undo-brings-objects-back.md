# Commit summary: an Order ▸ or a Delete from View right after an Undo counts what it brings back (#506)

Closes #506.

## Scope

Order ▸ and Delete from View (keep children) depend on every child of a container. Since #476 they count the new objects of the view's own edits, which the view shows only after its read. An Undo that brings a deleted object back, or a Redo of a create, runs in the command stack, outside the view's edits, so they did not count its objects: the Order left the restored object in front, and the delete that keeps the children deleted it with the container.

They count them now, in both shells, which share this code. As with #476, the gesture reads the view itself in its turn and is made on that read, and what is asked for after it is stored after it (#510).

## The comparable paths

Every path outside the view's own edits that can add objects to an open view:

| Path | What the app-api is sent | Now |
| --- | --- | --- |
| Undo of Delete from View, of Cut, and of Delete from Model in the view | `restore` | counted |
| Undo of Delete from View (keep children) | a compound with a `restore` | counted: the container comes back |
| Undo of a delete in the model tree: an element or a folder with elements that the view shows | `restore` | counted |
| Undo of a delete of another view that this one refers to | `restore`, which brings the reference back | counted |
| Redo of a create, a paste, a drop from the model tree, the Magic Connector's or `⊕`'s new element | `restore`, or a compound with one | counted |
| An import into the model, its Undo, and its Redo | `importModel`, `replaceModel` | counted, whatever they change, as the operation does not tell |
| The Undo and the Redo of a CSV import | `replaceModel` | counted for the same reason, although it brings no object |
| Another tab's change, also a paste made there | an event with the types of its operations (ADR-0019) | counted when a type can add objects |
| Changes that the event stream missed | a `hello` with another last change | counted, as they are not known |
| An Undo whose answer was lost | as the Undo | counted, as it may have been stored |
| Generate View, a duplicate of a view, and the Undo of a delete of a view | a view of its own, which is not open | not counted |
| A nesting by another tab, and the Undo or Redo of a nesting | an event with `reparentComponents`, or `reparentComponents` itself: an object of the view comes into another container | counted since the review of the pull request (`commit-summary-506-review-fixes.md`) |
| Undo or Redo of a move, an Order ▸, a format, a name, or a connection | no object comes into a container | not counted once answered ([#585](https://github.com/SynArch-NL/WebArchi/issues/585)) |
| A CSV import, a duplicate of an element, a new ID for a stored object | no object comes into the view | not counted |

There is no other way in which the web restores objects: a `restore` is sent only as an inverse.

## Main changes

- `packages/editing/src/adds-objects.ts`: `addsObjects`, moved from the web's `viewEdits.ts`, knows the inverses and the import too; `mayAddObjects` tells it from the types that an event names.
- `apps/web/src/editing/addedObjects.ts` and `EditingContext.tsx`: the editing keeps when objects were added last, in the order of events that the reads of views share, and how many Undos and Redos are under way. `mayLackObjects` tells whether a view whose read began at a moment may lack some.
- `apps/web/src/views/viewEdits.ts`: `runOnChildren` asks for that beside the view's own new objects.
- `docs/adr/0014-operations-api.md`: the bullet of #476 names the other ways, what was not chosen, and what is left. `docs/testing.md`: how `addsObjects` is held to the app-api.

## Choices

- **An Undo or a Redo under way. Chosen:** it counts whatever it does, as which edit it is of is known only in its turn. **Not chosen:** telling its operation from the command stack at its turn, which costs a way through the stack, only to make a gesture on a scene that is about to change.
- **One that brings no object, once answered. Chosen:** it does not count, as before. **Not chosen:** counting every Undo and Redo until the read: what a gesture does on a scene that such a step left behind is the decision of #566, for the drags as well.
- **Which view. Chosen:** the objects count for every open view, at one read more for a gesture in another view in that short time. **Not chosen:** looking for the view of each container, which an operation does not name and an event cannot tell.
- **Another tab's change. Chosen:** it counts. A new object changes no version of its siblings or its container, so no conflict would keep Delete from View (keep children) from deleting it. **Not chosen:** Undo and Redo alone, as the issue asks for every path.

## Archi

No Archi code was ported. The behaviour follows:

- `com.archimatetool.editor.diagram.commands.DeleteDiagramObjectCommand`, whose `undo` puts the object back at its place in its parent's children, and `CreateDiagramObjectCommand`, whose `redo` adds it at the end;
- `com.archimatetool.editor.diagram.actions.ObjectPositionAction` and `DeleteContainerAction`, which take the children as they are when they run.

Archi has one user and shows every command at once, so it knows no such wait, and no change by another tab.

## Tests

- `apps/web/test/addedObjects.test.tsx`, over a view that stores what it is sent (`apps/web/test/storedView.ts`): both gestures after an Undo of Delete from View, an Undo of a delete in the model tree, a Redo of a create, an import, another tab's change, and a missed one, each before the view has read it; Order ▸ while each Undo and Redo is under way; after an Undo of Delete from View (keep children), and after one whose answer was lost; an Undo after such an Order ▸; and Order ▸ without a read of its own once the view has read the object, and after an Undo that brings none.
- `apps/web/test/touchMenus.test.tsx`: both gestures after an Undo in the touch shell.
- `apps/web/test/touchEdits.test.tsx`: its made-up inverse of a delete has the form of the contract now, which the editing reads; what the tests check is the same.
- `packages/editing/test/adds-objects.test.ts`: the forms of the operations, and the types of an event.
- `apps/app-api/test/adds-objects.test.ts`: a new object, a paste, the deletes, a generated view, and an import, each with its Undo and its Redo on a stored model: `addsObjects` says what they do to the views. The round trip of every operation (`round-trip.test.ts`) fails for an operation that adds an object to a view as it runs there and that `addsObjects` does not know: an `addComponents` and a `paste`. A type that adds one only in another case is left to the table and the review.
- Mutations, over the tests of these files (38 of the web, 22 of the editing package, 8 of the app-api):
  - the view counts only its own edits, as before: 20 of the web's fail;
  - an Undo or a Redo under way does not count: 4; an answered one does not: 11; one whose answer was lost does not: 1;
  - another tab's change does not count: 2; a missed one does not: 2;
  - the objects count for ever, also once read: 1; every Undo and Redo counts until the read: 1;
  - a `restore` adds nothing: 10 of the web's, 5 of the editing package's, and 5 of the app-api's; a `restore` of a whole view or a relationship counts: 2 and 1 of the last two;
  - an import adds nothing: 2, 1, and 1; its inverse adds nothing: 1 of the app-api's; a compound is not looked into: 2, 1, and 1; a paste adds nothing: 2 of the app-api's, the round trip among them.

## Validation

- `pnpm check`: green. Unit suites: 409 files, 6,494 tests passed and 2 skipped; performance suite: 7 files, 32 tests.
- Smoke on a fresh smoke stack with Trilibre `main` at `0c7ab0c`: `pnpm smoke:integration`, 172 of 172 steps passed; the GUI specs `diagram-editing.spec.ts`, `clipboard.spec.ts`, `touch-shell-menus.spec.ts`, `live-updates.spec.ts`, and `import-model.spec.ts`: 19 passed, and 3 passed in the project of the tests that run alone. The rest of the GUI suite was not run locally; CI runs it.
- No GUI spec makes a gesture inside the time between an Undo and the view's read, which lasts one write and one read; the unit tests above hold it.
- Not run: the comparison with Archi's images (`pnpm compare:archi`), as this changes no drawing.

## Known limitations and follow-up

- An Undo or Redo that takes an object of the container away or changes it, answered and not read yet, still leaves it as it was on the scene that the gesture is made on: after the Undo of a create, of a drag of a sibling, or of an Order ▸, and after the Redo of a delete. An Order ▸ or a Delete from View (keep children) names the object that is gone or changed, so it is refused, with a notice, and the model is read again. Nothing wrong is stored. It is so on `main` too ([#585](https://github.com/SynArch-NL/WebArchi/issues/585)).
- Changes that the event stream missed count only when the tab finds that it missed some, which it does not when it read the model in between ([#586](https://github.com/SynArch-NL/WebArchi/issues/586)).
- A drag right after an Undo of a shown edit ([#566](https://github.com/SynArch-NL/WebArchi/issues/566)), and an Undo that overtakes an edit that waits in the view's order ([#567](https://github.com/SynArch-NL/WebArchi/issues/567)), stay as they are. The entries of the menus still follow the scene shown ([#507](https://github.com/SynArch-NL/WebArchi/issues/507)): the object that was in front until the Undo gets no Bring to Front before the read.

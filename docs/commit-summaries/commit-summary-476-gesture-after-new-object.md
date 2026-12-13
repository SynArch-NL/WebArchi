# Commit summary: a gesture right after a new object counts the new object, as Archi does (#476)

Closes #476.

## Scope

Since #448 a view shows most of its own edits at once, but new objects (a create, a paste, objects added from the model tree) appear only after the view's read. Two gestures depend on every child of a container and differed from Archi in that window: Order ▸ ordered only the siblings shown, so the new object stayed in front, and Delete from View (keep children) did not take a new child along. Archi shows a new object at once and counts it. This workset makes both gestures wait for the read that shows the new objects and then count them, in both shells, and records the choice in ADR-0014.

## Changes

- **The view's edits** (`apps/web/src/views/viewEdits.ts`): the view counts its own edits that add objects (`addsObjects`: a paste, an `addComponents` with an object, also inside a compound; the palette's create and a drop of the model tree through `guardedNew`) from the moment they are asked for until they are answered, and then keeps the time of the last answer until a read of the view that began after it is shown. A dropped edit, and one that changed nothing, needs no read. `whenNewShown` runs a gesture at once when no such edit waits, or else right after that read is shown, in the order asked for. The guard of an edit carries `addsObjects`, set by an internal argument of `guardedInOrder`; the public `guardedInOrder` of `ViewEdits` is unchanged.
- **Order ▸ and Delete from View (keep children)** (`apps/web/src/views/arrangeEdits.ts`): both take the selection when they are asked for and compute their edit through `whenNewShown`, on the scene that the engine shows then. The body of Delete from View (keep children) moves unchanged into `deleteKeeping`. Both shells use these functions, so both follow.
- **ADR-0014**: the bullet on the own edits that a view shows at once now points to a new bullet, which records the choice, what it waits for, what needs no read, the alternatives not chosen, and that the menus' entries follow the scene shown.

## Choices

- **Chosen: wait for the read**, then count the new objects, as Archi does. The two gestures are rare right after a create or a paste, and the wait is the time of one answer and one read. **Not chosen: showing new objects at once**, as the other own edits are shown: for a paste the app-api decides the IDs of copied concepts, references or copies, and places, and for a drop of the model tree the connections that come along, so the web would build a truth of its own beside the app-api's (AGENTS.md, "Architecture boundaries"), and much more code than the issue needs. **Not chosen: refusing the gesture with a notice** while a new object is not yet shown, which would not give Archi's result, which the issue's acceptance asks for.
- **Chosen: the selection as asked for**, not the one after the read, which selects the new objects as Archi does when they appear.
- **Chosen: a waiting gesture is dropped by a refusal** of an edit of the view, or one whose outcome is not known, the edit that adds objects included, and the message of the dropped edits counts it, as for the gestures prepared outside the view's order (#457): it was asked for on a scene that showed the refused edit (corrected by the review fixes, `commit-summary-476-review-fixes.md`). **Not chosen: making it on the read after the refusal**, as this workset first did, which would make a gesture on a scene that the user did not see when asking for it.

## Tests

- `apps/web/test/views.test.tsx`, in the group of #448, over the route that keeps every version and holds the first answer: a note created in a group, then Order ▸ Bring to Front of a sibling: nothing is sent until the read that holds the note, and then the sibling is placed in front of the note, as Archi does; a paste, then Bring to Front of the first group of the view: in front of the pasted object; a note created in a group, then Delete from View (keep children) of the group: the note moves out with the other children; a note refused, then Order ▸: it is made on the read after the refusal, with the children as read (the review fixes drop it instead, and this test with them).
- `apps/web/test/touchMenus.test.tsx`: the touch shell's Order… ▸ Bring to Front right after a paste waits for the read and places the group in front of the pasted object.
- `apps/web/test/arrangeShown.test.ts`: the edits given to `arrangeEdits` have `whenNewShown`.
- Mutations: with `whenNewShown` running every gesture at once, the five new tests fail (the order or the moves lack the new object, or the gesture is sent before the read); with `runEdit` not counting an edit that adds objects, the paste test of the classic shell fails.

## Validation

- `pnpm exec vitest run` in `apps/web` of `views.test.tsx`, `touchMenus.test.tsx`, `arrangeShown.test.ts`, and `ownScene.test.ts`: 139 tests passed. `tsc -b` of `apps/web`, ESLint and Prettier of the changed files, and `pnpm docs:check`: clean.
- `pnpm check`: green. Unit suites: 386 files, 5739 tests passed and 2 skipped; performance suite: 7 files, 32 tests.
- Smoke on a fresh smoke stack with HealthyData `main` at `7befee5`: `pnpm smoke:integration`, 169 of 169 steps passed; GUI specs `diagram-editing.spec.ts`, `clipboard.spec.ts`, and `touch-shell-menus.spec.ts`: 18 passed and 1 passed in the project of the tests that run alone. The rest of the GUI suite was not run locally; CI runs it.
- Not run: the comparison with Archi's images (`pnpm compare:archi`); this changes no figure, connection, or text drawing.

## Known limitations and follow-up

- The entries of the menus follow the scene shown: until the read, an entry that only a new object would enable, such as Bring to Front of the object in front of its siblings, is not offered ([#507](https://github.com/SynArch-NL/WebArchi/issues/507)).
- An Undo or Redo that brings objects back into the view (the undo of a delete, the redo of a create) is not counted: those run in the command stack outside the view's edits, and the view shows them only after its read ([#506](https://github.com/SynArch-NL/WebArchi/issues/506)).
- A waiting gesture is lost when the view closes before the read, as the selection of new objects is.

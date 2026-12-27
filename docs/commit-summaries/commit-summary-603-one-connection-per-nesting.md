# Commit summary: a relationship keeps one connection when an element is nested again before the view has read (#603)

Closes #603.

## Scope

An element that was nested in another one, taken out, and nested again before the view had read itself got a second connection for the same relationship between the same two objects. Once the element was outside, the view drew two lines, the second one bent.

ARM adds the connections that the view lacks, and looked for them in the scene that the drag left. The connection that the first nesting added is not on that scene before the next read, so ARM added it again. This is so since ARM came (iteration 12).

The edits that depend on such a connection or object now read the view themselves in their turn, when an edit before them added what the view does not show yet.

## Main changes

- **What an edit adds** (`packages/editing/src/adds-connections.ts`, new): the connections of an operation, with their ends.
- **The view's edits** (`apps/web/src/views/viewEdits.ts`), which both shells share:
  - The view keeps the connections of an edit from when it is handed over until a read shows them, beside the new objects that it kept already (#476).
  - `armFor` reads the view in its turn when such a connection lies between the parent and one of the elements that it gets, or when the view changed by another way since its last read. It serves a move, a new element of the palette in an element, and a drop into an element.
  - `addFromModel` reads the view in its turn when an edit before the drop adds objects, and connects the dropped elements to what is stored.
- **The view as stored** (`apps/web/src/views/viewScene.ts`): `storedScene` hides the nested connections that the model's ARM settings hide, where it took Archi's defaults. A drop asks which connections show, for a relationship to a relationship.
- **ADR-0014** has a bullet for the choice with the alternatives. `docs/testing.md` says where the tests hold what.

## Choices

- **Reading the view in the edit's turn,** as Order ▸ and Delete from View (keep children) do, in the cases above only. A nesting of another element in the same parent waits for nothing more than before. The alternatives are in ADR-0014.
- **When the view cannot be read,** the nesting is stored without new connections, as it was already when the relationships could not be read. A drop is not made, with a notice.

## The comparable places

- **A drop from the model tree into an element:** shares `armFor`.
- **The connections of a drop from the model tree:** the same cause, with the opposite result. Two related elements that were added one right after the other got no connection between them. Corrected here.
- **An Undo or a Redo of a nesting:** since #566 the view shows at once what it leaves, the connection among it. A test for each holds that no connection is missing or double after it.
- **A new element in an element:** has no relationship of its own yet. ARM can add a connection from the parent to another connection there, which now counts too, as it shares `armFor`.
- **A drawn connection and the Magic Connector:** the user chooses the relationship, and may draw a second connection of it, as in Archi.
- **A paste:** adds connections only between objects that it adds itself.

## Archi

No Archi code was ported. In Archi each command changes the diagram before the next gesture starts, so `CreateNestedArchimateConnectionsWithDialogCommand` and `ArchimateDNDEditPolicy` always see the connections and objects of the one before.

## Tests

- `apps/web/test/nestedConnections.test.tsx` (new, 8 tests, over the view as stored): an element nested, taken out, and nested again; the same with ARM's question, which is asked once; with a view that cannot be read; after an Undo and after a Redo of the nesting; beside a connection of another tab; two elements in one parent, which wait for no read; and two related elements dropped one after the other.
- Five of them fail on the code before this change: the first three, the one with another tab's connection, and the drops. The Undo and the Redo hold what #566 brought, and the two elements in one parent hold that nothing waits longer than it must.
- `packages/editing/test/adds-connections.test.ts` (new, 3 tests).
- `apps/web/test/views.test.tsx`: three tests of #566 let the view be read, as the gesture after an Undo under way reads it now. What they hold is unchanged.
- `apps/web/test/storedView.ts` knows connections that an edit adds, and the concepts that a read names.

## Validation

- `pnpm check`: the steps before the unit tests are green. The unit tests found the three tests of `views.test.tsx` named above; after their correction that file and the new one pass. The whole check was run again on the review fixes, which follow this commit.
- On a fresh smoke stack with Trilibre `main` at `f1d63cd`: a flow of its own, not in the repository, on an imported model with nested compositions and no connections. With each read of the view 1.5 s late, an element dragged out, in, out, in, and out, 0.3 s apart, has one connection, where it had two before.
- On the same stack, the GUI specs `arm`, `quick-edits`, `quick-add`, and `touch-shell-edits`: 21 passed and 2 skipped. `pnpm smoke:integration` and the rest of the GUI suite were not run locally; CI runs them.
- Not run: the comparison with Archi's images (`pnpm compare:archi`), as no figure, connection, or text is drawn in another way.

## Known limitations and follow-up

- A view that holds a double connection already keeps it. The user takes the extra one out with Delete from View, which leaves the relationship in the model.
- An element taken out of a parent whose relationship has no connection in the view shows no line: #604.

# Commit summary: an element taken out of another one shows the relationship that its nesting stood for (#604)

Closes #604.

## Scope

An element that a view nests in another one without a connection of their relationship lost sight of that relationship when it was dragged out: the model has the composition, and the view drew no line. A drag out of an element now adds the connection that the view lacks, in the same edit.

Archi stores a hidden connection when an element is nested by hand. A file may leave it out, as the nesting shows the relationship already: files that another tool wrote do, and so does Archi's own demo model, twice in its Application Structure View.

## Main changes

- **The rule** (`packages/editing/src/arm.ts`): `leavingConnections` gives the connections that the view lacks between an element's object and those that leave it. It asks ARM's ported rule (`missingNestedConnections` of `packages/core/src/nested-relations.ts`), which is unchanged. `missingOperations` makes the operations, for ARM too.
- **The view's edits** (`apps/web/src/views/viewEdits.ts`), which both shells share: `addedByMoves` takes the place of `armOfMoves`. It adds what the move took out of an element, and then ARM's part for what it nested in one. It goes by the relationships of the parent that the element left, and by the view, as ARM does (`knownInTurn`, #603): when an edit before the move may have changed them, both are read in its turn.
- **The decision** is a row in `docs/adr/README.md`, worked out in `docs/archi-analysis.md` §4.4, with a line in the deviations of iteration 12 in `docs/development-plan.md`.

## Choices

- **Which relationships.** Those that ARM would connect if the element were nested now: of the types that the model's settings hide in a nesting, and none when the two have a connection of such a relationship in that direction already. So a view that shows one of two relationships goes on showing that one.
- **The setting "Offer to create new relation when moving an element to a new parent element"** does not matter for a move out, as the relationships exist already. ARM's connections for a nesting depend on it, as in Archi. Without implicit connections a nesting hides nothing, and a move out adds nothing.
- **A drag straight from one element into another** adds the connection to the one that it left, and ARM does its part for the other.
- **When the relationships or the view cannot be read,** the move is stored without a connection, as a nesting is.

## Archi

A deviation: `ArchimateContainerLayoutPolicy.getAddCommand` adds connections only when the new parent is an element (`CreateNestedArchimateConnectionsWithDialogCommand`), never for the parent that is left. The reason is above. No Archi code was ported in this change.

## The comparable places

- **Delete from View (keep children):** the parent leaves the view, so there is nothing to connect to.
- **Delete from View and a new drop from the model tree:** the drop connects the new object to what the view shows already.
- **Cut and Paste:** adds connections only between the objects that it pastes, as in Archi, so an element that is cut from its parent and pasted beside it gets no line to it. It makes new objects and is no move, and stays as it is.
- **An Undo or a Redo** of the drag takes the connection along, as it is one edit.
- **The import** changes nothing in the file, as before.

## Tests

- `packages/editing/test/arm.test.ts`: the connections in both directions, none beside one that the view has, none of a type that a nesting does not hide, and none without implicit connections.
- `apps/web/test/nestedConnections.test.tsx`: the connection in the edit of the move, and one Undo for both; one connection after in, out, in, and out, whether the view has read it yet or not; both connections when the element goes from one into another; and the move alone without a relationship, or when it cannot be read. One test of #603 expected a move out to be sent before a read that it waits for now.
- `tests/gui/specs/arm.spec.ts`: Customer Data Access dragged out of its parent in the demo model's Application Structure View shows its composition, one Undo takes it back, and out, in, and out without a pause leaves one line.

## Validation

- `pnpm check` was run on the review fixes, which follow this commit.
- On a fresh smoke stack with Trilibre `main` at `f1d63cd`: the GUI specs `arm`, `quick-edits`, `quick-add`, `connections`, `diagram-editing`, `clipboard`, and `touch-shell-edits`: 47 passed and 2 skipped. A flow of its own, not in the repository, on an imported model with five nested compositions and no connections: each capability dragged out once has one line, also with each read of the view 1.5 s late.
- Not run: `pnpm smoke:integration` and the rest of the GUI suite, which CI runs, and the comparison with Archi's images (`pnpm compare:archi`), as no figure, connection, or text is drawn in another way.

## Known limitations and follow-up

- The line shows after the answer and the read that follows it, as what a drop adds does.
- An element that was taken out before this change has no line. Dragging it in and out again adds it.

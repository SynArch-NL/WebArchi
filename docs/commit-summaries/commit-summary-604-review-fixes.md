# Commit summary: the review fixes of the connection of an element that leaves another one (#604)

The own review of the pull request for #604: two reviewers, one for correctness and the tests, one for the documentation with the rules and security. Each finding on the behaviour was reproduced with a test. No P0 or P1.

## Scope

A drag out of an element went by relationships that were read up to a minute before. When one was deleted just before the drag, the move asked for a connection of a relationship that was gone, and the app-api refused the whole move.

## Main changes

- **A drag out reads the relationships anew in its turn,** once the edits before it are answered (`knownInTurn` of `apps/web/src/views/viewEdits.ts`). It costs one read of the relationships, while the screen shows the move already.
- **A drag out reads the view only for a relationship to what leaves.** It also read it when the parent had a relationship to another relationship, which only ARM connects.
- **A relationship of an element to itself,** between two objects of that element, gets one connection and not one each way (`leavingConnections`, `packages/editing/src/arm.ts`).
- **Documents:** the bullet of issue #603 in ADR-0014 holds a move out too. `docs/archi-analysis.md` §4.4 speaks of the moves in a view, as Archi's drop from the model tree adds connections as well. `docs/testing.md` names the new GUI flow. The comment of `leavingConnections` says that the rule holds per direction.

## Findings not fixed

- **ARM at a nesting has the same weakness,** and had it before: a nesting right after a delete of the relationship between the two is refused. Reading anew there too was tried and taken back. ARM's question then waited for the answer of the edit before it, where `quick-edits.spec.ts` holds that it opens at once. It is issue #609.
- **A drag straight from one element into another** reads the view twice when something changed before it: once for the element that it leaves, and once for ARM. It is rare and costs one read.
- **Cut and Paste** of a nested element adds no line to the parent that it was cut from, as in Archi. The first summary says why.

## Tests

- `apps/web/test/nestedConnections.test.tsx`: several objects dragged out together, into a group; the model's own ARM settings; a relationship deleted since it was read; a parent with a relationship to a relationship; and relationships that cannot be read.
- `packages/editing/test/arm.test.ts`: a relationship of an element to itself.
- Mutations over the two files: ten one-line changes of the rules each fail at least one test, among them that only the last of several children gets its line, that the settings of the model do not count, that the offer of new relationships does, and that a move out takes the relationships from the cache.

## Validation

- `pnpm check`: green. Unit suites: 428 files, 7,325 tests passed and 2 skipped; performance suite: 7 files, 32 tests.
- On a fresh smoke stack with Trilibre `main` at `f1d63cd`, the GUI specs `arm`, `quick-edits`, `quick-add`, `connections`, `diagram-editing`, `clipboard`, and `touch-shell-edits`: 46 passed, 2 skipped, and 1 failed. The one that failed is the Magic Connector's flow in `connections.spec.ts`: the pointer had opened a submenu over the item that the flow then clicked, which this change does not touch (#610). The spec was run three times over on a new stack after that, all green.
- On the same stack, the flow on an imported model with five nested compositions and no connections, which is not in the repository: each capability dragged out has one line, however often and fast it went in and out, also with each read of the view 1.5 s late.
- Not run: `pnpm smoke:integration` and the rest of the GUI suite, which CI runs, and the comparison with Archi's images, as no figure, connection, or text is drawn in another way.

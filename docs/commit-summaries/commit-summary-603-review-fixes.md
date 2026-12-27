# Commit summary: the review fixes of one connection per relationship (#603)

The own review of the pull request for #603: three reviewers, each with one angle (correctness, tests, documentation with the rules and security), and a second one that went over their fixes. Each finding on the behaviour was reproduced with a test before it was fixed. No P0 or P1.

## Scope

The first version read the view in the turn of a nesting or a drop, but went by too little of what the edits before it changed, and read more than it needed.

## Main changes

- **What ARM goes by** is one function, `knownInTurn` of `apps/web/src/views/viewEdits.ts`: whether the edits before may have changed it, then the relationships, and then the view only when a relationship leaves something to connect.
  - The relationships are read anew too. They came from the cache, so a second nesting asked again for the relationship that the first had just made, and stored it twice.
  - A connection from the parent to the connection of another relationship is no longer missed after a nesting in between.
- **What an edit changes of the connections** (`packages/editing/src/connection-changes.ts`, renamed) holds a reconnect and a turn of relationships too. A nesting made while one of these reads its ends stored a second connection, or none.
- **A drop from the model tree** (`addFromModel`):
  - A relationship that a nesting before it connected got a second connection.
  - An element is connected by a relationship that the edit before the drop made.
  - It stays in the container where the user saw it (`shown` of `dropPlan`, `packages/editing/src/tree-drop.ts`). With the first version it followed a container that someone else had moved.
  - Views, and copies of elements, read nothing, as they connect nothing.
  - Behind an edit that is refused it reads nothing more, and shows no second notice.
- **Documents:** the bullet of #603 in ADR-0014 says when an edit reads, which versions it expects, and what does not count (known limitations). Its bullet of #498, `docs/testing.md`, and the comments of `apps/web/src/editing/` that spoke only of Order ▸ and Delete from View (keep children) follow.

## Findings not fixed

- **A view that was closed and opened again** before it had read itself does not count the connections of its edits before that. It is so for new objects and nestings too, which is issue #587; ADR-0014 names it.
- **A delete, reconnect, or turn of a connection in another tab, or in another open view,** counts only once the view has read it. It was so before, and ADR-0014 names it. To count them, every such change would cost Order ▸ and Delete from View (keep children) a read too, as they share the count.
- **A nesting or a drop right after a new object** waits for one read when it has something to connect. The web's editing counts every new object for the gestures that depend on it, and does not tell which ones matter here.

## Tests

- `apps/web/test/nestedConnections.test.tsx` holds 28 cases now: a relationship in either direction; a first nesting that is answered while only its read is late, as in the issue; a question asked once with answers that stay fresh, as in the app; a connection to a connection, for a nesting and for a drop, also one that another tab added; drops into an element, of a relationship, after another tab's new object, into a container that another tab moved, and behind a refused edit; the model's own ARM settings; and seven gestures that need no read of their own.
- `apps/web/test/views.test.tsx`: a nesting right after a turn of the relationship between the two.
- `packages/editing/test/connection-changes.test.ts`: a reconnect and a turn.
- Mutations over `nestedConnections`, `views`, and `addedObjects`: 24 one-line changes of the rules each fail at least one test, among them that connections are forgotten at the answer instead of at the read, that they are never forgotten, that a reconnect or a turn does not count, that the relationships come from the cache or are read before the edits are answered, that the view is read when nothing is to be connected, and that a drop always or never reads it.

## Validation

- `pnpm check`: green. Unit suites: 428 files, 7,311 tests passed and 2 skipped; performance suite: 7 files, 32 tests.
- On a fresh smoke stack with Trilibre `main` at `f1d63cd`, the GUI specs `arm`, `quick-edits`, `quick-add`, `connections`, `diagram-editing`, and `touch-shell-edits`: 41 passed and 2 skipped.
- On the same stack, the flow of the issue on an imported model, which is not in the repository: with each read of the view 1.5 s late, an element dragged out, in, out, in, and out, 0.3 s apart, has one connection and one line.
- Not run: `pnpm smoke:integration` and the rest of the GUI suite, which CI runs, and the comparison with Archi's images, as no figure, connection, or text is drawn in another way.

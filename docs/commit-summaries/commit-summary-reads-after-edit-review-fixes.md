# Commit summary: the review fixes of the reads after an edit

## Scope

The own review of pull request #117 (issue #71), the full form, posted on the pull request as a COMMENT review with seven inline findings. All seven are fixed in this commit; none is left.

## Changes

- **`addComponents` reads everything but the images** (`packages/editing/src/reads-of.ts`): an added component makes its concept used in views, which the tree and the relations list show in italics; the view and the views that use the concept alone left them stale.
- **The model's last change comes with the answer** (`apps/web/src/editing/EditingContext.tsx`): every operation rewrites it, and the validator and the list of models show it, but a decision of one view did not read the model. The context now puts the answer's `lastChange` into the cached model and the cached list of models (`takeLastChange`), so that no read is needed for it; the table's header says so.
- **An undo or redo never confirms a gesture:** `markStale` takes the step, and only a run of a move, a reparent, or a bendpoint change waits for the quiet time; the inverse shows nothing before its read, so it flushes at once.
- **Counts per kind instead of the last flush's kinds:** `stale`, how many times each kind of read was marked stale, replaces `changed`; the model tree sums the counts of the model, the tree, and the folders and reads again when the sum grew since it looked, so that two flushes in one render lose nothing.
- **A guard's hold ends when the view closes** (`apps/web/src/workbench/views/ViewEditor.tsx`): the holds of the guards that have not ended are kept in a set and released at unmount, beside the gesture's, so that ARM's question open when a view closes itself leaves no hold behind.
- **The engine's `destroy` ends a pointer gesture for the host** (`packages/diagram/src/dom.ts`): `onGesture(false)` after the key moves are flushed, as the contract says.
- **Every key under the model's has a kind** (`apps/web/src/api/queries.ts`): the grants are `access`, and any other key that the kinds do not name is `other`; both are among everything, so that a key added beside `queryKeys` is read again whenever everything is, as before.
- **Tests:** the table's test for `addComponents`; the kinds of the grants and of an unknown key; the last change in the model after a move without a read; the view read at once after an undo; the gesture ended by `destroy`.

## Archi sources

None.

## Validation

- `pnpm test` of the affected packages: the web's editing, queries, tree, properties, views, and validator tests (114), the editing package (118), the diagram's `dom.test.ts` (53), and the app-api's `reads-of.test.ts` (2) pass; `pnpm typecheck` and `pnpm lint` pass.
- On the `webarchi-smoke` stack, rebuilt from clean in one stack session with HealthyData `main` `5cd8efb`: `pnpm smoke:integration` and `pnpm test:gui` after this commit, recorded in the pull request.

## Limitations and follow-up

- None beyond those of the first commit summary.

# Commit summary: a moved element stays in the model tree when a click ends the read of its new folder (#582)

Closes #582.

## Scope

After a move in the model tree, or its undo or redo, a click could make the moved element vanish from the tree for a moment and take the keyboard's focus along, so that the next key, such as Delete, did nothing. A GUI flow failed on it in CI. This workset fixes the read behind it, for every read that the web makes outside a component, in both shells.

## The cause

TanStack Query shares one read among all who ask for a query. It counts only the components that show the query. When the last of them leaves while the query is being read, it cancels the read, restores the state from before it, and answers whoever waited with that old data, as if it were the answer. Only without old data does it throw a `CancelledError`.

After a move the tree reads its open folders again and takes the answers together. When the Properties panel shows one of these folders, a click on another object takes the panel away from it. The tree then got that folder as it was before the move, beside the new state of the other folder: the element stood in neither, until the folder was read a second time. The helper for such reads, `uncancelled`, read again after a `CancelledError` only, so it did not see this.

## Main changes

- `apps/web/src/api/queries.ts`: `readQuery(client, options)` replaces `uncancelled`. It takes data in two cases only: the data is fresh by the caller's own `staleTime`, or the query got it since the read began and no write has marked it stale since. Otherwise it reads again. After ten reads without such data it throws a `CancelledError`, and never hands out the old data.
- Every read outside a component uses it: the model tree, Show in Model, the Validator, Save As Template with its thumbnails, the touch shell's Browse, new model, and validator sheet, the versions that edits expect, and the relationships that connections read.
- Six reads used no helper at all and now do: those of ARM and of a drop from the model tree (`viewEdits.ts`, which #511 names too), the rules' read of the relationships under the pointer (`connectionEdits.ts`), and the two of a thumbnail.
- `apps/web/src/editing/EditingContext.tsx`: an edit that is answered after its workbench closed marks what it changed as stale. A read that is under way at that moment is now started again, as its answer from before the edit would take the mark away. `readQuery` made this needed: it reads a folder again whose read the closing workbench cancelled.
- `tests/gui/specs/acceptance.spec.ts`: a comment says why the flow clicks the moved row without a wait for the tree. The flow stays as it was, so it shows a return of the defect.

## Behaviour that differs otherwise

- A rename in a view, in both shells, expects the version that the concept has now. A selection elsewhere right after it could make it expect the version from before someone else's change, and be refused as a conflict.
- A read is cancelled and made again where it was cancelled and its old data taken: one request more in that case, none in any other.

## Tests

- `apps/web/test/move.test.tsx`: the tree with the Properties panel, a move, and a click on the moved row while its new folder is read. The row stays in its old folder, then stands in the new one, keeps the focus throughout, and Delete asks its question.
- `apps/web/test/queries.test.ts`: `readQuery` for a query marked stale whose last observer leaves; for one without a mark (`staleTime: 0`, and data that grew old); an answer that is in before the observer leaves; a write just after the answer; `'static'`; a query removed or reset while it is read; another failure; and the end after ten reads.
- `apps/web/test/touchEdits.test.tsx`: the touch shell's rename of a figure, with a change by someone else and a click on another figure during its read.
- `apps/web/test/editing.test.tsx`: an edit answered after the workbench closed, while a folder is read again.

Mutations: with `readQuery` taking any data, as `uncancelled` did, the tests of the tree, of the touch shell, and four of `readQuery` fail. Without the count of the answers the two tests without a mark fail, without the mark the one with a write just after the answer, with the caller's `staleTime` ignored those of the cache and `'static'`, and without the change in `EditingContext.tsx` its own test.

## Validation

- `pnpm check` passes: 6,250 unit and component tests (2 skipped) and the 32 of the performance suite.
- The smoke suite on a fresh smoke stack with Trilibre `0c7ab0c` (`origin/main`): 170 of 170 steps.
- The GUI specs `acceptance`, `editing`, `properties`, and `touch-shell-model`: 30 flows pass; one is skipped on the phone, as always.
- **Proof in the browser:** a copy of the flow, not committed, with the reads of the tree's folders held back by 400 ms after the Redo and 900 ms between the click and the key, three times with the web of `main` and three times with this one, on the same stack. In all six the click cancels the read of the folder. With the web of `main` the element is in no folder after it, the focus is on the page's body, and Delete asks nothing. With this one the element stands in its new folder with the focus, and Delete asks its question.
- Not run: the other GUI specs, which run in the pull request's CI.

## Known limitations

- A read whose last component leaves is still cancelled and made again, rather than kept: the reader outside a component is no observer of TanStack Query.
- #511 asks for a test per read of ARM and of the drop from the model tree. These reads now go through `readQuery`; the tests are still to be written there.

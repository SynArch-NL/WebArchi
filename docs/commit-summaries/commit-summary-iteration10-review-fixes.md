# Commit summary: iteration 10, review fixes

## Scope

The findings of the Claude review of pull request [#14](https://github.com/SynArch-NL/WebArchi/pull/14) (iteration 10), on the branch `iteration10`. Eleven findings: six of correctness, one of test coverage, and four of cleanup. All are fixed here.

## Fixes

**1. Enter in the delete question never confirmed it** (`apps/web/src/dialog/ConfirmDialog.tsx`):

- **The defect:** the question of a delete renders inside the scroll container of the model tree, whose `onKeyDown` handles Enter, Delete, F2, and the Ctrl keys. React passes the keys of the dialog on to it, so Enter on the focused Yes button was taken as the tree's Enter, whose `preventDefault` cancelled the button. Delete in the dialog started another delete.
- **The fix:** a modal question keeps its keys to itself (`stopPropagation` for every key), wherever it is rendered. The dialog of New Multiple... in the Properties tab does the same.

**2. The filtered tree showed stale rows after an edit** (`apps/web/src/workbench/tree/FilteredTree.tsx`):

- **The defect:** the filtered tree can edit since iteration 10, but headless-tree builds its rows again only when the open folders change. After an edit the search answered again, but the rows stayed: a deleted concept showed as "Loading…", and a moved or new one did not show.
- **The fix:** the filtered tree takes a new answer of the search with the folders that are new to it open, which builds the rows again.

**3. Keys that the context menu does not handle reached the tree** (`apps/web/src/menu/ContextMenu.tsx`): the menu is portaled, but React passes its keys on to the component that renders it. Delete or F2 acted on the tree behind the open menu. An open menu now keeps every key to itself.

**4. Undo and Redo keys worked behind a modal dialog:** with fixes 1 and 3, the keys of an open question, dialog, or menu no longer reach the workbench's Undo and Redo keys.

**5. A refused New left the Properties tab waiting to edit a new row** (`apps/web/src/workbench/properties/PropertiesTab.tsx`): when the add of New is refused, the table no longer waits for its row. Before, the next growth of the table, such as the other user's property that made the New conflict, opened an unrelated row for editing.

**6. A cell edit was tied to a row index** (`PropertiesTab.tsx`):

- **The defect:** the commit applied to the row that had the index at that moment.
- **The fix:** the edit keeps the row it started on and applies to it. With several objects, the key of an earlier edit can merge two rows when the table is read again; the value then went to the next row's property.

**7. Tests:** see below.

**8. One source for how long an answer stays fresh** (`apps/web/src/api/queries.ts`, `main.tsx`, `ModelTree.tsx`): `FRESH_FOR_MS` is the query client's default and the time of the model tree's reads, instead of a second constant in the tree.

**9. One collator for Archi's sorting:** the New ▸ menu, the Specialization field, and the check of Sort Properties use `compareLabels` of `@webarchi/core` instead of three collators of their own.

**10. Stale header comment** of `treeMenu.ts`.

**11. The row keys of the tree** are computed when the tree builds its rows, not on every scroll (`TreeRows.tsx`).

## Tests

Each new test fails without its fix:

- `apps/web/test/removeAndDuplicate.test.tsx`: Enter on Yes is not taken by the tree (its default is not prevented), and Delete in the question starts no second delete.
- `apps/web/test/contextMenu.test.tsx`: no key of an open menu reaches the component around it, also those it does not handle.
- `apps/web/test/editing.test.tsx`: Ctrl+Z in an open question undoes nothing.
- `apps/web/test/search.test.tsx`: after an edit, the filtered tree shows the new answer of the search, without the match that left it.
- `apps/web/test/propertiesTab.test.tsx`: a New refused with 409, after which the table grows by the other user's property, edits no row; and a value edited after its name merged two rows goes to the property it started on.
- `tests/gui/specs/acceptance.spec.ts`: the flow confirms the delete with Enter, in the browser.

## Validation

- **Generation, typecheck, lint, formatting, and architecture:** passed.
- **Unit tests:** 1274 tests in 111 files with two workers, the six new ones included; each new one failed with the code before its fix. Performance tests 6 of 6.
- **GUI tests:** 37 of 37 on the smoke stack rebuilt with this web app (5.1 minutes); the acceptance flow confirms the delete with Enter. No 503 answer from the app-api during the run, and the stack held the demo model only afterwards.
- **Integration smoke:** not run again: no app-api, contract, or stack change since the 73 of 73 of the close.
- **Preview:** updated with `pnpm stack:preview:update`, install profile `demo` and its data kept.
- **HealthyData:** `main` `119a9b2` in both stacks (`pnpm healthydata:check`).

## Known limitations and follow-up

- None from the review.

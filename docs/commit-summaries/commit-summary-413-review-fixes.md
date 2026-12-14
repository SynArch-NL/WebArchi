# Commit summary: the review fixes of the touch handle drag that loses its handle (#413)

Refs #413.

## Scope

The own review of the pull request for #413 (correctness, regressions and edge cases; security; tests; documentation and agreements), with a separate refutation of every candidate. One finding held after the refutation (P2); this commit fixes it.

## Review findings

- **correctness-1 (P2), fixed: a drag whose folder read fails during it still kept its label and marker.** The first fix ended a drag when its item left the list, the user may no longer edit, or the item can no longer move. The handle also goes when the open folder's read fails, as after someone else deleted the folder and the live update reads it again: the folder view then shows the error in the list's place, while the query keeps its last items, which still hold the dragged item with its handle. The label under the finger and the crumb's `data-over` marker stayed until the folder view closed.
  - **`apps/web/src/touch/Browse.tsx`:** the condition that ends the drag is now derived from what the folder view renders: `shown`, the items whose rows it shows (none while the read failed), and `hasHandle`, whether a row shows its handle (the user may edit and the item can move). The list and the handle are rendered from the same two, so every way the handle goes (the item left the list, the read failed, the role became reader, the item can no longer move) ends the drag without a move.
  - **`apps/web/test/touchModel.test.tsx`:** a new component test. An editor drags Client by its handle in Business ▸ Actors over the crumb of Business; the folder's GET then answers 404, and the model's event stream sends a `change` event. The error takes the list's place, the label and the marker go, and the finger's release, which reaches the document only, sends no operation. It fails without the fix (the label stays), and also with the fix when the effect reads the query's items instead of `shown`.

Choice:

- **Chosen:** derive the condition from the rendered rows and handle (`shown`, `hasHandle`), used by both the render and the effect, so that a later change to when the handle shows ends the drag too.
- **Not chosen:** adding `read.isError` to the existing condition beside `canEdit` and `canMove`: it fixes this case, but keeps a second copy of the render's condition that can drift from it again, as it did here.

## Correction of the first commit summary

`commit-summary-413-touch-drag-lost-handle.md` says that the effect "now ends every drag whose handle went", and under "Known limitations", "None known". Both said more than that commit did: a drag whose folder read failed during it kept its label and marker. With this commit the statement holds. The first summary is left as it was; this one corrects it.

## Archi sources

None ported. Archi has no touch shell.

## Validation

- The new test fails without the fix, and with the mutation named above; the test of #413's first commit still passes.
- Targeted: `touchModel.test.tsx` and `touchMenus.test.tsx`: 41 tests pass. ESLint and Prettier on the changed files: clean.
- `pnpm check`: run after this change; its result is in the pull request's validation.
- Smoke stack, fresh, HealthyData at `7befee5` (`origin/main`): `pnpm smoke:integration` 169 of 169; GUI `touch-shell-model.spec.ts`: 11 passed. The rest of the GUI suite runs in the pull request's CI.

## Known limitations

None known. A drag also ends when its handle goes for a reason the folder view cannot see in its own rows, as the folder view closing, which unmounts it with its label.

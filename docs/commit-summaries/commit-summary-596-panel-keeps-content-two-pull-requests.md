# Commit summary: the change of a panel that keeps what it shows, in two pull requests (#596)

For #596. The change was too large to review as one, so it is in two pull requests under the same issue. This one, #628, has the rule and the panels that show what is selected. The second, which goes after it and closes the issue, has the lists, the pickers, and the dialogs that read for themselves.

## Scope

This commit takes the places of the second pull request out of this one: each of them is again as it was before #596. Nothing else changes, and both pull requests together are what this branch held before.

## What is where

The line between the two follows the code. The controls of a panel are shared by the panels of a shell, and `apps/web/src/KeptContent.tsx` tells them that they wait: those places are here. A list, a picker, or a dialog that reads for itself has its own buttons, each of which goes by the reads of that place: those are in the second pull request.

| | Here | In the second pull request |
|---|---|---|
| The rule | `panelReads.ts`, `queryClient.ts`, `KeptContent.tsx`, `leaving.ts`, `appliedValue.ts`, `EditingContext.tsx`, and the fields, choosers, and questions that follow it | the reads of a list behind a question (`ConfirmDialog.tsx`), and those of the two pickers (`modelSearch.ts`) |
| Classic shell | the Properties with every tab, and the font, the images, and New Multiple... that they open; the filtered model tree, with the rename, the drag, and the menu | the Validator, the library, the administration of users |
| Touch shell | the details of a concept, a folder, a view, a component, and the model, with their style and properties; the actions above them | the folder view, Move To…, the search, the Validator, the view picker, the picker of Add…, the library, the administration of users |
| Both shells | the gallery of images | Access..., the identities of a user, the sign-in attempts, the Properties Manager, the Specializations Manager, New Model From Template, Manage Templates |

The five summaries before this one are of the whole change, as it was made and checked. What they say of a place in the last column holds with the second pull request.

## Main changes

- The files of the last column are back at their state of pull request #616 (`62543390`), with their styles. `ConfirmDialog.tsx` has no `unanswered` here, as only the second pull request gives it one.
- [ADR-0016](../adr/0016-end-user-authentication-and-https.md) and `docs/testing.md` describe this part, and say that the rest follows under the same issue.

No Archi source was ported.

## Tests

- `apps/web/test/keptPlaces.test.tsx` has the panels, the filtered model tree, the gallery, and the dialogs that a panel opens. The tests of the other places are with the second pull request, and so is the one of the folder view in `keptWaits.test.tsx`.
- `keptContent.test.tsx`, `leaving.test.tsx`, `answeredAgain.test.tsx`, and the GUI flows are about the rule and the panels alone, and have not changed.

## Validation

- `pnpm check` passes on this part alone: 8,105 unit and component tests (2 skipped) and the 32 of the performance suite. After it only this summary changed.
- Not run again: the smoke suite and the GUI specs, as no behaviour is new. Their last run, with Trilibre `main` at `337f3a1`, is in [the summary before this one](commit-summary-596-panel-keeps-content-read-only-review-fixes.md), on both parts together. The pull request's CI runs them on this one alone.

## Known limitations and follow-up

- Until the second pull request, a later read of a place in the last column that fails takes the place of its content, as before #596.
- The other limitations are those of [the summary of what waits](commit-summary-596-panel-keeps-content-read-only.md) and of [its review fixes](commit-summary-596-panel-keeps-content-read-only-review-fixes.md).

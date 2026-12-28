# Commit summary: the lists, the pickers, and the dialogs keep what they show (#596)

Closes #596. The second of two pull requests: [the first](commit-summary-596-panel-keeps-content-two-pull-requests.md), #628, has the rule and the panels that show what is selected, and goes before this one. This one has the places that read for themselves: the lists, the pickers, and the dialogs of both shells.

## Scope

A later read of such a place that gets no answer about its object leaves its content, with what is typed, chosen, or opened there, and a note below it. Nothing can be changed there until it is read again. The owner decided this on 2026-12-28 for every place of the issue's scope, and for the comparable ones: the view picker and the picker of Add… in the touch shell, Manage Templates, and the Validator of the touch shell.

This commit merges the first pull request and keeps these places as they were built and reviewed with it. No behaviour is new in it.

## Main changes

Each place asks `panelReads` (`apps/web/src/api/panelReads.ts`) what to show of its reads, and has the note of `apps/web/src/KeptContent.tsx`. Its buttons are its own, and wait by the same reads. [The summary of what waits](commit-summary-596-panel-keeps-content-read-only.md) has a table of what waits and what goes on in each.

- The library of both shells (`ModelLibrary.tsx`, `TouchLibrary.tsx`), with the question before a delete. `ConfirmDialog.tsx` takes the reads of a list behind it for that (`unanswered`).
- The administration of users of both shells (`AdminUsers.tsx`, `TouchAdmin.tsx`, `usersScreen.tsx`), with its dialogs (`UserDialog.tsx`, `SetPasswordDialog.tsx`), which wait with the list; the identities (`IdentitiesDialog.tsx`) and the sign-in attempts (`AttemptsPanel.tsx`), which go by reads of their own.
- `AccessDialog.tsx`: the grants and the users that were found, with one note for both.
- `PropertiesManager.tsx` and `SpecializationsManager.tsx`, which no longer start from an older read when the read of their opening fails.
- `NewModelFromTemplateDialog.tsx` and `TemplateManagerDialog.tsx`.
- The Validator of both shells (`ValidatorPanel.tsx`, `ValidatorSheet.tsx`). The one of the touch shell keeps its issues while the model is validated again, as the classic one does.
- The lists of the touch shell: `Browse.tsx`, whose drag that is under way ends without a move, `MoveTo.tsx`, `ModelSearch.tsx`, `ViewPicker.tsx`, and `AddPicker.tsx`, the last two by `modelSearch.ts`.
- [ADR-0016](../adr/0016-end-user-authentication-and-https.md) and `docs/testing.md` describe the rule for every place.

No Archi source was ported.

## Tests

- `apps/web/test/keptPlaces.test.tsx`: a row for each place, through a failure, an answer, a `404`, and a failure after that, with the list of what goes on meanwhile; the dialogs that wait with the list that opened them; the menus that are open; a file that is chosen as the read fails; the two managers; and the Validator of the touch shell.
- `keptWaits.test.tsx`: a drag in the folder view.
- The mutations of these places are in the summaries of the first pull request, which were made on both parts together.

## Validation

- `pnpm check` passes on both parts together: 8,177 unit and component tests (2 skipped) and the 32 of the performance suite. After it only the two summaries of this split changed.
- Not run again: the smoke suite and the GUI specs, as no behaviour is new. Their last run, with Trilibre `main` at `337f3a1`, is in [the review fixes](commit-summary-596-panel-keeps-content-read-only-review-fixes.md), on the same code. The pull request's CI runs them.

## Known limitations and follow-up

- **An element that Add… was asked for** while the folders of the model were still being read is created when they come, also when the picker's own list could not be read again meanwhile.
- A read of one place that fails alone, while the session and the open model are answered, is made again at the return to the window, after an edit or a change that concerns it, or when the place is shown again. Nothing can be changed there till then, and no button tries again.

# Commit summary: the second review fixes of the lists, the pickers, and the dialogs (#596)

The external review of the pull request had one finding, given twice: an element that was asked for in the picker of Add… while the folders of the model were still being read was created when they came, also when the picker's own list could not be read again meanwhile. The first summary named it as a known limitation. It is an edit in a place that could not be read again, which the owner's decision rules out, so it is fixed, and the limitation is out.

## Main changes

- **What was asked for waits for the list too** (`apps/web/src/touch/createWhenRead.ts`, `AddPicker.tsx`): the creation is made, once, when the folders and the list are both read. Closing the picker gives it up, as before. The pickers of Add… and `⊕`, and New Element of the search over the model, are the same component.
- **New View had the same gap** (`NewView.tsx`, `ViewPicker.tsx`, `TouchModel.tsx`): its sheet lies over the picker of the views. Create went on while that list could not be read again, and a view that was asked for came with the folders. The sheet now waits with the list that opened it, has the note, and can be cancelled, as New User does. When another view opens, the picker closes, and the sheet goes by its own again.
- `modelSearch.ts` tells of every later failure of a picker's list (`later`), a `403` and a `404` included, but none of its next page.

## Other places

These two are the only edits that are held until a list is read (`createWhenRead.ts` has no other user). A move, a rename of several objects, and a delete read the versions that they expect at the press itself, and are not made when that read fails. A file or an image that is chosen as the read fails was settled in the first round.

## Tests

- `keptPlaces.test.tsx`: an element that is asked for before the folders are read, with a list that fails and is answered; and New View in the table of the dialogs that wait with the list that opened them, on the touch shell's own screen, after a failure and after a `403` and a `404`.
- `touchCreateWhileRead.test.tsx`: a view that waits for the folders and for the list; and Enter in the name while the list could not be read again, and after another view closed the picker.
- Nine one-line changes, which take out each part, each fail a test.

## Validation

- `pnpm check` passes: 8,357 unit and component tests (2 skipped) and the 32 of the performance suite. After it only documents changed.
- The smoke suite and the GUI suite run in the pull request's CI. The last run of this part on a smoke stack is in [the first review fixes](commit-summary-596-lists-and-dialogs-review-fixes.md), with Trilibre `main` at `337f3a1`.

## Archi

Nothing ported.

## Known limitations and follow-up

Those of the summaries before, without the one above.

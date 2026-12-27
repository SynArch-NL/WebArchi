# Commit summary: a panel keeps what it shows when a later read of it gets no answer (#596)

Closes #596. It builds on #571 (`commit-summary-571-typed-field-applies.md`), whose fields it keeps, and on #580 (`commit-summary-580-session-read-fails.md`), whose rule for the session and the open model it extends to the panels.

## Scope

A panel that has read its content reads it again after an edit, after a change by someone else, and when the user returns to the window. When that read failed, the failure took the place of the content, with the text that was being typed and the dialog that was open. Now a read without an answer about its object leaves the content, in every panel, list, and dialog of both shells.

## Main changes

- `apps/web/src/api/panelReads.ts`, new: the rule, once for both shells. A later read that gets no answer about its object (no connection, a `5xx`, a `429`, a page of a proxy) keeps the content. A `403`, a `404`, and the failure of a first read show in its place. After a `403` or a `404`, a read without an answer does not bring the content back.
- `apps/web/src/KeptContent.tsx`, new: the note "This may be out of date. It could not be read again: …", in the words of #580. It lies below the content, at the lower edge of what scrolls, so nothing in a panel moves under a finger or the caret. A dialog in the middle of the window grows by it, so its content goes up by half the height of the note. A panel has it once, also when several of its reads fail, and none for the open model's read, which the shell tells of (`model/OpenModel.tsx`).
- The places in the table below use both.
- `apps/web/src/users/IdentitiesDialog.tsx`: Unlink waits while the list could not be read again. It goes by a number that another identity of the user can have by then.
- `apps/web/src/touch/ValidatorSheet.tsx`: the issues stay while the model is validated again, as in the classic panel. Else they would go as soon as the read that failed is made again.
- The two managers no longer start from an older read when the read of their opening fails.
- [ADR-0016](../adr/0016-end-user-authentication-and-https.md) has the rule, with what was not chosen. `docs/touch-shell-plan.md`, the index of decisions, and `model/leaving.ts` said that a field goes when a read fails, and are corrected.

No Archi source was ported: Archi reads no model from a server.

## When a panel reads again

No panel reads again by itself. Its read is made again:

- once the session or the open model is answered after a failure, with every other read that failed (#580);
- when the user returns to the window;
- after an edit or a change by someone else that concerns it;
- when it is shown again.

The answer takes the note away.

## The places

| Place | A later read without an answer |
|---|---|
| Properties: concept, folder, view, component, with their user properties; Analysis (`PropertiesPanel.tsx`, `PropertiesTab.tsx`) | keeps, with the note |
| `FilteredTree.tsx`, `ValidatorPanel.tsx` | keeps, with the note |
| Touch shell: `ObjectDetails.tsx`, `ViewDetails.tsx`, `PropertyList.tsx`, `MoveTo.tsx`, `Browse.tsx`, `ModelSearch.tsx`, `ValidatorSheet.tsx` | keeps, with the note |
| The library and the administration of both shells, `AttemptsPanel.tsx`, `IdentitiesDialog.tsx`, the models of a user that is deleted (`usersScreen.tsx`) | keeps, with the note |
| `AccessDialog.tsx`: the grants, and the users that were found | keeps, with the note; the found users went without a word before |
| `PropertiesManager.tsx`, `SpecializationsManager.tsx`, `ImageGalleryDialog.tsx`, `NewModelFromTemplateDialog.tsx` | keeps, with the note |
| Not in the issue: `ViewPicker.tsx`, `AddPicker.tsx` | keeps, with the note |
| Not in the issue: `TemplateManagerDialog.tsx` | kept its list before; has the note now |
| `HintsPanel.tsx`, `AboutType.tsx` | unchanged: the hints are a part of the web that is loaded once, and have no later read |
| The property keys of the search's filter (`model/searchFilter.ts`) | unchanged: the keys stay with the failure above them since #305 |
| The view (`ViewEditor.tsx`, `TouchView.tsx`) | unchanged: the drawing stays, and the message is beside it |
| The preview of a label expression (`labelPreview.ts`) | unchanged: one line for the expression that is typed, which holds nothing of the user |
| `StatusPanel.tsx`, `LoginScreen.tsx` | unchanged: the first tells whether the app-api answers, and the second kept its form before |
| The model tree, the open model, the session | unchanged: #580 |
| A first read that fails and shows an empty list | unchanged: #562 |

An edit on content that may be old carries the versions that it shows, which the app-api compares, so it conflicts with a change by someone else. The summaries of the review fixes add what holds after the user's own edit, and which controls wait then. The change of property keys in the Properties Manager carries no versions: it names keys, and changes them wherever the model has them by then. The other actions name their object by its ID. So of these only Unlink is held back.

## Tests

- `apps/web/test/keptContent.test.tsx`, new, 26 tests:
  - per shell: a text being typed stays with its focus and its caret, the panel says so once, and the text applies when the user goes on; New Multiple... stays with its keys; a `404` takes the panel, and nothing is sent; and no panel reads by itself;
  - each kind of failure, a `403` and a `404` with the reads after them, the first read, and the note once per panel, for several objects, and in a dialog.
- `apps/web/test/keptPlaces.test.tsx`, new, 34 tests: one for each place, through a failure, an answer, a `404`, and a failure after that; the managers; the Validator; and Unlink.
- `leaving.test.tsx`: the test of a panel whose read fails is now two, one for a `503` of the relations and one for a `404`. `answeredAgain.test.tsx`: the test of the user properties whose later read fails held the rule of before, and gave way to the tests above.
- `tests/gui/specs/properties.spec.ts` and `touch-shell-sheet.spec.ts`: one flow each, in a browser.
- Mutations: 15 one-line changes to the rule, the note, and the places, and the note taken out of each of 23 places. Two of the first and one of the second passed at first, and got a test. Each fails now.

## Validation

- `pnpm check` passes: 7,712 unit and component tests (2 skipped) and the 32 of the performance suite.
- The smoke suite on a fresh smoke stack with Trilibre `main` at `337f3a1`: 174 of 174 steps. The GUI specs `properties` and `touch-shell-sheet`: 9 of 9 flows, on the desktop and the three touch projects.
- Looked at in Chromium with recorded answers: the Properties, in the light and the dark theme; the sheets and lists of the touch shell on a phone and a tablet; and the library, the administration, Access..., and the Properties Manager. In the panels, the field, its caret, and the scroll of a list stayed at their places; in the two dialogs the field moved by half the height of the note.
- Not run: the other GUI specs, which run in the pull request's CI; WebKit; a screen reader; and the comparison with Archi's images, as nothing is drawn in another way.
- After these runs only this summary changed.

## Known limitations and follow-up

- A read of one panel that fails alone, while the session and the open model are answered, waits for the return to the window, an edit, or the next time that the panel is shown, as every read of the screens does since #580.

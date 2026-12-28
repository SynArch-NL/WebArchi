# Commit summary: the review fixes of the lists, the pickers, and the dialogs (#596)

The own review of [the second pull request for #596](commit-summary-596-lists-and-dialogs.md), of this part by itself. Seven findings, three P2 and four P3. Each held when it was checked, and all are fixed.

## Scope

The places in which something could still be changed, or looked as if it could, while a list, a picker, or a dialog could not be read again: the next page of a picker, a dialog that comes from two lists, a dialog over the library, what the Specializations Manager opens, and an open menu.

## Main changes

- **A page does not answer for another one** (`apps/web/src/touch/modelSearch.ts`). "More matches" and "More views" wait while the list could not be read again. The query has one error for all its pages, so the failures of a next page are told apart by themselves. Such a failure stays at the end of the list, without the note, also while the list is read again.
- **One place says which lists a dialog of the administration waits for** (`listsOf` in `apps/web/src/users/usersScreen.tsx`): the identities for none, the two dialogs of a sign-in attempt for the attempts and the users, and the others for the users. For that the screen reads the attempts, and "Link to User" is a dialog of the screen, no longer one of `AttemptsPanel.tsx`.
- **What a place opens to edit it stands in its `KeptControls`,** as the dialogs of the administration did: New Model From Template and the question before a delete in both libraries, and the question and the gallery of the Specializations Manager. Manage Templates and Access... go by their own reads, as before.
- **A dialog waits whatever the answer about its list is.** After a `403` or a `404` of the models, the templates, or a manager's table, nothing goes ahead either (`laterFailures`). Before, OK in the two managers still sent the table that was gone.
- **The entries of an element's open menu in the picker of Add… are disabled** while the list waits (`AddPicker.tsx`).
- **Every disabled button of the touch shell's bar is dimmed** (`Touch.module.css`), so Undo and Redo too when there is nothing to undo.
- [ADR-0016](../adr/0016-end-user-authentication-and-https.md), `docs/touch-shell-plan.md`, and `docs/testing.md` say so.

No Archi source was ported.

## Findings

1. **"More matches" and "More views" took the note away, and the list could be changed again though it was not read** (P2). They wait with it. Only these two pickers read by pages: the search over the model, the classic search, the users, and the attempts have one answer each.
2. **New User from Attempt was sent while the attempts could not be read again, and Link while the users could not** (P2). Each waits for both, with the note.
3. **No test held that Enter or a double click on a template makes no model while New Model From Template waits** (P2). Two do now: with functions that are watched, and through the library with the requests that go out.
4. **New Model From Template went on while the library waited, also with a file** (P3). It waits with the library, in both shells.
5. **An open question and an open gallery of the Specializations Manager went on changing its table** (P3). They wait. The Properties Manager opens nothing, and neither does Manage Templates.
6. **The open menu of an element in the picker of Add… did not show that it waits** (P3). It does.
7. **The disabled + in the bar of the touch shell's administration looked usable** (P3). It is dimmed.

The review also named, without a finding, that no test held a dialog of the administration after a `403` or a `404` of the users. It can come up, as when the admin's level is taken away by someone else, and has a test now for every dialog that a list opens.

## Tests

- `apps/web/test/keptPlaces.test.tsx`: the pages of both pickers, through a failure of the list, one of the next page, and a read in between; a row for each list that a dialog waits for, in both shells where these open it themselves, after a failure and after a `403` and a `404`; the two managers whose table is gone; the menu of an element; and a template by Enter and by a double click.
- Mutations: 34 one-line changes, which take out the parts of the changes above one at a time. Each fails a test, the two of finding 3 among them.

## Validation

- `pnpm check` passes: 8,233 unit and component tests (2 skipped) and the 32 of the performance suite.
- The smoke suite on a fresh smoke stack with Trilibre `main` at `337f3a1`: 174 of 174 steps. The GUI specs `touch-shell-sheet`, `admin-users`, `access`, `sso`, `templates`, `specializations`, `properties-manager`, `images`, `library`, `touch-shell-library`, `touch-shell-account`, `touch-shell-picker`, `touch-shell-many-views`, and `touch-shell-views`: 67 of 67 flows, on the desktop and the three touch projects.
- Looked at in Chromium with recorded answers: the bar of the administration on a phone, in the light and the dark theme, Link to User, New Model From Template, and the open menu in the picker of Add….
- Not run: the other GUI specs, which run in the pull request's CI; WebKit; and a screen reader.
- After these runs only this summary changed.

## Known limitations and follow-up

- "Link to User..." and "New User from Attempt..." in the list of the attempts can be pressed while only the users could not be read again: the list of the attempts was read. The dialog then opens with its note, and waits.
- The other limitations are those of [the summary before](commit-summary-596-lists-and-dialogs.md).

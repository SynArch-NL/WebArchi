# Commit summary: Import CSV closes when the user may no longer edit (#678)

Closes #678.

## Scope

A user who became a reader while Import CSV was open, and then pressed Import, got the notice that they may only read the model. The dialog stayed at "Importing…", though, and Cancel did nothing. It closes now, as Import Model does.

## Changes

- **`apps/web/src/exchange/ImportCsvDialog.tsx`**: the dialog closes unless it has a refusal to show. It waited for a result before, and an edit that a reader asks for has none: `run` gives the notice itself, and reports no refusal to the dialog.
- **`apps/web/test/importModel.test.tsx`**: for Import Model and Import CSV, a user who is made a reader after they chose a file, and then presses Import. There is one notice, the dialog is gone, and nothing was sent.

Both shells show the same two dialogs, so the fix holds in both.

## The other dialogs

No other dialog has the defect:

- **They close before their edit runs:** Delete, Generate View, and the managers of properties and specializations. The image gallery does too when an image is chosen; its Delete leaves it open, without a busy state, so it can always be closed.
- **They end their busy state whatever comes of the edit:** Find/Replace, and the new ID for an invalid one in the Validator.
- **They run no edit of the command stack, and end their busy state also when the request fails:** Save As Template, the template manager, New Model From Template, and the two exports.

## Archi

Nothing ported.

## Validation

- The new test of Import CSV fails without the fix: the dialog is still there. The one of Import Model passes without it, as that dialog closed already.
- `pnpm check`: green, 9,815 tests.
- On the smoke stack with Trilibre `main` at `fd524bf`: 174 of 174 smoke steps, and the GUI flows `csv` and `import-model` (3 tests). The rest of the GUI suite was not run here; the pull request's CI runs it.

## Known limitations

None.

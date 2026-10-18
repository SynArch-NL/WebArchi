# Commit summary: iteration 17, the exchange GUI

## Scope

Workset 4 of iteration 17 (exchange): the Open Group Exchange Format in the web, on the routes of workset 3, as a GUI slice (development agreements §11).

## Screen intent

- **Audience and purpose:** an architect who exchanges a model with another tool, or with Archi, as an Open Exchange file, and who imports such a file.
- **Primary actions:** export a model as an Open Exchange file with Archi's options, from the library and from the model tree; import an exchange file as a new model.
- **What it deliberately does not do:** choose a folder (the browser saves the file); copy the XSD files next to it; read the language of the file's texts (English, workset 3).
- **Archi's behaviour** (`org.opengroup.archimate.xmlexchange`: `wizard/ExportToXMLWizard`, `wizard/ExportToXMLPage`, `wizard/ExportToXMLPageMetadata`, `XMLExchangeExportHandler`, `XMLExchangeImportHandler`, `plugin.xml`, and the messages; Archi's own code, MIT): File ▸ Export ▸ "Model To Open Exchange File..." opens a wizard of two pages, "Export model" with File and Choose..., Include Folder Organization, Copy XSD schema files to target location, Validate after export, and the language code, and the metadata page with the 15 Dublin Core terms, a value each, and Clear All; Finish is named Save; the options are preferences, stored on Finish; a failure shows "Export Model" / "Error Exporting …". File ▸ Import ▸ "Model From Open Exchange File..." opens a file dialog, and a failure shows "Import Model" / "Error Importing …".

## Information architecture and states

- **The library:** Export per model is a menu of the formats: "Model File (.archimate)", which downloads the file as before, and "Model To Open Exchange File...", which opens the dialog. Import takes `.archimate` and `.xml` files ("Import file…"); the app-api recognises the format.
- **The model tree:** "Export ▸ Model To Open Exchange File..." after Validate Model, where Archi has it in the File menu, which WebArchi does not have.
- **The dialog** (`apps/web/src/exchange/ExportExchangeDialog.tsx`): Archi's two pages as one dialog: "Export As" with the file name (the model's name with `.xml`, or `exported.xml`), "Options" with Include Folder Organization, Validate after export, and the language code (Java's ISO 639 codes; the browser's language, else `en`), and "Add Metadata to describe the model" with the 15 terms and Clear All. Save is refused without a file name ("Provide a file name"); the options are kept per browser on Save (`webarchi.exchangeExport`), as Archi keeps them on Finish.
- **States:** "Exporting…" while the app-api writes and validates the file, with Save disabled; "Error Exporting <message>" with the problems of the XSD validation and their lines for a `422`, or the message of another failure; a refused import shows the app-api's message and "Problems in the file" with each problem, as for an `.archimate` file.

## Contract matrix

| Need | Contract | Errors |
| --- | --- | --- |
| The exchange file of a model | `GET /api/models/:modelId/export?format=exchange&organizations=&validate=&language=&dc.<term>=` (workset 3) | `422` `ExportInvalid` with issues, `404`, `500`, `503` |
| The `.archimate` file | `GET /api/models/:modelId/export` | as before |
| A new model from an exchange file | `POST /api/models/import` (format recognised) | `400` `InvalidFile` with `SchemaViolation` or `ExchangeError` issues, `ModelCheckFailed` |

## Main changes

- `apps/web/src/exchange/`: the dialog, its store (`exchangeDialogs.ts`, one dialog at a time, as the managers), the export and its options (`exportExchange.ts`), the ISO 639 codes (`languages.ts`), and their styles; `ExchangeDialogs` renders the open one over the library and the workbench.
- `apps/web/src/library/ModelLibrary.tsx`: Export as a menu of the formats; Import of `.archimate` and `.xml`.
- `apps/web/src/workbench/tree/treeMenu.ts` and `TreeRows.tsx`: Export ▸ in the model tree's menu.
- `apps/web/src/download.ts`: the download of a file and a safe file name, shared with the export of a view (`exportView.ts`).
- `apps/web/src/dialog/ConfirmDialog.tsx`: a confirm button that a dialog can disable.
- `apps/web/src/i18n/en.ts`: Archi's texts of the plug-in; the library's import and export texts name both formats.

## Deviations from Archi

- The two wizard pages are one dialog, and Choose... is the browser's download; "Copy XSD schema files to target location" has no counterpart.
- Export ▸ is in the model tree's menu and the library's Export menu, where Archi has it in the File menu.
- An export that fails the XSDs gives no file (workset 3), where Archi has written it.

## Validation

- **Web tests:** `apps/web/test/exchangeExport.test.tsx` (6 tests: the defaults, the refusal without a file name, the request with the options and the file saved under its name, the options kept, Clear All, and Error Exporting with the problems); `library.test.tsx` (the menu of formats, the `.archimate` download, the dialog from the menu); the menu tests of the model tree with Export ▸ (`contextMenu.test.tsx`, `treeSelection.test.tsx`).
- **GUI tests** on the smoke stack (HealthyData `main` `a7c0f3a`): `exchange.spec.ts` (3 flows) and the adjusted `library.spec.ts` and `import-results.spec.ts` passed.
- **Visual check:** the dialog in the light theme on desktop (screenshot in the session); it scrolls within the window's height, as the other dialogs do.
- **`pnpm check`:** passed, 2084 tests in 173 files and the 10 performance tests.
- **Preview:** updated after the commit.

## Known limitations and follow-up

- The import's failure is the library's status line with its problems, where Archi shows a dialog; it is the same for `.archimate` files since iteration 5.

# Commit summary: iteration 17, the CSV routes and dialogs

## Scope

Workset 9 of iteration 17 (exchange): Archi's CSV export and import at the app-api and in the web, on the functions of workset 8, as a GUI slice (development agreements §11).

## Screen intent

- **Audience and purpose:** an architect who edits a model's concepts and properties in a spreadsheet and brings them back, as with Archi's "Export Model to CSV" and "Import ▸ CSV Data Into Selected Model".
- **Archi's behaviour** (`com.archimatetool.csv`: `ExportAsCSVWizard`, `ExportAsCSVPage`, `CSVExportHandler`, `CSVImportHandler`, `plugin.xml`, and the messages; Archi's own code, MIT): the export wizard "Export Model to CSV files" with Output Folder, Delimiter (comma, semicolon, tab), File prefix, File encoding (UTF-8, UTF-8 BOM, ANSI), Strip newline characters, Excel compatible, and the Output Files, kept in the preferences, with Save; the import asks for one file, finds the other two beside it, refuses another name ("File should contain element, relations, or properties information"), and shows "Import CSV" with Archi's message for a refused file; the import is one command, without a status log.

## Information architecture and states

- **The library's Export menu** and **the model tree's Export ▸** get "Model To CSV...", which opens the export dialog (`apps/web/src/exchange/ExportCsvDialog.tsx`): Archi's page as one dialog, the Output Folder being the browser's download, which saves the three files in one zip named after the model; the options kept per browser (`webarchi.csvExport`); "Exporting…"; "Export to CSV" / "Error exporting: …".
- **The model tree's Import ▸** gets "CSV Data Into Selected Model...", which opens a dialog (`ImportCsvDialog.tsx`) for one to three files, known by Archi's rule of their names; a file of another name, or two files of one kind, keep Import disabled with Archi's message or "Choose one … file."; "Importing…"; "Import CSV" with Archi's message for a refused file. The import is one command, "Import Model", for Undo and Redo; the model is read again after it.

## Contract matrix

| Need | Contract | Errors |
| --- | --- | --- |
| The CSV files of a model | `GET /api/models/:modelId/export?format=csv&delimiter=&prefix=&encoding=&stripNewlines=&excel=`, a zip (`application/zip`) | `400` for an unknown option, `404`, `500`, `503` |
| The import of CSV files | `POST /api/models/:modelId/operations` with `importCsv` (`elements`, `relations`, `properties` as text), through the command stack | `400` `InvalidFile` with Archi's message, `ImportConflict`, `ModelCheckFailed`, `404`, `409`, `503` `MetamodelUnavailable` |
| Undo and Redo | the inverse `replaceModel` | `409` after another session's edit |

## Main changes

- **The app-api:** `format=csv` at the export with Archi's options (`contract.ts`, `catalog.ts`, `routes/models.ts`); the operation `importCsv` (`operations-contract.ts`, `model-import.ts`), which reads the model whole, applies the files with `importCsv` of `packages/exchange` and the relationship rules installed in OneDB, and writes the difference, with the status log and the inverse `replaceModel`; the result handling is shared with `importModel`. No route of its own: the files are text, which the operations route takes.
- **`packages/exchange`:** `zipCsv`, the three files in one zip with a fixed time per entry.
- **The web:** the two dialogs, their store entries and menu entries, the options and Archi's rule of file names (`csv.ts`), and Archi's texts (`i18n/en.ts`).
- **Tests and smoke:** `apps/app-api/test/csv-routes.test.ts`, the round trip of every operation type with `importCsv`, `apps/web/test/csvDialogs.test.tsx`, `tests/gui/specs/csv.spec.ts`; the smoke suite exports the demo model as CSV, and the operations smoke imports Archi's `test1` files and undoes them.
- **The GUI specs** click a submenu's items without moving the pointer, which on its way could open the other submenu (`exchange.spec.ts`, `import-model.spec.ts`, `csv.spec.ts`).
- **Documentation:** ADR-0011 (the CSV format of the export), ADR-0014 (`importCsv`), `docs/testing.md`.

## Deviations from Archi

- The three files are one zip, as a browser saves one file; the import takes one to three files, as a browser gives no folder to find the others in.
- Archi's question "One or more files exist. Overwrite?" has no counterpart.

## Validation

- **App-api tests:** the zip with Archi's options and its file names, an unknown delimiter refused, the import of Archi's `test1` files with its log and its exact undo, a refused file with Archi's message and nothing changed, and an import without files refused.
- **Web tests** (5): the export's options, file names, request, download, and kept options; Archi's rule of file names; the import of two files as one `importCsv`, a file of another name refused; "Import CSV" with Archi's message.
- **GUI tests** on the smoke stack (HealthyData `main` `a7c0f3a`): `csv.spec.ts` (2), with `exchange.spec.ts`, `import-model.spec.ts`, and `library.spec.ts`, passed.
- **Smoke suite:** 97 of 97 steps passed, the two new ones included (the import of the `test1` files in 0.53 s).
- **`pnpm check`:** passed, 2157 tests in 182 files and the 10 performance tests.
- **Preview:** updated after the commit.

## Known limitations and follow-up

- The comparison with the output of Archi 5.5's command line waits for the user's reference exports (workset 13).

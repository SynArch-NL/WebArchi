# Commit summary: iteration 17, CSV

## Scope

Workset 8 of iteration 17 (exchange): Archi's CSV export and import as pure functions of `packages/exchange`, ported with Archi's tests. The routes and the GUI follow in workset 9.

## Main changes

- **`writeCsv(model, options)`** and **`csvTexts`** (`packages/exchange/src/csv/export.ts`), a port of `CSVExporter`: the three files `elements.csv`, `relations.csv`, and `properties.csv` with a prefix; Archi's headers; a model row of type `ArchimateModel` with the purpose; the elements of each top folder (Strategy to Other, Junctions included, sub-folders after their folder's own) and the relationships, each sorted by class and then by name in lower case; the properties of the model and of every concept in the model's order, with `Influence_Strength`, `Access_Type`, `Directed`, and `Junction_Type`; every field quoted, quotes doubled, tabs as spaces, CRLF between records and none at the end. The options are Archi's: the delimiter (comma, semicolon, tab), the prefix, the encoding (UTF-8, UTF-8 with a byte order mark, ANSI), stripping newlines, and Excel compatibility (`"=""…"""` for a leading space or zero, a space before a leading `=`, `+`, `-`, or `@`).
- **`applyCsv` and `importCsv`** (`csv/import.ts`), a port of `CSVImporter`: the files applied to a copy of the model without its views, an element or relationship updated by its ID or created with a new one, a relationship with other ends made new under its ID, specializations found by name and type or created, the properties updated by key or added, and the special properties set on their types (with Archi's `"Directed".endsWith(key)`); the copy then imported into the model with update-all through `importModel` of `core`, so that nothing is deleted. Archi's messages refuse a file: "No element records in file.", "Incorrect Header in Elements file", "Type should be of ArchiMate element type", "Invalid character found in ID: …", "Incorrect record size - …", "Invalid relationship: …", "Could not find concept: …", "Duplicate relation declared with Id: …", and the others. The relationship rules are the installed ones when given, else those of `core`.
- **`parseCsv`** (`csv/parse.ts`): Commons CSV's reading, rebuilt: CRLF, LF, or CR; empty lines skipped; `#` comments; quoted fields with doubled quotes and white space before the delimiter; the comma, semicolon, and tab tried in turn, the next only after "Invalid character between encapsulated token and delimiter"; a byte order mark dropped.
- **`csvFileKind` and `matchingCsvFileName`**: Archi's rule that a file's base name ends with `elements`, `relations`, or `properties`.
- **Documentation:** `THIRD_PARTY_NOTICES.md`, `docs/testing.md`, `docs/technology-choices.md` (an own CSV reader and writer instead of `csv-parse` and `csv-stringify`).

## Archi sources

`com.archimatetool.csv`: `CSVConstants`, `export/CSVExporter`, `importer/CSVImporter`, `CSVParseException`, and `importer/messages.properties`; `com.archimatetool.modelimporter`: `ModelImporter` (through workset 5); Apache Commons CSV 1.14, whose reading is rebuilt from its behaviour.

## Deviations from Archi

- **ANSI** was written as Windows-1252, taken for Archi's platform code page on Windows. Corrected in the review of the pull request (`commit-summary-iteration17-review-fixes.md`): Archi writes ANSI in Java's default charset, which is UTF-8 in Archi (`-Dfile.encoding=UTF-8` in its product, and Java 21's default), so ANSI is now UTF-8 without a byte order mark and no deviation.
- **An empty relations file, a header with more columns than Archi's, and a record of too few columns** are refused with Archi's messages of a wrong header or record size, where Archi fails with an exception of Java.
- **The new relationships are connected in the order of the file,** where Archi takes them from a hash table, which decides only which of several problems is reported first.
- **No `csv-parse` or `csv-stringify`:** Archi's behaviour depends on Commons CSV's details, which an own reader of about a hundred lines rebuilds exactly.

## Validation

- **Archi's tests, translated:** the 14 tests of `CSVExporterTests` (`test/csv-exporter.test.ts`) and the tests of `CSVImporterTests` (`test/csv-importer.test.ts`) with the 13 files of its test data from the submodule; Archi's tests of the class checks of EClasses have no counterpart, as WebArchi checks class names with the metamodel of `core`.
- **WebArchi's tests** (`test/csv.test.ts`): the whole three files of a small model with every special property, the prefix and options, the three encodings, Archisurance's files imported into an empty model with every concept and its ends and no views, Archi's messages of refused files, and the reading of quoted fields across lines, doubled quotes, comments, and white space after a quote.
- **Speed:** the large model's files (3 MB) are written in 0.2 s and imported into an empty model in 0.9 s, in memory.
- **`pnpm check`:** passed, 2149 tests in 180 files and the 10 performance tests. The route tests of the import into a model (workset 6) get a timeout of 60 s, as their four writes on Archisurance exceeded the default 5 s once under the load of the whole run.
- **Smoke tests:** not affected; nothing of the app-api or the web changes.

## Known limitations and follow-up

- The routes, the dialogs, and the comparison with the output of Archi 5.5's command line follow in worksets 9 and 13.

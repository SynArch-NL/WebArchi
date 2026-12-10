# Commit summary: the CSV import into a model runs within a budget, off the thread of the requests (#446)

## Scope

Issue #446. Since issue #358 an uploaded file is read in a process of its own, within a budget of time, of memory, and of the model's size, but the operation `importCsv` took no part in it: its texts come in a JSON body within the limit on a request, and the thread of the requests parsed them and ran Archi's CSV importer over them with no budget (11.3 s for 160,000 lines of elements, 5.5 MB, measured by the review of pull request #444). This workset moves the parsing and the applying of the texts to the reading process, with the limits and answers of a reading, and refuses there a model above the capacity of the store. It checks the comparable places, `importModel` and `replaceModel`, and records the outcome in ADR-0010. The importer's own cost (issue #447) is not part of it.

## Changes

- `apps/app-api/src/models/uploads.ts`: `readCsvSource` applies the three texts to a copy of the target without its views (`applyCsv` of the exchange package, the copy that Archi's importer imports), with the relationship rules of the installation, answers a text that Archi refuses as before (`InvalidFile`, the problem `CsvError`), and refuses the copy above the capacity budget with `ModelAboveCapacity` and "The model with the CSV files applied has N triples; a dataset holds at most M in all". `CsvRules` and `csvRulesOf` carry the installed rules as their table and key letters. `refuseAboveCapacity` takes the subject of its message.
- `apps/app-api/src/models/file-reading.ts` and `file-reading-worker.ts`: a reading of the kind `csv` (`readCsvFiles`), in the same queue and with the same limits as the reading of a file; the target is sent without its views, which the importer drops from its copy.
- `apps/app-api/src/models/model-import.ts`: `buildImportCsv` asks the capacity, has the texts applied in the reading process, maps its refusals as the import of a file does, and merges the copy into the target on the thread of the requests (`importModel` with update-all, as `importCsv` of the exchange package and Archi's `doImport` do), as the import of a model file merges its model.
- `packages/core/src/relationships-matrix.ts`: `RelationshipsMatrix.table()` gives the table that a matrix was made from, so that the same matrix can be made in the reading process: the private fields of an instance do not cross a structured clone. Not in Archi; the rest of the port is unchanged.
- ADR-0010, "The work of reading an upload": a new item for the CSV import (what is bounded and how, the measurements, and the consequence below), the sentences that said the CSV import was not bounded replaced by a pointer to it, and the comparable places as checked. ADR-0014: the row of the `503` answers names `importCsv` beside `importModel`.

## Choices

- **Chosen:** apply the texts in the reading process and merge on the thread of the requests, as the import of a model file does since issue #358: one way for both imports into a model, and the copy's count bounds the merge as the file's count bounds that of a model file. **Not chosen:** the whole import, merge included, in the reading process: it would send the target's images too, and leave the two imports into a model bounded in different ways; making the merge linear is issue #447. **Not chosen:** a limit on the lines or bytes of the texts: it bounds neither what a line costs nor the model's size against the capacity.
- **Chosen:** count the copy that the files give, the target's folders and concepts with what the files add. All of it is kept by the import, so a model that the count refuses would hold more than the capacity; and it is what the merge runs over. As a consequence a CSV import into a target that edits made larger than the budget is refused now, as the import of its own export has been since issue #358. **Not chosen:** counting what the files add alone: the merge's work follows the whole copy.
- **Chosen:** leave `replaceModel` as it is, and record it. It runs no importer; its content, a whole model in the body, is checked, mapped, and compared on the thread of the requests in time that grows with it (3.9 s for 330,000 actors, a body of 36 MiB). **Not chosen:** a capacity check before the mapping: it would also refuse the undo or redo of an import into a model that edits made larger than the budget, which is written today, so it needs a choice of its own.

## Tests

- `apps/app-api/test/csv-reading.test.ts` (new): a CSV import with a body near the limit on a request (some 670,000 actors) is refused after the reading's budget with `503` `FileReadTimeout` while another request is answered first, the thread of the requests spends less than 1 s of processor time on it (measured at some 300 ms), and nothing is stored; 40,000 actors (above this app's 200,000 triples) are refused with `413` `ModelAboveCapacity` and nothing is stored; and the installation's own rules reach the reading process: rules that allow no relationship from a business actor refuse an association with Archi's message, where core's matrix takes it.
- `packages/core/test/relationships-matrix.test.ts`: `table()` gives the generated table, and a matrix made again from it after a structured clone answers as the original.
- Mutations that make them fail: the texts applied on the thread of the requests (`readCsvSource` called directly in `buildImportCsv`): the other request waited for the import, which held the thread for 4.6 s; the capacity not passed to `readCsvSource`: the 40,000 actors were imported (`200`). A reading process that took core's matrix instead of the rules sent fails the rules test.

## Validation

- Targeted: the app-api's `csv-reading`, `csv-routes`, `import-into-model`, `file-reading`, `upload-reading`, `own-versions`, `failure-answers`, `unreadable-file`, `round-trip`, and `templates` tests (409 tests), and `packages/core`'s `relationships-matrix.test.ts` (20).
- `pnpm exec prettier --check` and `git diff --check` on the changed files.
- `pnpm check` passed (5,523 tests passed and 2 skipped, the performance tests 24 passed).
- The smoke run on a fresh smoke stack with HealthyData at `main` (`7befee5`): `pnpm smoke:integration` 169 of 169 steps passed, among them the import of Archi's CSV test files into a model and its undo; the GUI spec `csv.spec.ts` 2 passed. The whole GUI suite was not run locally; the pull request's CI runs it.

## Known limitations and follow-up

- The merge of a CSV import, as of an import of a model file, stays on the thread of the requests and grows with the square of the objects within the budget (issue #447).
- `replaceModel` holds the thread of the requests for time that grows with its content, up to some seconds for a body at the limit on a request; it is recorded in ADR-0010, and how to bound it is work of its own, not yet an issue.
- The messages of `FileReadTimeout` and `FileReadBusy` speak of a file for the CSV texts too.

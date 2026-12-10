# Commit summary: the review fixes of the CSV import's budget

Refs #446.

## Scope

The agent's own review of pull request #469 at `06c0d939` (reviewer agents for correctness, security and tests, and documentation and the rules, then a second agent that tried to refute every finding). Of seven candidates five stand, all P3; one was refuted and one merged into another. This commit fixes the five.

## Fixed

- **A waiting CSV import holds the read of its target** (ADR-0010): `buildImportCsv` reads the whole target before its texts go to the reading process, as the target travels with them, so an import that waits for its turn holds the stored triples and the model of its target beside its body and texts, where an import of a file into a model reads its target only after the reading. ADR-0010 said it held its body and texts alone; it now says what it holds, within the capacity of the store, with its memory not measured, and so does the comment of `READ_QUEUE_LENGTH` in `apps/app-api/src/models/file-reading.ts`. The order stays: the reading process needs the target to apply the texts to.
- **The bound on the processor time of the route test** (`apps/app-api/test/csv-reading.test.ts`): raised from 1,000 ms to 3,000 ms, with its measurement in the comment, as issue #460 asks of every time bound: 410 to 480 ms alone and 480 to 520 ms with eight copies of the test at once on 16 processors at a load of 15 to 18. The regression it guards (the texts applied on the thread of the requests, `readCsvSource` called in `readCsvFiles`) took 5.7 s of processor time under the same measurement, so the bound keeps about six times the loaded measurement, not the ten of #460, which would leave the regression within some 10 % of it.
- **The contract of `importCsv`** (`apps/app-api/src/models/operations-contract.ts`): its description names the reading in a process of its own and its answers, `413` `ModelAboveCapacity` and `503` `FileReadTimeout`, `FileReadOutOfMemory`, and `FileReadBusy`, as the description of `importModel` does; the OpenAPI document of the app-api's client is generated again (`pnpm generate:app-api-client`). The comments of `InvalidFile` and the `FileRead*` codes in `apps/app-api/src/models/operations.ts` name `importCsv` beside `importModel`.
- **The follow-up of `replaceModel` links its issue**: the unbounded work of `replaceModel` is issue #470, linked in ADR-0010 and in the first commit summary of this pull request (`commit-summary-446-csv-import-budget.md`), whose "not yet an issue" was no longer true.
- **`docs/testing.md` and the ADR index** name the CSV import: the limits of an import in the app-api's settings say that the CSV texts of an import into a model are applied in the same process with the same limits and answers, with `apps/app-api/test/csv-reading.test.ts`, and the row "The work of reading an upload" of `docs/adr/README.md` says so too, with the choice to count the whole applied copy.

## Refuted

- A CSV import into a target already above the capacity budget is refused while `importModel` of a small file is not: the deliberate choice of this pull request, recorded in ADR-0010; the merge runs over the whole applied copy, so its count is what bounds the merge, as the file's count bounds the merge of `importModel`.
- The comments of the error codes (merged into the finding on the contract above).

## Validation

- Targeted: `csv-reading`, `csv-routes`, and `import-into-model` of the app-api (21 tests).
- The processor-time bound: measured as above with a temporary probe in the test, removed again; the regression (the texts applied in `readCsvFiles` on the thread of the requests) fails it at 5.7 s.
- `pnpm check` passed after the last change to code: 5,523 tests passed and 2 skipped, the performance tests 24 passed.
- No smoke run in this round: only a bound of a test, comments, the contract's description, and documents change; the smoke suite runs in the pull request's CI, on HealthyData `main` (`7befee5` at the first commit's smoke run).

## Known limitations and follow-up

- The memory that a waiting CSV import holds for its target is not measured.
- `replaceModel`'s unbounded work: issue #470.

# Commit summary: the review fixes of the bounded reading of an uploaded archive (#358)

## Scope

The fixes of the own review of pull request #444 (issue #358) at its head `d6e942e`: three reviewers, for correctness, for security and tests, and for the documents and the rules of this repository, gave 18 candidates, merged into 15 findings; a separate reviewer tried to refute each. 14 hold, two P1, three P2, and nine P3; one is refuted (ADR-0014's error table never listed `ModelAboveCapacity` for `importModel`, before this change either). This commit fixes 13 of them and records the bound of the fourteenth, which stays.

## Changes, per finding

### P1

- **The capacity check was skipped for a model that the mapping refuses** (`uploads.ts`). The reading counted the triples by mapping the model, and a model that the mapping refused for something else, an ID with a space, which Archi reads and an import into a model takes from a file, or a used image above 8 MiB, was not counted and travelled back whole: the import into a model then merged it on the thread of the requests (2.1 s for 100,000 actors and one such ID, 21 s for 280,000 actors with an image of 9 MiB). Now **`modelTripleCount` of `packages/model-rdf`** counts the triples that the mapping would give, without making them or encoding an image, also of a model that the mapping refuses, as though it stored what it refuses. It is the mapping's own writer in a mode that writes a stand-in for a literal outside its datatype or a value outside its list and resolves every reference, without the check of the IDs; an image counts its four triples. The reading refuses by it, whatever else the import refuses the model for afterwards. `UploadOptions` takes the `tripleBudget` alone, as the count needs no base of IRIs.
- **A file's problems and warnings crossed the process without a cap** (`uploads.ts`). A file of 16 kB with four million elements that name no feature of a model gave as many warnings, which held the thread of the requests for 7.4 s to take in and to answer. Every list of a file's problems or warnings that the reading gives (the parser's, Archi's model checker's, the exchange format's validation) now holds the first 100 (`MAX_ISSUES`), its errors first when it is cut, and then one, `IssuesNotListed`, "N more problems are not listed" or "N more warnings are not listed". The description of the import's `warnings` in the contract says so.

### P2

- **The reading's 5 s and 1,024 MiB were fixed, while the capacity budget is not** (`file-reading.ts`). Under a budget raised to two million triples, a model of 1.5 million read and counted in 4.3 s on a loaded machine, and would be refused as `FileReadTimeout` where `main` read it. Now **`readingLimitsOf`** gives the limits of a reading from the capacity budget of the store: the constants up to the default budget of 200,000 triples (`READ_LIMITS_TRIPLES`), beyond it 5 s of time and 10 s of wait per 200,000 triples, and 1,024 MiB of memory per two million (`READ_MEMORY_TRIPLES`), never less; the start of a process stays 5 s. The measurements behind them are in ADR-0010 and below. The count no longer encodes the images, so the limit on a file takes no part.
- **No test failed when a stream was inflated whole before it was compared with its declaration.** `packages/archimate-io/test/inflate-work.test.ts` (new) counts the bytes that fflate's inflater gives, by piece and whole: an entry that declares ten bytes and names a stream of 64 MiB is refused after less than 16.5 MiB of inflating, and an entry that holds what it declares is inflated once.
- **Known limitations without an issue, and ADR-0010 understated the CSV import.** The CSV import into a model and the importer's square cost are follow-up work: #446 and #447, opened for them, are linked from ADR-0010 and from the first summary of this issue. ADR-0010 now says what the CSV import costs (its texts parsed and Archi's importer run on the thread of the requests, which neither budget bounds; 11.3 s for 160,000 lines of elements), and no longer that the budget bounds the importer under every budget. The share per caller is recorded as a known limit, not planned work, as for the layouts, with its reason: only a signed-in user uploads, the delay reaches the other uploads alone, and it ends with their wait.

### P3

- **An entry whose directory overstates its compressed size costs time that grows with the square of the bytes after its stream** (`zip.ts`): **stays.** fflate's inflater keeps the bytes after the end of a stream and copies them again with every piece. Telling the end of a stream from an empty block that a valid stream may still hold would take the inflater's private state; stopping at the declared size would cut a valid stream short or inflate the rest whole. No writer of an archive declares so, and the reading's budget bounds it, with `FileReadTimeout`. The comment of `inflateWithin` and ADR-0010 say so.
- **The reason for checking the file's own count in an import into a model** held only with "Update existing objects". `uploads.ts`, `model-import.ts`, and ADR-0010 now give the reason that holds: the importer's work follows the file's objects, whatever the model that it gives; ADR-0010 records that such an import is refused also when its result would fit.
- **The test's longest hold could not see a hold that ends with the answer** (`file-reading.test.ts`): the time since the last tick is counted before the timer is cleared.
- **The smoke step's check that the health route did not wait was always true** (`tests/integration/smoke-suite.mjs`): it now checks that the import had not answered when the health route did, and that the health route answered within 2.5 s.
- **"Reads one file at a time" needed `slowFile(4)` to outlast 1.5 s, with a margin under two**: the first file is `slowFile(16)`, some ten seconds of reading.
- **The cost before of a directory of 2^32 − 1 entries was understated and attributed to a measurement that was not made**: ADR-0010 and the first summary of this issue now say tens of minutes, about 51 s for the detection of a template until its list of names could grow no further and about 25 minutes for the reader of a model file then, extrapolated as the review of pull request #356 did. The first summary is corrected there, as its statement was wrong.
- **A template's own entry that holds more than it declares answers `NotATemplate`, not `ArchiveError`**: ADR-0007, ADR-0010, and `docs/testing.md` say so.
- **The comment of `directoryOf`** no longer promises a flag that it does not return.
- **The contract's description of `importModel`** names the limit on the entries of an archive, the refusal above the capacity budget, the reading's time, memory, and wait with their three `503` answers, and that they grow under a larger budget, as `generateView`'s names its layout's. The client is generated again (`pnpm generate:app-api-client`).

### Documents

ADR-0010 ("The work of reading an upload"): the corrections above, the limits that grow with the budget with their measurements, the count that tolerates the mapping's refusals, the cap on the problems and warnings, the overstated compressed size, and the follow-up issues. ADR-0007, `docs/testing.md`, and the row of the ADR index: the limits under a larger budget, the cap, and `NotATemplate`.

## How the limits under a larger budget were chosen

Measured through the reading process on the development machine at a load of about 5 on 16 processors, with a large budget of time:

- Model files of 200,000, 400,000, 800,000, and 1.6 million business actors (1.2, 2.4, 4.8, and 9.6 million triples): read and counted in 1.9, 3.5 to 4.2, 7.0 to 7.4, and 13.9 to 14.9 s, each within 1,024 MiB of heap; 400,000 also within 256 MiB, and 800,000 within 512.
- Exchange files of 100,000, 200,000, 350,000, and 700,000 actors (0.6, 1.2, 2.1, and 4.2 million triples): 3.0, 4.7 to 5.5, 8.7, and 23.6 s; the first two within 512 MiB, 350,000 within 1,024, and 700,000 refused for its memory with 1,024 MiB and read with 2,048.
- So 5 s per 200,000 triples leaves at least four times what the exchange files took and ten times what the model files took, and 1,024 MiB per two million follows the exchange files, which take the most memory. The new count takes 0.1 to 0.5 s of these readings, for 1.2 to 9.6 million triples.

## Tests

- `packages/model-rdf/test/triple-counts.test.ts`: the count equals the mapping's for every reference model. `mapping.test.ts`: the count of a model that the mapping refuses for an ID that no object can have, two objects with one ID, a reference to an object that the model lacks, a value outside its list, a literal outside its datatype, and an image above 8 MiB equals the mapping's of the same model without the problem.
- `apps/app-api/test/upload-reading.test.ts`: a file above the budget with a used image above 8 MiB is refused with `413` `ModelAboveCapacity` on all three routes, and one with an ID with a space on the import into a model (the model checker refuses it on the other two); a file of 20,000 elements that name no feature is answered with 100 warnings and `IssuesNotListed`, and, refused, with its error first and 100 problems in all on every route.
- `apps/app-api/test/file-reading.test.ts`: the limits of a budget, from below the default to 10 million triples, and a reading under a budget of four million runs in a process with a heap of 2,048 MiB, the next under none with 1,024; the cap on the warnings and the problems crosses the process; the two fixes of the tests above.
- `packages/archimate-io/test/inflate-work.test.ts` (new), above.

Each fails without its change. Tried: the count by the mapping that skips a refused model, as before (the route test fails, for the image and, alone, for the ID); no cap (two tests, 20,000 entries); every stream inflated whole, and pieces of 64 KiB (the inflate test, 64 MiB inflated); a hold of 1.5 s that ends with the answer (the test of the longest hold); the limits of no budget for every reading (the heap test); the count without the stand-in for a value outside its list (the mapping test).

## Validation

- Targeted: `packages/model-rdf` 145 tests, `packages/archimate-io` 222, and twelve test files of the app-api's imports, 289 tests, passed.
- `pnpm check` passed after the last change to code: the generator check, typecheck, lint, formatting, the documents check, the architecture rules, 5330 unit tests with 2 skipped (370 files), and the 24 performance tests. This summary's numbers of the validation were written after it; `pnpm exec prettier --check`, `pnpm docs:check`, and `git diff --check` passed after them.
- No smoke run in this round: the pull request's CI runs the smoke suite and the whole GUI suite, on HealthyData's current `main` (`7befee5` when this was written). The smoke step changed by this commit runs there first.

## Known limitations and follow-up

- **The CSV import into a model** runs on the thread of the requests, unbounded by either budget: #446.
- **Archi's importer, as ported, grows with the square of the objects**, which the default budget bounds to about 0.5 s for a file import but a larger budget does not: #447.
- **An entry that overstates its compressed size** costs the reading up to its budget, and is refused with `FileReadTimeout` (above).
- **No share per caller in the readings**: a known limit, not planned work.

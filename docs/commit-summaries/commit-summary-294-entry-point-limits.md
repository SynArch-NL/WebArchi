# Commit summary: every entry point of the app-api states its limits (#294)

## Scope

Issue #294, a medium finding of the quality review 2026-12 (#333), with the four comments on it. Four limits lived in a package default or on some arrays only, and heavy work ran on the one thread that serves every request and every event stream:

- **What an archive unpacks to** was a default of the readers, 512 MiB, that no caller in the app-api set, and a template may hold a second archive.
- **Generate View** laid its view out with ELK on the thread of the requests, for as long as the layout took.
- **Ten arrays of the operations contract** took any number of items (seventeen with the arrays inside them), and the editor read the objects of an operation all at once.
- **The image of a view** had no bound on its components, its images, or its answer, and read all its images at once.

From the comments: the objects of an operation nested as deep as the body allowed, and a restore or a paste nested some thousands deep answered 500.

The branch is `fix/294-entry-point-limits` from `main` at `79ff5f4`.

## Changes

### What an archive unpacks to

- **`apps/app-api/src/server.ts`, `models/import.ts`, `models/templates.ts`, `models/model-import.ts`, `models/operations.ts`:** the importer, the template service, and the editor take `maxUnpackedBytes`, a required option, and pass it to `loadArchimateFile` and `readTemplate` at every place where an upload is unpacked: the import of a model, of a template as a model, of a template, and into a model (the route and the operation `importModel`). The server passes its limit on the file itself, `WEBARCHI_IMPORT_MAX_BYTES`. The model file inside a template, which may be an archive, is held to the same limit by its own reader.
- **`packages/archimate-io/src/read.ts`:** `unpackedSizeOf` is what an entry counts for. A compressed entry is unpacked into as many bytes as it declares and no more; a stored entry is copied as it lies in the archive, whatever it declares, so the bytes it holds count too. **This was a hole in the limit as it stood:** entries that each declared no bytes while naming the same stored bytes unpacked to any size, a copy per entry. `packages/exchange/src/template/template.ts` counts the same way.
- **`packages/archimate-io/src/issues.ts`:** the refusal has a problem of its own, `ArchiveTooLarge`, where it was an `ArchiveError`, and is one of WebArchi's own limits (`ownLimitMessage`), so the import answers the limit's sentence and not that Archi cannot open the file, as for the nesting of #290.

Comparable places checked: the exchange import and the CSV import read no archive; `isTemplateFile` reads the names of the entries and unpacks nothing; the image of an operation is no archive; the scripts and the semantic installation read their own files with the readers' default.

### Generate View

- **`apps/app-api/src/models/layout.ts`, `layout-worker.ts` (new):** ELK runs in a worker thread, started at the first layout and kept, one layout at a time. A layout has `LAYOUT_BUDGET_MS`, 5 s, from the moment it is asked for, the wait for the one before it included. One that takes longer is stopped with its worker (`LayoutTimeout`), and the next layout starts a new worker. The worker is referenced only while a layout runs, so it does not keep a process from ending.
- **`apps/app-api/src/models/operations.ts`, `routes/operations.ts`:** `generateView` answers `503` `LayoutTimeout`, as a validation that did not finish in time, with the number of objects and connections that the view would hold; nothing is written. `layoutBudgetMs` is an option of the editor, for the tests.
- **`packages/editing/src/view-reads.ts`:** `LayoutTimeout` is a refusal, so the web says that Generate View was not done, with the app-api's sentence, instead of reading everything again as after an answer it does not know.

### The arrays of a request, and the reads of an edit

- **`apps/app-api/src/models/operations-contract.ts`:** every array has a `maxItems`. `MAX_OPERATION_ITEMS`, 100,000, is the limit of an array whose size follows a selection or the model; the two arrays that had that number already use the constant. The smaller limits that were there stay.
- **`apps/app-api/src/healthydata/permits.ts` (new):** the permits of the reader, moved here with their number (`CALLS_AT_ONCE`, 12). The calls that wait are taken from an index instead of from the front of an array: with a hundred thousand of them, `shift` cost time with the square of their number (36 s for a move of 100,000 objects, 2 s now).
- **`apps/app-api/src/models/operations.ts`:** the editor reads through `readsWithinEdit`, a HealthyData client whose reads share the permits of the edit that runs, so every place where an operation starts a read per object is held to 12 calls at a time, a compound's overlay included. A read that still waits when its edit has answered is not started: a refused operation over thousands of objects no longer leaves its reads running behind the answer.
- **`apps/app-api/src/models/operations.ts`:** `assertNesting` refuses an operation whose objects nest deeper than `MAX_XML_DEPTH`, 256, below the at most three objects of the operation itself, with `400` `InvalidObject`, before anything is read. The walk does not recurse.

### The image of a view

- **`apps/app-api/src/models/view-image.ts`, `models/reader.ts`, `routes/read-models.ts`:** a view of more than 10,000 components, or one that shows more than 1,000 images or more than 16 MiB of them, is not drawn: `422` `ViewTooLarge`, a new reason of a read. The components are counted from the view's read and the images from its paths, before any image is read; the bytes as the images are read, after which no further image is read. The reads of the images share one set of permits.

### Contract and documents

- **`packages/app-api-client`:** the OpenAPI document and the client, regenerated by `pnpm generate:app-api-client`: the `maxItems`, the `422` of the image, and the descriptions.
- **ADR-0010:** the unpack limit, why it is the limit on the file, and the measured cost of reading; the limit of 100,000 items against the capacity budget. **ADR-0011:** the bound of the image as a table with its measurements, the route's row, the error `ViewTooLarge`, and that an edit and the image hold their calls to 12. **ADR-0014:** "The limits of an operation": the arrays, the permits, the cost of an operation over many objects, the nesting, and Generate View in a worker with the table of measured layouts; the errors `LayoutTimeout`, `InvalidRequest`, and `InvalidObject`. **ADR-0007:** the problems `ArchiveTooLarge` and `TemplateTooLarge` of an import. `docs/testing.md`: the limits beside the variables and the two smoke steps. `docs/technology-choices.md`: ELK runs in a worker thread.

Archi sources: none ported. **Deviations from Archi:** Archi sets no limit on what an archive unpacks to and lays a generated view out in columns without a limit of time; both limits are WebArchi's own, for a server that reads uploads.

## How the limits were chosen

Each from a measurement with the real function, in one process on the development machine, which other work shared at the time.

- **Reading a model file:** `loadArchimateFile` on generated files of nothing but empty elements, as archives of 1 to 32 MiB of XML: 0.6 s per MiB at depth 256 (19.1 s for 32 MiB, a 32 kB archive) and 0.15 s per MiB at depth 3 (4.8 s). A plain file may be 32 MiB already, so the same number for an archive adds nothing to the worst file; each MiB more would add 0.6 s from a few kilobytes of upload.
- **The layout:** `layeredLayout` on generated graphs, twice each. A thousand objects around one: 0.5 s. Relationships at random: 0.5 s for 1,000 objects with 1,000, 4.7 s with 2,000, 5.3 to 6.0 s for 500 with 2,000. A chain with more relationships that reach far along it, the numbers being all relationships of the graph (99 of the chain and 201 more, 199 and 201, 499 and 501): 2.2 s for 100 objects with 300, 5.5 s for 200 with 400, 39 s for 500 with 1,000. (Corrected with the review fixes: this said "as many relationships again" for all three, which the first is not.) No size bounds that, so the bound is time, off the thread of the requests. The worker starts in 0.2 s; the longest gap of the main thread's timers during a stopped layout was 13 ms.
- **An operation over many objects:** through the route over HealthyData in memory. A move of 100,000 objects that the model lacks: 2.0 s and 24 calls; of 10,000: 0.2 s; of 100,001: 0.1 s, refused by the contract. A delete of the 65 components of a view had 66 calls open at once, and has 12.
- **The image:** through the route, and the drawing by itself on the view's read. 1,000 notes: 40 ms, 0.5 MB; 10,000: 0.3 to 0.4 s, 4.7 MB; 20,000: 0.5 s, 9.5 MB. Sixteen images of 2 MiB: 44.8 MB. 200 images: 204 calls open at once, 12 now.
- **Triples per object,** for the number of items: an element 5, a property 6, a note 9, a connection 8, a bendpoint 5 (`modelToTriples`), so at most 40,000 objects in 200,000 triples.

## Tests

- `packages/archimate-io/test/read.test.ts`: the refusal is `ArchiveTooLarge` with the limit's sentence; an entry that declares 3 GiB and holds seven bytes that are no XML is refused for its size, not as XML; a stored entry that declares nothing counts with its bytes; a compressed entry is unpacked into no more than it declares. `packages/exchange/test/template.test.ts`: the stored entry of a template.
- `apps/app-api/test/models.test.ts`, `templates.test.ts`, `import-into-model.test.ts`: route tests that post archives of some hundred bytes that declare 3 GiB, to `POST /api/models/import` (a model, a template, and a template whose model is such an archive), `POST /api/templates/import` (the same two), `POST /api/models/:modelId/import`, and the operation `importModel`; an archive of zeros one byte over the limit is refused and one at the limit is read. `forged-archive.ts` declares another size for an entry.
- `apps/app-api/test/request-limits.test.ts` (new): the arrays without `maxItems` in the body, the query, and the path of every route, from the app's OpenAPI document, are none; a move of 100,001 objects is refused by the contract without a HealthyData call and one of 100,000 passes it; a restore and a paste nested 5,000 deep, and arrays nested 5,000 deep, answer `400` `InvalidObject`; a compound's restore at 256 levels passes and at 257 is refused.
- `apps/app-api/test/calls-at-once.test.ts` (new): a delete of 65 components, by itself and in a compound, never has more than 12 calls open; after a move is refused for its first object, no further call starts.
- `apps/app-api/test/layout.test.ts`: a layout that takes seconds is refused at its budget of 0.5 s while the timers of the thread go on, and the next layout is made; a layout whose time passes while it waits is refused. `generate-view.test.ts`: with a budget of nothing, `generateView` answers `503` `LayoutTimeout`, dry run and commit, and writes nothing.
- `apps/app-api/test/view-image.test.ts`: 60 images are read with at most 12 calls open; 1,001 images are refused before one is read; 17 MiB of images are refused, and no read starts after; 10,000 components are drawn and 10,001 refused.
- `tests/integration/smoke-suite.mjs`: Archi's zipped test model with 3 GiB declared for its `model.xml` is refused as `ArchiveTooLarge` within 5 s. `operations-smoke.mjs`: a restore nested 5,000 deep answers `400` `InvalidObject`.
- One existing test changed: the import route test of #290 posts its hundred thousand nested folders, 4.6 MB, as an archive, which the test app's limit of 2 MiB now refuses first; the test app's limit is 8 MiB.

Each test fails without its change, with two exceptions that the review found and the review fixes close (this sentence is corrected with them): the test of the image's bytes passed without the stop of the reads that still wait, and no test failed for layouts that ran side by side. Tried: the importer, the template service, and the import into a model without the limit (four route tests fail); a stored entry counted as it declares (both package tests); the image without its permits (60 calls open) and without its bounds (three tests); the layout on the main thread (three tests); `move.moves` without `maxItems` (two tests); no nesting check (500); the editor without the permits (66 and 198 calls open) and without stopping the reads of an ended edit (145 calls where 15 had started).

## Validation

- `pnpm check` passed: the generator check, typecheck, lint, formatting, the documents check, the architecture rules, 3527 unit tests with 2 skipped, and the 20 performance tests.
- On a fresh smoke stack with HealthyData at `main` `f6071c6` (`pnpm healthydata:check` confirmed it): `pnpm smoke:integration` passed, 160 of 160 steps; the archive was refused in 1 ms. The GUI flows `generate-view.spec.ts`, `import-model.spec.ts`, `import-results.spec.ts`, `templates.spec.ts`, and `library.spec.ts` passed (17 tests).
- Not run: the other GUI flows, which CI runs on the pull request; `pnpm compare:archi`, as no drawing changed; the preview, which is updated after the merge.

## Known limitations and follow-up

- **Reading and unpacking still run on the thread of the requests.** The unpack limit takes away what compression added; a file at the limit that nests to 256 levels, plain or as an archive, still takes 19 s there. Moving the reading to a worker thread is outside this issue.
- **An operation over many objects costs time with their number:** 20 µs per object before the first read answers, and a few HealthyData calls per object, 12 at a time. Reading the objects of an operation in sets would take that away.
- **The depth that many flat operations build up in a stored model is not checked** (the issue's second comment): a folder moved into a folder 255 times, or objects nested one by one in a view, give a model whose export the import refuses, and whose inverse a later undo may be refused for. It needs a check of the depth that a create, a move, or a reparent leaves.
- **An exchange file that nests too deep is answered in libxml2's words** (the issue's third comment), as before.
- **A restore without targets answers 500:** its inverse, a delete, needs at least one target, so the edit is refused as one whose inverse does not fit the contract, where `400` would be right. Found while testing; as it was before.
- **A record of a request has no limit on its keys** (`targetPositions`, `positions`): the issue is about arrays, and the body's limit bounds them.

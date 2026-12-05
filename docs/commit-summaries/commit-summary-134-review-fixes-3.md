# Commit summary: a model stores images of up to 8 MiB, the review fixes of the shape's workaround

## Scope

Issue #134, pull request #135: the findings of the agent's own review of the head `1c37199` (the merge of `main`, the shape's workaround of `commit-summary-134-hexbinary-workaround.md`, and the number of its follow-up issue), with a refutation pass. Six candidates; four hold after the refutation (one P2, three P3), all fixed below; two were refuted.

## Fixed

- **P2: `docs/testing.md` still said that an image is at most 2 MiB**, in the fixed limits of an import beside `WEBARCHI_IMPORT_MAX_BYTES`, a sentence that came from `main` with the merge. It now says 8 MiB, with `MAX_IMAGE_BYTES` and decision K.
- **P3: ADR-0007 and the workaround's summary claimed a check of the datatype when a model is read.** There is none: the app-api's HealthyData client keeps only the value of a triple, and `storedObject` in `packages/model-rdf` types every value of `mdl:imageData` as `xsd:hexBinary` by its predicate, so only `fromHex` checks it. The ADR's list of what keeps the bytes valid now names the app-api's own writes (hexadecimal typed `xsd:hexBinary`, or a pasted value read back as hexadecimal), HealthyData's check of the digits of an `xsd:hexBinary` value when it stores it, and that only clients with the scope to write triples can store another value, the other ones of which (the installer and the test scripts) also hold the scope to replace the shapes; and it says that a value which is not hexadecimal makes the model unreadable (`500` `StoredModelInvalid`). The two sentences of `commit-summary-134-hexbinary-workaround.md` that said "refuses another datatype" and "would be refused when a model is read" are corrected there, each marked as corrected by this summary.
- **P3: the import and `addImage` of an image of 8 MiB were not measured on record**, which #134's scope asks for. `tests/integration/measure-images.mjs` (new, documented in `docs/testing.md` beside the measurement of one key's rename) measures them on the smoke stack, next to an image of 2 MiB; the results are below.
- **P3: the row of decision K in the ADR index did not say who decided.** It now says that the limit of 8 MiB is the user's (2026-11-14), that the user asked on 2026-12-05 that images of 8 MiB import before HealthyData #89, and that the shape's workaround is the agent's choice within that request.

## Refuted

- **The view image's bound of 16 MiB refuses a view that shows an 8 MiB image three times.** That bound limits the bytes of images that one SVG document holds, counted once for every object that shows them (ADR-0011, which accepts that such a view is refused); it is not a limit on the image a model stores, and #134 does not change it.
- **ADR-0007's shapes section rewrites the sentence that image bytes keep `sh:datatype`.** The sentence describes the shapes as they are and would be false otherwise; the new bullet beside it is dated, gives the cause, and names its revert (#420).

## Measurement

`node tests/integration/measure-images.mjs` on a fresh smoke stack under the repository's stack lock, HealthyData `main` at `f6071c6` (`pnpm healthydata:check`); five runs each, one call at a time, against the app-api; durations as the client saw them (median, minimum to maximum):

| What | 2 MiB | 8 MiB |
| --- | --- | --- |
| import of the kitchen sink fixture with the image (the fixture alone: 782 ms, 768 to 1,328 ms) | 1,331 ms (1,303 to 1,362) | 2,929 ms (2,816 to 3,095) |
| `addImage` | 720 ms (713 to 765) | 2,612 ms (2,573 to 2,664) |
| a dry run of `addImage` with the same bytes (the search for identical bytes) | 207 ms (199 to 220) | 811 ms (798 to 822) |
| `deleteImage`, the inverse | 541 ms (529 to 552) | 2,100 ms (2,063 to 2,107) |

HealthyData took nearly all of it: for 8 MiB, 2.7 s to 3.0 s of the import, 2.3 s to 2.4 s of `addImage`, and about 2.0 s of `deleteImage`, by Server-Timing. A first run of an earlier form of the script (the same calls, before its type annotations), while other work ran on the machine, gave medians of 3,077 ms for the import and 2,855 ms for `addImage` of 8 MiB, with single runs up to 4.3 s. So an image of 8 MiB is added in about 2.6 s, above the editor's mutation budget of 1 s, where one of 2 MiB now stays below it on this model (1.9 s to 2.1 s in iteration 15's measurement on Archisurance and the large model, `docs/measurements/iteration15-mutations.md`); the import of a file with such an image takes about 3 s, within the smoke suite's import budget of 30 s. The budget for large images is the user's open decision, #84.

## Archi sources

None.

## Validation

- The measurement above; the script is not part of the smoke suite or CI. The smoke suite's two steps of the image of 8 MiB are unchanged since the workaround's run (165 of 165 steps on `f6071c6`, `commit-summary-134-hexbinary-workaround.md`), and this commit changes no code that they run, so the smoke suite was not run again.
- `pnpm check` (generation, type checks with the new script among the checked ones, lint, format, documents, dependency rules, tests, performance tests): clean; `pnpm test` 360 files, 5,223 tests passed and 2 skipped; `pnpm test:performance` 6 files, 20 tests.

## Limitations and follow-up

- The sentence of ADR-0007 on text says, as before this pull request, that `packages/model-rdf` refuses another datatype than `xsd:string` when it reads; the same retyping by predicate means that it does not. That is outside #134 and is reported for an issue of its own.

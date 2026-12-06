# Commit summary: a model stores images of up to 8 MiB, on HealthyData's main with #89

## Scope

Issue #134, pull request #135. HealthyData fixed its validation of a large `xsd:hexBinary` value on its `main` (SynArch-NL/HealthyData#89, closed; merge `7befee5`, which pins `rdf-validation` 0.1.3 with a check of the lexical form in linear time). The pull request no longer waits for it: this commit records the smoke and GUI runs and the measurement on that `main`, with the shape `sh:datatype xsd:hexBinary` on the image bytes, as `commit-summary-134-workaround-removed.md` left it.

The commit before it merges `main` (`18a94b7`) into the branch, without conflicts.

## Changes

- `docs/testing.md`: the note beside `tests/integration/measure-images.mjs` no longer says that its steps of 8 MiB wait for HealthyData #89 and that the recorded timings were taken with the workaround since removed. It now says what the steps need, a HealthyData that validates a large `xsd:hexBinary` value (its `main` since #89) and a body limit above HealthyData's default, and points at the timings below.
- No code changes. The body limit needs none either: the compose files of all four stacks (preview, smoke, production, and demo) set HealthyData's `HTTP_BODY_LIMIT_BYTES` to 64 MiB, which takes an image of 8 MiB as 16 MiB of hexadecimal. HealthyData's own default of 8 MiB would not.

## Archi sources

None.

## Validation

- HealthyData `main` at `7befee5` (`pnpm healthydata:check`), on a fresh smoke stack under the repository's stack lock, one session from start to teardown.
- `pnpm smoke:integration`: 165 of 165 steps passed, among them the two steps of an image of 8 MiB that failed on HealthyData's `main` before #89 (144 of 146 on `09a5da6`). The import through the web of an archive with an image of 8 MiB took 3,047 ms and its export 735 ms. `addImage` of 8 MiB took 4,887 ms, its dry run 1,146 ms, and `deleteImage` 3,080 ms, while the full check ran on the same machine.
- `pnpm test:gui` with the flows that store or show images: `images.spec.ts`, `image-fit.spec.ts`, `specializations.spec.ts`, and `templates.spec.ts`, 4 of 4 passed.
- `pnpm check` (generation, type checks, lint, format, documents, dependency rules, tests, performance tests) on the merge: clean. `pnpm test` 363 files, 5,289 tests passed and 2 skipped; `pnpm test:performance` 7 files, 24 tests.

## Measurement

`node tests/integration/measure-images.mjs` on a second fresh smoke stack under the repository's stack lock, HealthyData `main` at `7befee5`. Five runs each, one call at a time, against the app-api; durations as the client saw them (median, minimum to maximum):

| What | 2 MiB | 8 MiB |
| --- | --- | --- |
| import of the kitchen sink fixture with the image (the fixture alone: 725 ms, 702 to 1,190 ms) | 1,215 ms (1,187 to 1,222) | 2,871 ms (2,827 to 3,126) |
| `addImage` | 709 ms (686 to 767) | 2,617 ms (2,595 to 2,675) |
| a dry run of `addImage` with the same bytes (the search for identical bytes) | 187 ms (182 to 204) | 785 ms (758 to 798) |
| `deleteImage`, the inverse | 511 ms (498 to 533) | 1,979 ms (1,816 to 2,007) |

HealthyData took nearly all of it, by Server-Timing. For 8 MiB that is 2.7 s to 3.0 s of the import, about 2.4 s of `addImage`, and 1.7 s to 1.9 s of `deleteImage`.

The timings equal those taken with the workaround (`commit-summary-134-review-fixes-3.md`, HealthyData `f6071c6`), within a few percent. So the check of `sh:datatype xsd:hexBinary` on 16 MiB of hexadecimal adds no cost that this measurement can see.

An image of 8 MiB is still added in about 2.6 s, above the editor's mutation budget of 1 s. The import of a file with such an image takes about 3 s, within the smoke suite's import budget of 30 s. The budget for large images is the user's open decision, #84.

## Limitations and follow-up

- The pull request no longer waits for HealthyData. The changes since its earlier reviews (the merges of `main`, the removal of the workaround, and this commit's document) get an own review before the pull request is marked ready.
- The sentence of ADR-0007 on text, reported in `commit-summary-134-review-fixes-3.md`, stays outside #134.

# Commit summary: a model stores images of up to 8 MiB

## Scope

Issue #134. Archi has no size limit for the images of a model, but WebArchi stored an image of at most 2 MiB (decision K, ADR-0007), so the import of an Archi model with a larger image (such as a picture of 4.6 MB in a published reference architecture) failed as a whole with `413 ImageTooLarge`. The user raised the limit to 8 MiB on 2026-11-14.

Raising it brought a second fault to light: the app-api checked base64 text with a regular expression that repeats a group per four characters, which overflows the stack of the expression above about 3 MiB of bytes (`RangeError: Maximum call stack size exceeded`, answered as `500 InternalError`). It met every operation that carries base64: `addImage` with an image above about 3 MiB, the import of a file into a model (`POST /api/models/:modelId/import`, which sends the file as base64 in `importModel` and so already failed for any file above about 3 MiB), and the images of the `replaceModel` that undoes such an import.

Not included: another storage form for large images, scaling or recompressing images, or a limit that an installation configures.

## Changes

### The limit

- `packages/core/src/images.ts`: `MAX_IMAGE_BYTES` is 8 MiB. Every check follows it: the import of an `.archimate` file and of a template (`imageToTriples` of `packages/model-rdf`), `addImage` (`apps/app-api/src/models/operations.ts`), and the web's check before it reads or sends a file (`apps/web/src/editing/imageChoice.ts`).
- `apps/app-api/src/models/template-contract.ts`: the largest thumbnail of `POST /api/templates` is the limit of an image, taken from `MAX_IMAGE_BYTES` instead of a second literal of 2 MiB, as its comment already said.
- The description of `addImage` in the operations contract says 8 MiB; the OpenAPI document and the generated client are regenerated (that description and the thumbnail's `maxLength`).
- The comments that named 2 MiB name the constant.

### The base64 check

- `apps/app-api/src/models/base64.ts` (new): `base64Bytes` and `base64Text`, which `operations.ts` and `model-import.ts` each held a copy of. The check is now a length that is a multiple of four and the pattern `^[A-Za-z0-9+/]*={0,2}$`, which has no repeated group. It accepts and refuses the same texts as the old pattern (compared on every string of up to nine characters over an alphabet with a letter, `/`, `=`, `-`, and a space: 2,441,406 strings, no difference) and reads the base64 of 48 MiB in about 70 ms.

### The stacks' other limits

An image of 8 MiB is about 10.7 MiB of base64 in an operation and 16 MiB of hexadecimal in the write to HealthyData. That fits the operation route's and the import's body limit (`WEBARCHI_IMPORT_MAX_BYTES`, 32 MiB), the web's proxy (32 MiB for `/api/`), and the stacks' HealthyData body limit (`HTTP_BODY_LIMIT_BYTES` and `HEALTHYDATA_BODY_LIMIT_BYTES`, 64 MiB). A HealthyData at its default body limit of 8 MiB would refuse an image above about 4 MiB with `413 RequestTooLarge`, as it refuses a large model already; the stacks raise that limit.

### Tests

- `apps/app-api/test/image-limit.test.ts` (new): the limit is 8 MiB; `addImage` stores an image of exactly that size and the image route serves its bytes, one byte more is `413 ImageTooLarge`; an archive with such an image imports and exports with the same bytes, one byte more is `413 ImageTooLarge`; such a file imports into a model, and its inverse and the redo apply. The `addImage` and import-into-a-model cases fail with the old base64 pattern (checked).
- `apps/app-api/test/base64.test.ts` (new): base64 with and without padding, eight refusals (a length that is no multiple of four, padding in the middle, three padding characters, only padding, a character outside the alphabet, URL-safe base64, white space, a line break), and the base64 of 24 MiB.
- `apps/app-api/test/image-operations.test.ts`, `packages/core`, `packages/model-rdf`, and the web's component test of the image tab: the new limit (the web's test refuses a file of 8 MiB and one byte without reading it).
- The smoke suite, two new steps: the kitchen sink with an image of the largest size imports through the web and exports with the same bytes, and one byte more is refused (`smoke-suite.mjs`); `addImage` of an image of the largest size, a dry run of the same bytes under another name that answers its path (HealthyData's search for a literal of 16 MiB), the image route's bytes, one byte more refused, and the inverse (`operations-smoke.mjs`).
- `tests/integration/measure-mutations.mjs` keeps its image of 2 MiB, so that its results compare with those of iteration 15; its comments say why.

### Documentation

- `docs/adr/README.md`: the revision of decision K as a row of "Other decisions", with this summary as where it is worked out.
- `docs/adr/0007-rdf-mapping-of-models.md`: a sentence after the limit of 2 MiB that points to the revision.
- `docs/development-agreements.md`: 8 MiB in the table of HealthyData's limits.
- `docs/testing.md`: the two smoke steps, and the measured image of 2 MiB described as the limit until 2026-11-14.
- The plan's sections of iteration 15 and the measurements of iteration 15 keep 2 MiB: they record what was built and measured then.

## Deviations from Archi

Archi stores an image of any size; WebArchi now stores one of up to 8 MiB instead of 2 MiB (decision K, revised).

## Archi sources

None ported.

## Validation

- `pnpm generate:check` (the app-api client regenerated), `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm depcruise`: clean.
- `pnpm test`: 248 files, 2,817 tests passed (fourteen more: the limit's four in `image-limit.test.ts` and the base64 check's ten); `pnpm test:performance`: 10 passed. `image-operations.test.ts` refused an image of 2 MiB and one byte and one of 3 MiB; it now takes the limit and one byte, and the limit and 4 MiB.
- Smoke stack: run on the commit of the review fixes, with this commit's steps (`commit-summary-images-up-to-8-mib-review-fixes.md`).

## Limitations and follow-up

- `addImage` of an image of 8 MiB stays above the mutation budget of 1 s, as one of 2 MiB already did (#84, waiting for the user's decision).
- The gallery's list of images (`GET /api/models/:id/images`) reads the bytes of every image to tell their sizes; a model with several large images makes that read heavier (#136).

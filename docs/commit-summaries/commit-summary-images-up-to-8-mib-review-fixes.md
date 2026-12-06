# Commit summary: a model stores images of up to 8 MiB, review fixes

## Scope

Issue #134, pull request #135: the findings of the agent's own review of the first commit (high effort, with a refutation pass; ten findings, posted as a COMMENT review on the pull request). Six are fixed, one in part; four stay, with the reason below.

## Fixed

- **2. The smoke validation and its HealthyData commit were missing** from the first summary, which said "see below" with nothing below. The smoke run is recorded here (Validation), and the first summary points to it.
- **4. A known limitation without an issue:** the gallery's list that reads the bytes of every image links #136 in the first summary.
- **5. `toHex` made a string per byte, and `addImage` calls it twice.** `packages/model-rdf/src/hex.ts` now writes the character codes into one array and decodes them with `TextDecoder('latin1')`, and `fromHex` reads the digits by their codes from a table instead of a regular expression and a `parseInt` per byte. For 8 MiB, measured in Node: `toHex` 28 ms and about 33 MB instead of 700 ms and about 430 MB, `fromHex` 40 ms instead of 220 ms. With that, the second encoding in `addImage` costs some 30 ms, so it stays. Still without Node's `Buffer`, as the package runs in the browser too. `packages/model-rdf/test/hex.test.ts` (new): every byte in upper case, either case read, seven refusals (an odd length, a letter after F, a prefix, white space, a sign, a character outside ASCII, a full-width digit), and the round trip of the largest image.
- **9. The smoke step left its 8 MiB image after a failed check:** the inverse now runs in a `finally`, and its answer is checked after it, so that a failure of the step does not spill into the later steps of the same model.
- **10. The web's test hard-coded the limit:** it takes `MAX_IMAGE_BYTES`, as the app-api's tests do.
- **3, in part. `pnpm dev` and the body limit:** the app-api's default `HEALTHYDATA_BODY_LIMIT_BYTES` stays 8 MiB, HealthyData's own default, since the pre-check must match the HealthyData that an installation runs. `docs/testing.md` now says that the stacks set 64 MiB, which a large model or an image above about 4 MiB needs, and to set it so for `pnpm dev` against the smoke stack.

Beside the findings, the smoke step of the import also reads the gallery's list of the imported model and checks that it tells the size of the image of 8 MiB.

## Not fixed

- **1. The per-request limits with several large images:** the total of a model's images was bounded by the same limits before this pull request (the import's 32 MiB, the route's and the proxy's 32 MiB for an inverse in base64, and HealthyData's 64 MiB for one write); sixteen images of 2 MiB met them as three of 8 MiB do now. The pull request raises the size of one image and leaves those bounds as they are; a model whose images together exceed them is refused with `413` as before, not with `500`.
- **6. A third `base64Bytes` in the template routes:** it decodes the thumbnails after the schema has checked them with `^[A-Za-z0-9+/]*={0,2}$`, a pattern without a repeated group, so the stack overflow never met it. Moving it to the shared check would also refuse a thumbnail whose length is no multiple of four, a change of the template contract outside this issue.
- **7. The route that imports a file into a model encodes the file as base64 for `importModel`:** that is the operation's contract (ADR-0014: an operation is JSON, and the route is a shortcut to it), unchanged by this pull request, whose file limit stays 32 MiB. With the check fixed it decodes such a file in some 30 ms.
- **8. `base64Bytes` copies the decoded `Buffer`:** the copy is deliberate. `Buffer.from` returns a small result as a view on Node's shared pool, so a caller that used its `buffer` would see other data; the copy of 8 MiB costs a few milliseconds.

## Archi sources

None.

## Validation

- `pnpm generate:check`, `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm depcruise`: clean.
- `pnpm test`: 249 files, 2,827 tests passed (ten more: the hexadecimal's); `pnpm test:performance`: 10 passed.
- On a fresh smoke stack under the repository's lock, HealthyData `main` at 09a5da6: `pnpm smoke:integration` 144 of 146 steps passed. The two new steps fail, as HealthyData answers `503` with "Maximum call stack size exceeded" for the image of 8 MiB: its SHACL validation checks `sh:datatype xsd:hexBinary` with the pattern of `rdf-validation` 0.1.1, which overflows from 4,194,288 bytes (HealthyData issue SynArch-NL/HealthyData#89). The GUI tests did not run, as the session stops at a failed suite. The final smoke and GUI run follows once HealthyData `main` validates such values.

## Limitations and follow-up

- The limit of 8 MiB works only once HealthyData `main` validates `xsd:hexBinary` values of 16 MiB (SynArch-NL/HealthyData#89); until then an image from about 4 MiB is refused with `503`. The pull request waits for it.

- The gallery's list reads the bytes of every image (#136).
- `addImage` of a large image stays above the mutation budget (#84).

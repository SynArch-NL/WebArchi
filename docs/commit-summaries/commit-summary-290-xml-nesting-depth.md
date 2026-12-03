# Commit summary: a model file that nests too deep is refused at once (#290)

## Scope

Issue #290, a high finding of the quality review 2026-12 (#333). Reading an `.archimate` file cost time that grew with the square of the nesting depth of its XML, nothing limited the depth, and the walks over the model that follow overflowed the stack with a `RangeError` that the import did not map. A hundred thousand nested folders, 3.8 MB of XML and some kilobytes as an archive, kept the reader busy for 56 s; the import route, which every signed-in user may call, then answered 500. One upload stopped the single app-api process for every user.

The cause is in the XML parser, saxes: for a name without a prefix it looks through every open element for the default namespace, and no element of a model file has a prefix.

The branch is `fix/290-xml-nesting-depth` from `main` at `1d6aafd`.

## Changes

- **`packages/archimate-io/src/xml-limits.ts`:** `MAX_XML_DEPTH`, 256: the deepest nesting of elements that a read document may have, the root being 1. It is libxml2's own default limit, which held for an exchange file already through the validation against the XSDs.
- **`packages/archimate-io/src/parse.ts`:** the reader of a model file stops at an element that would be deeper, with the problem `XmlError`, "The file nests its elements deeper than 256 levels.", as it stops at a DOCTYPE. It is an `ArchimateParseError`, which every caller maps already: the import answers `400 InvalidFile` with the problem. The walks that recurse over the model run only on a model that was read, so they are never deeper than the limit.
- **`packages/exchange/src/xml/read.ts`:** the reader of a template's manifest and of an exchange file stops at the same depth with an `XmlReadError`, and now really stops: it throws from the handler, where an XML error only noted the failure and read on.

Comparable paths, as the issue names them: the import of a model, the import into a model, and the import of a template all read through `loadArchimateFile`, and the template's manifest through `readXml`; the exchange import validates with libxml2 first, which refuses at 256 by itself, and reads with `readXml` after. CSV has no nesting. A model from an archive is read by the same reader as a plain file.

**Deviation from Archi:** Archi sets no limit on the nesting of a model file, as it reads a trusted local file. A model of Archi nests a few levels (folders in folders, objects in objects of a view); one that nests deeper than 256 can no longer be imported. The number is the agent's choice, recorded in the ADR index.

Archi sources: none ported. The reader follows `ModelCompatibility` and `ArchimateResourceFactory` as before.

## Tests

- `packages/core/testing/nested-model.ts`: `nestedFoldersModel(folders)`, a model whose folder Other holds that many folders, each in the one before, built without recursion.
- `packages/archimate-io/test/parse.test.ts`: a model at the limit is read, with all its levels; one level deeper is refused with the problem; the file of the issue is refused within 2 s (5 ms measured).
- `packages/archimate-io/test/load.test.ts`: the same file as an archive of under 20 kB is refused with an `ArchimateParseError`.
- `packages/exchange/test/import.test.ts` and `template.test.ts`: `readXml` at the limit and one level deeper, with the line of the failure; a hundred thousand levels within 2 s; a template's manifest that nests too deep is `ManifestInvalid`.
- Route tests: `POST /api/models/import` (one level too deep, and the file of the issue as an archive, within 2 s, nothing stored), `POST /api/models/:modelId/import`, and `POST /api/templates/import` each answer `400 InvalidFile` with the problem.
- `tests/integration/smoke-suite.mjs`: a step that posts the file of the issue and expects the refusal within 5 s.

With the limit switched off, the tests of one level too deep fail (three files run).

## Validation

- `pnpm check` passed: the generator check, typecheck, lint, formatting, the architecture rules, 3367 unit tests with 2 skipped, and the 20 performance tests.
- On a fresh smoke stack with HealthyData at `main` `f6071c6` (`pnpm healthydata:check` confirmed it): `pnpm smoke:integration` passed, 155 of 155 steps; the new step got its refusal in 17 ms. The GUI flows `import-model.spec.ts` and `import-results.spec.ts` passed (2 tests).
- Measured with the real reader before the change: 2.3 s at 20,000 levels and 55.8 s at 100,000, each ending in a `RangeError`; after it, 5 ms for 100,000 levels.
- Not run: the other GUI flows, which CI runs on the pull request.

## Known limitations and follow-up

- A model that was built in WebArchi with more than 254 folders inside each other, or objects nested that deep in a view, exports to a file that the import refuses: nothing limits that nesting on the way in through the operations. Found beside it: an operation whose JSON nests objects some thousands deep (a paste or a restore with `children` in `children`) answers `500` in milliseconds, from the same recursion, where `400` would be right; it blocks nothing. Both are a limit that an entry point does not state, and are noted on issue #294.
- The unpack limit of an archive, also part of the review's findings on imports, is issue #294 too.

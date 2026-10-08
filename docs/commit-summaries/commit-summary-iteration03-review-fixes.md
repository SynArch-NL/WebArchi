# Commit summary: iteration 3, review fixes

## Scope

The fixes for the Claude review of pull request #4 (iteration 3), posted on GitHub as a comment review with eleven inline comments. Nine findings are fixed; two are not, with the reason below.

## Fixed

| # | Finding | Fix |
| --- | --- | --- |
| 1 | An unresolved Java default constant became `NaN` silently, and constants of different interfaces with the same name overwrote each other (`scripts/lib/archi-metamodel.mjs`) | A constant may be qualified by its interface. A name with two values is marked ambiguous and fails when a default uses it. A default that is not an integer or boolean literal fails the generator. Tests for all three |
| 2 | `parseJavaInt('-0')` returned `-0`, so `compareModels` saw a difference after a round trip | `-0` reads as `0`, as in Java; test |
| 3 | IDs with white space break the space-separated references of a file without any warning | `checkModel` reports `InvalidIdentifier`, so `writeArchimateFile` refuses such a model, as it refuses duplicate identifiers; test |
| 4 | `fixCompatibility` indexed the model even when no handler applies (every current model) | It returns at once when no handler applies |
| 5 | `missingImages` in `read.ts` duplicated `imagePathsOf` | `imagePathsOf` moved to `images.ts` and is used by the reader and the writer; `read.ts` cannot import `write.ts`, which imports `read.ts` |
| 6 | Legacy attribute names could vanish silently when Archi reformats `ConverterExtendedMetadata` | The generator fails when it finds none, as it already does for type names; test |
| 7 | The model checker found each profile with a linear search per reference | Profiles by ID in a `Map` |
| 8 | The header of `packages/core/src/model.ts` did not name the ported delegated names | The header names `setDefaults`, `addDefaultFolders`, `getDefaultFolderForObject`, and the delegated `getName` and `setName` |
| 9 | The guard that keeps a Connectors folder that is itself the target folder had no test | Test: such a folder is kept with its contents |

`isZip` now also recognises the third signature that a zip archive starts with (`PK 7 8`, a split archive in one part), with a test. This is part of finding 11; see below.

## Not fixed

| # | Finding | Reason |
| --- | --- | --- |
| 10 | The pattern of characters that XML 1.0 forbids is defined in `write.ts` and in `packages/core/testing/model-arbitrary.ts` | `@webarchi/core/testing` may not depend on `archimate-io`, and moving an XML rule into core would put file-format knowledge there. The round-trip property test fails when the two differ, because the writer drops what the generator then expects back |
| 11 | A zip archive with bytes before its first entry (such as a self-extracting archive) is read as XML | Archi never writes such files; detecting them needs a search for the end of the central directory in every XML file. Only the missing third signature was added |

## Validation

- `pnpm check` (generator check, typecheck, lint, format, depcruise, 442 unit tests, 4 performance tests) with its own exit code: passed. The generated files are unchanged, so the real Archi sources have no ambiguous or unresolvable default constant.
- **Smoke tests:** not affected; the fixes are in the generator, `archimate-io`, and the model checker, which no app uses yet. The smoke suite of the previous commit (11/11 on a clean smoke stack, HealthyData `e4bbfa1`, `origin/main`) still applies. **Preview:** no update needed.

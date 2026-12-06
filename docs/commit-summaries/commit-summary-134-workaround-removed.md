# Commit summary: a model stores images of up to 8 MiB, the shape's workaround removed

## Scope

Issue #134, pull request #135. The owner decided on 2026-12-06 that WebArchi does not work around HealthyData's validation of a large `xsd:hexBinary` value: HealthyData fixes it itself (SynArch-NL/HealthyData#89). This commit removes the workaround of `commit-summary-134-hexbinary-workaround.md` (commit `887fe6d`, with the issue number of `1c37199`) and everything that existed only because of it. The pull request waits for HealthyData #89 again, as it did before the workaround.

The earlier commit summaries of this pull request stay as the records of their time.

## Changes

- **Removed:**
  - the generator's change: `literalConstraint` in `scripts/lib/metamodel-turtle.mjs` gives `sh:nodeKind sh:Literal` to `xsd:string` only again, so the regenerated `packages/semantic-install/assets/generated/modelling-shapes.ttl` gives `shape:Image-imageData` the constraint `sh:datatype xsd:hexBinary` again (`pnpm generate:check` passes);
  - the tests that depended on it: the validation of an image of 8 MiB with shacl-engine and rdf-validation 0.1.1 in `packages/semantic-install/test/modelling-shapes.test.ts`, and the installer's test of the replaced shape in `packages/semantic-install/test/install.test.ts`. The test of the image shapes checks a plain literal as bytes again (`Datatype`), as it did before the workaround;
  - ADR-0007's bullet on the workaround; its shapes section says again that image bytes keep `sh:datatype`;
  - the workaround's part of the row of decision K in the ADR index, with its link and the follow-up issue of the revert, which is no longer needed.
- **Kept:**
  - the merge of `main` (`22ca383`), and the limit of 8 MiB and the base64 check of the first two commits;
  - the review fixes of `fb29efb` that do not depend on the workaround: `docs/testing.md` stating the image limit of an import as 8 MiB, the row of decision K attributing the limit to the user on 2026-11-14, and `tests/integration/measure-images.mjs`;
  - `docs/testing.md` now says that the measurement's steps of 8 MiB need HealthyData #89 on HealthyData's `main`, and that the timings recorded in `commit-summary-134-review-fixes-3.md` were taken with the workaround since removed.
- An installation that ran the workaround (only a stack built from this branch) gets the shape `sh:datatype xsd:hexBinary` back from the installer at its next start, as it replaces any changed asset triple.

## Archi sources

None.

## Validation

- `pnpm check` (generation, type checks, lint, format, documents, dependency rules, tests, performance tests): clean; `pnpm test` 360 files, 5,221 tests passed and 2 skipped, two fewer than `fb29efb`: the validation of an image of 8 MiB against rdf-validation, which fails on the shape that HealthyData's `main` validates, and the installer's test of the replaced shape went with the workaround; `pnpm test:performance` 6 files, 20 tests.
- Not run: the smoke suite. On HealthyData's `main` without #89 its two steps of an image of 8 MiB fail by design (HealthyData answers `503`, as recorded in `commit-summary-images-up-to-8-mib-review-fixes.md`, HealthyData `09a5da6`); the other steps are unchanged by this commit, which changes no code that they run.

## Limitations and follow-up

- Until SynArch-NL/HealthyData#89 is on HealthyData's `main`, an image from about 4 MiB is refused with `503`, and the two smoke steps of an image of 8 MiB fail. The pull request waits for it; once it is there, the smoke suite runs again with HealthyData's new `main`, and `tests/integration/measure-images.mjs` can measure the image of 8 MiB without the workaround.

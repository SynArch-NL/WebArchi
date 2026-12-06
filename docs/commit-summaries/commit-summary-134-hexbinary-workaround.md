# Commit summary: the bytes of an image are checked as a literal until HealthyData takes large hexadecimal

## Scope

Issue #134, pull request #135: images of up to 8 MiB import now, without waiting for HealthyData. HealthyData's SHACL validation checks `sh:datatype xsd:hexBinary` with the pattern of `rdf-validation` 0.1.1, `^(([0-9a-fA-F]{2})*)$`, which overflows the stack from 4,194,288 bytes, so HealthyData answered `503` for an image from about 4 MiB (SynArch-NL/HealthyData#89, open, waiting for a release of `rdf-validation`). The shape of the image bytes now checks only for a literal, as the shapes on text have done since iteration 4 for another defect of the same pattern library. The shape goes back to `sh:datatype xsd:hexBinary` once HealthyData #89 is on its `main` (#420).

The branch also holds a merge of `main` (a plain merge commit, conflicts resolved keeping both sides).

## Changes

- **The generator:** `literalConstraint` in `scripts/lib/metamodel-turtle.mjs` gives `xsd:hexBinary` the constraint `sh:nodeKind sh:Literal`, as it gives `xsd:string`, with the reason and the revert in its comment. The only predicate of that datatype is `mdl:imageData`, so the regenerated `packages/semantic-install/assets/generated/modelling-shapes.ttl` changes in one line, the shape `shape:Image-imageData`. The vocabulary keeps `rdfs:range xsd:hexBinary`, and the app-api keeps writing the bytes as `xsd:hexBinary`.
- **What keeps the bytes valid meanwhile**, checked for every path that writes `mdl:imageData`:
  - every new value is made by `toHex` from bytes (`imageToTriples` in `packages/model-rdf`, used by the import of a file, the import into a model and its inverse, templates, the demo model, and `addImage` with its restore), after the base64 check of the operation and the limit of 8 MiB;
  - a paste into another model copies a stored value only after `imageBytes` has read it back as hexadecimal (`fromHex`), and leaves the image out otherwise;
  - `packages/model-rdf` reads the bytes only as hexadecimal digits and refuses another value; it does not see the stored datatype, since the app-api's HealthyData client keeps only the value and `storedObject` types it `xsd:hexBinary` by its predicate (corrected by the review fixes of `commit-summary-134-review-fixes-3.md`, which said that another datatype was refused);
  - HealthyData checks the digits of an `xsd:hexBinary` value itself when it stores it (its pattern has no capturing group and takes 16 MiB, measured in Node).
- **The installer** finds the old shape's `sh:datatype` stale and the new `sh:nodeKind` missing, as it does for any changed asset triple, and replaces them in one transaction at the next start of a stack; the preview's next update and production's next rollout therefore install it. A test in `packages/semantic-install/test/install.test.ts` stores the shape as the assets before this commit had it and checks that an installation replaces it (`inserted: 1, deleted: 1`) and is then current.
- **Tests:** `packages/semantic-install/test/modelling-shapes.test.ts` validates an image of 8 MiB (`MAX_IMAGE_BYTES`) with shacl-engine 1.1.3 and rdf-validation 0.1.1, as HealthyData does: without the change it fails with "Maximum call stack size exceeded" from `rdf-validation`'s `PatternValidation`, as HealthyData did. The test of the image shapes now checks the literal with an IRI as bytes (`NodeKind`), since a plain literal is no longer refused by the shape.
- **Documents:** ADR-0007 records the workaround beside the one for text (the shapes' section, which said that image bytes keep `sh:datatype`), and the row of decision K in the ADR index names it and its revert.

Other values that could reach 4 MiB: no other shape puts `sh:datatype` on a value that can be large. The other `sh:datatype` checks are on `xsd:int`, `xsd:integer`, `xsd:boolean`, and `xsd:dateTime`; every text, the SVG source of an image (up to 8 MiB, `mdl:imageSvg`) and documentation included, is shaped as `sh:nodeKind sh:Literal` already (ADR-0007), so the pattern never runs on it; WebArchi stores no `xsd:base64Binary`.

## Archi sources

None.

## Validation

- `pnpm check` (generation, type checks, lint, format, documents, dependency rules, tests, performance tests): clean; `pnpm test` 360 files, 5,222 tests passed and 2 skipped; `pnpm test:performance` 6 files, 20 tests.
- The new shape test fails without the generator's change with "Maximum call stack size exceeded" from `rdf-validation` 0.1.1, as HealthyData did; the installer's test fails when the shape keeps `sh:datatype`.
- On a fresh smoke stack under the repository's lock, HealthyData `main` at `f6071c6` (`pnpm healthydata:check`): `pnpm smoke:integration` 165 of 165 steps passed, the two steps of the image of 8 MiB among them (the import through the web with its export, 8,402,412 bytes; `addImage` with its dry run, the search for the same bytes, and its inverse). The GUI flows with images: `images.spec.ts`, `image-fit.spec.ts`, `specializations.spec.ts`, and `templates.spec.ts`, 4 of 4 passed.
- Not run: the rest of the GUI suite (CI runs it), and an update of an existing installation by the installer on a stack (covered by the unit test of the replaced shape).

## Limitations and follow-up

- Until the revert (#420), SHACL does not refuse a plain literal or one of another datatype as the bytes of an image. The app-api's own writes and HealthyData's check of the digits of an `xsd:hexBinary` value keep such a value out, and the only other clients that may write triples, the installer and the test scripts, also hold the scope to replace the shapes, so the shape never bound them. A value of another datatype is not refused for its datatype when a model is read: the app-api reads it as hexadecimal, and one that is not hexadecimal makes the model unreadable (corrected by `commit-summary-134-review-fixes-3.md`, which said that such a value would be refused when a model is read).
- The revert waits for SynArch-NL/HealthyData#89 on HealthyData's `main`; the installer then replaces the shape again by itself.

(The message of commit `887fe6d` names the follow-up issue as `#ISSUE-revert`; it is #420.)

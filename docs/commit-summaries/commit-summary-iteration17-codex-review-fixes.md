# Commit summary: iteration 17, fixes of the Codex review

## Scope

The two findings of the Codex review of pull request #21 (iteration 17), posted after Claude's review and its fixes. Both are defects, not consequences of a deliberate choice: ADR-0007 allows the model routes to edit a template's model, so such an edit must keep it a template, and `replaceModel` is documented as the exact inverse of itself.

## Fixed

- **An edit through the model routes no longer turns a template into a model** (`apps/app-api/src/models/versions.ts`): `storedRdf`, the stored triples of the mapping that every edit compares with the triples it writes, kept every `rdf:type`, including `mdl:Template`, which the mapping does not write. So an edit that writes the model resource anew deleted the class: the import into a model and the CSV import (`replaceModel`'s diff), and also the edits of the model itself, such as `setPurpose`, which the Codex review did not name. `storedRdf` now leaves out the classes outside the mapping (those of `RDF_CLASSES`, the model, and the images stay), as it leaves out the provenance and the template's name; the filter of a first fix in `model-import.ts` is replaced by it. The version of a template's model no longer includes its second class; the versions of models do not change.
- **The undo of a `replaceModel` that gives an image other bytes puts the old bytes back** (`model-import.ts`, `inverseOf`): the inverse compared the image paths only, so an image whose bytes a replacement changed under the same path had neither an add nor a remove in the inverse, and an image-only change undid as unchanged. The inverse now adds back every image that the change takes away or gives other bytes.

## Validation

- **Tests:** `apps/app-api/test/templates.test.ts`: a template saved with a thumbnail stays a template, with its thumbnail and out of the model list, after an import into it, a CSV import, and a change of its purpose, and after the undo of each; `apps/app-api/test/import-into-model.test.ts`: a `replaceModel` that gives an image of a model new bytes is undone to the original bytes, with `changed: true`. Both tests fail without the fixes.
- **`pnpm check`:** passed, 2205 tests and the 10 performance tests.
- **Smoke and GUI suites:** passed on a clean smoke stack with HealthyData `main` `a7c0f3a`: 98 of 98 smoke steps and 103 of 103 GUI tests, the golden images among them.
- **Preview:** rolled out after the commit with `pnpm stack:preview:update`, which keeps its data.

## Known limitations and follow-up

- None beyond those of the earlier summaries.

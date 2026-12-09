# Commit summary: replaceModel refuses a text that a model file cannot hold (#445)

## Scope

Issue #445, found by the review of pull request #440 (#386). Every operation refuses a text that a model file cannot hold (a control character, half of a surrogate pair, U+FFFE or U+FFFF) with 400 `InvalidText` (ADR-0007, ADR-0014), since the export would otherwise drop it silently. `replaceModel`, the inverse of an import into a model and of a CSV import, did not: its builder asked `firstNonXmlCharacter` only of the paths of the images it adds back, so a `replaceModel` whose model held a name with U+0001 was stored with 200. Any editor can send `replaceModel` itself. The issue also asks to check the other operations that take a whole model or a list of objects.

The branch is `fix/445-replace-model-text-checked` from `main` at `fef01e8`.

## The finding, reproduced

On `main`:

- `replaceModel` with U+0001 in an element's name, U+000B in its documentation, half of a surrogate pair in a property's value, or U+FFFF in a feature's name: 200, stored.
- `importCsv` with U+0001 in a name or U+0002 in a documentation of the elements file, or U+0003 in a value of the properties file: 200, stored. A CSV file may hold any character.
- `importModel` (`POST /api/models/:modelId/import`) of an `.archimate` file declared as XML 1.1 with `&#1;` in a name: 200, stored. XML 1.1 holds such a character as a reference, and the file's reader (saxes) follows the declared version; the same file declared as XML 1.0 is refused as `InvalidFile` (not well-formed).

## Changes

- **`apps/app-api/src/models/xml-text.ts`:** `firstNonXmlText`, which walks a whole model as JSON and gives the first string that XML 1.0 cannot hold, with the ID of the nearest object around it (none for the model itself) and the field within that object, such as `name` or `properties[0].value`.
- **`apps/app-api/src/models/model-import.ts`:** `nextTriples`, which `importModel`, `importCsv`, and `replaceModel` all build their next model through, asks it after Archi's model checker and before the mapping, and refuses with 400 `InvalidText`: "The name of object `<id>` holds the character U+0001, which an .archimate file cannot hold", the sentence of the other operations with the object and the field. `InvalidText` joins the codes of the replacement.
- **`apps/app-api/src/models/operations-contract.ts`:** the description of `replaceModel` names the refusal; the OpenAPI document is regenerated (`packages/app-api-client/openapi/app-api.openapi.json`).
- **`apps/app-api/test/import-into-model.test.ts`:** a `replaceModel` with such a text in a name, a documentation, a property, a feature, and the model's purpose each answers 400 `InvalidText` naming the object and the field, and the export is unchanged; the content as it was is still taken. An XML 1.1 file with `&#1;` imported into a model with `update` answers 400 `InvalidText` and writes nothing.
- **`apps/app-api/test/csv-routes.test.ts`:** an `importCsv` with such a text in a name, a documentation, or a property value answers 400 `InvalidText` and writes nothing.
- **`apps/app-api/test/paste.test.ts`:** a paste whose snapshot has such a text in a concept's name answers 400 `InvalidText` (the check existed; no test held it).
- **`docs/adr/0014-operations-api.md`:** an item under "An inverse puts back what was stored": `replaceModel` asks every text, and the imports into a model with it; a text that the stored model holds already is refused too.

## Choice

**Chosen:** one check of the whole next model in `nextTriples`, without an exemption for the texts that the stored model holds already. No file holds such a text, as no file holds white space in an ID, which ADR-0007 (choice 4) keeps refused wherever it was; the exemption there is only for the rules that an address alone asks. An import into a model that holds such a text from before (through a CSV import or an XML 1.1 file on `main`) is refused with the object and the field named, and an edit of that text repairs the model. **Not chosen:** exempting the stored texts, as `isStoredId` exempts the IDs that only an address refuses: the model would keep a text that its export loses, and the undo of an import would still be refused where the import changed that text. **Not chosen:** a check in `buildReplaceModel` only: the import into a model and the CSV import have the same gap and build their next model through the same function.

## The comparable places, checked

- **The import of another model into a model (`importModel`):** the same gap, for a file declared as XML 1.1; fixed by the same check, with a test.
- **The CSV import (`importCsv`):** the same gap; fixed by the same check, with a test.
- **`restore`:** not this gap. `buildRestore` asks `assertXmlTexts` of every restored object, so does `addComponents`, which builds as a restore, and the restore forms of #386 (pull request #440) are checked there; `apps/app-api/test/deletion.test.ts` holds it.
- **`paste`:** not this gap. `buildPaste` asks `assertXmlTexts` of every item of the snapshot; a test now holds it.
- **The import of a file as a new model and the template import:** the import of a file as a new model (`POST /api/models/import`) takes an `.archimate` file declared as XML 1.1 with `&#1;` in a name and stores it (201). It is no operation and builds no next model through `nextTriples`, so this change does not reach it. The issue's scope includes these ways in; the review fixes handle them (`docs/commit-summaries/commit-summary-445-review-fixes.md`, which corrected this item: it called them outside the issue).

## Validation

- `pnpm exec vitest run test/import-into-model.test.ts test/csv-routes.test.ts test/paste.test.ts` in `apps/app-api`: pass.
- Mutation: with `firstNonXmlText` not asked in `nextTriples`, the three new tests of `replaceModel`, the XML 1.1 import, and the CSV import fail; with `assertXmlTexts` not asked of a paste's snapshot, the new paste test fails.
- `pnpm check`: passed (374 test files, 5,455 tests, 2 skipped; the performance suite 24 of 24).
- Smoke on a fresh smoke stack with HealthyData `main` at `7befee5`: 168 of 168 steps; the GUI specs `import-model.spec.ts` and `csv.spec.ts`: 3 of 3.

## Known limitations and follow-up

- The import of a file as a new model takes a text that XML 1.1 holds and XML 1.0 does not (above); the review fixes refuse it.
- No length bound is added for texts; that is #354.

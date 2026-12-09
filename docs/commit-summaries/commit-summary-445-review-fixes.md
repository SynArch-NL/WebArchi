# Commit summary: the review fixes of the text check of whole models (#445)

## Scope

The fixes of the agent's own review of pull request #454 (issue #445), and the scope that the issue was widened to: the import of a file as a new model (an `.archimate` file and an exchange file) and the template import refuse a text that a model file cannot hold, as the import into a model does.

The review: reviewer agents per angle (correctness, security and tests, documentation and the rules of the repository), then an agent that tried to refute every finding. Six candidates; after the refutation, four findings hold (one P2, three P3) and two were refuted (the doc comment of `nextTriples`, which lists no refusals one by one; the citation of ADR-0007, which records `InvalidText` for every operation).

## The findings and what changed

- **The import of a file as a new model and the template import still stored such a text (P2).** An `.archimate` file declared as XML 1.1 with `&#1;` in a name was stored with 201 as a new model, and as a template; the template import asked only the manifest's name and description. The check moved from `nextTriples` in the app-api into the mapping of a whole model, `modelToTriples` (`packages/model-rdf/src/to-triples.ts`), which every way in of a whole model stores through: the import into a model, the CSV import, `replaceModel`, the import of a file as a new model, the template import (through `templateToTriples`), and a new model or a template made from a stored one. It throws the new `ModelRdfError` code `InvalidText`, which the importer, the template service, and the builder of the replacement answer as 400 `InvalidText` (the importer and the template service got the code, with status 400 at their routes). It also asks the paths of the images that it stores. An exchange file holding such a reference does not get there: its validation against the XSDs, which every exchange file passes before it is read, refuses it as 400 `InvalidFile` with the problem and its line; a test holds that outcome. The first commit summary called these ways in outside the issue; that item and its follow-up are corrected there.
- **The contract of `importModel` and `importCsv` did not name their 400 `InvalidText` (P3).** Their descriptions, the descriptions of `POST /api/models/import` and `POST /api/templates/import`, and ADR-0014's error table row of `importModel` name it now; the OpenAPI document and the client are regenerated.
- **The check walked every key of the client's JSON and echoed it unbounded (P3).** Decided: walk only what the mapping stores. `firstNonXmlText` (`packages/model-rdf/src/xml-text.ts`) walks the features of each object's class from the mapping's plan, the string literals and the contained objects, so a key that no feature has is neither asked nor named, and the field in the message is made of the metamodel's feature names and list indexes; the object is named by `shownArchiId`, bounded as elsewhere. Not chosen: bounding the echoed field only, which would still refuse a request for a value that no triple holds.
- **No test held that a text the stored model holds already is refused too (P3).** `apps/app-api/test/import-into-model.test.ts` stores Archisurance with U+0001 in a name, as an earlier version could, and an import into it of a file without that object, and a CSV import, both answer 400 `InvalidText` naming the object and the field and change nothing. With an exemption of stored IDs in the check, that test fails.

## Other changes

- `isXmlCharacter` and `firstNonXmlCharacter` moved to `packages/model-rdf/src/xml-text.ts` beside the walk; `apps/app-api/src/models/xml-text.ts` re-exports them, so the operations, the importer, and the template service ask the same rule.
- ADR-0014's item of issue #445 says where the check is made now and records the not-chosen check beside each way in.

## Validation

- New tests: `packages/model-rdf/test/xml-text.test.ts` (the field and the object of a name, a documentation, a property, a feature, the model's purpose; an unknown key not asked; a long ID shown bounded; an image path; every character that XML 1.0 holds taken); `apps/app-api/test/exchange-routes.test.ts` (an `.archimate` file in XML 1.1 as a new model, 400 `InvalidText`; an exchange file, 400 `InvalidFile` at its validation; nothing written); `apps/app-api/test/templates.test.ts` (such a template refused as a template and as a new model, 400 `InvalidText`); the stored-text test above.
- Mutations: without the check in `modelToTriples`, the new tests of the template, the new model, the stored text, and the earlier tests of `replaceModel`, the XML 1.1 import into a model, and the CSV import fail (6 of 64 in the five route test files); with the stored IDs exempted, the stored-text test fails.
- `pnpm check`: passed after the last change to code (375 test files, 5,463 tests, 2 skipped; the performance suite 24 of 24).
- No smoke run in this round: no stack test was made, so no HealthyData commit was used; the smoke suite runs in the pull request's CI.

## Known limitations and follow-up

- No length bound is added for texts; that is #354.

# Commit summary: iteration 17, review fixes

## Scope

The fixes of Claude's review of pull request #21 (iteration 17, exchange): 20 findings on the exchange format, CSV, the app-api, the web, and the tests. Each finding has an inline comment on the pull request with its failure scenario; each gets a reply naming this commit.

## Fixed

- **Exchange import of a model-level `specialization` property** (`packages/exchange/src/exchange/import.ts`): only concepts take a specialization; the model's property stays a property, as in Archi, where only concepts implement `IProfiles`. A validated file with such a property crashed the import before. Test: the kitchen sink with a model property `Specialization` through the exchange format.
- **The namespace order of the exchange root** (`export.ts`): `xmlns:dc` before `xmlns:xsi`, as JDOM sorts the added namespaces by prefix after the element's own (`NamespaceStack.pushStack`). The frozen fixture `test/fixtures/small-model.xml` is updated deliberately on its line 2; nothing else in it changes.
- **CSV's ANSI is UTF-8** (`packages/exchange/src/csv/export.ts`, `constants.ts`): Archi writes ANSI in Java's default charset, which is UTF-8 in Archi (`-Dfile.encoding=UTF-8` in `com.archimatetool.editor.product/archi.product`, and Java 21's default). The Windows-1252 encoder is removed. `commit-summary-iteration17-csv-io.md` recorded the old behaviour as a deviation with a wrong reason; its line is corrected, as AGENTS.md allows for a factually incorrect summary, and the deviation leaves the development plan and `THIRD_PARTY_NOTICES.md`.
- **The CSV sort trims as Java does** (`javaTrim` of `core`), so a name with a leading no-break space sorts as in Archi. Test added.
- **The CSV prefix refuses a path separator and control characters** (`ModelExportQuery`, 400 `InvalidRequest`), so the zip's entries stay in its folder (zip slip). Test: `../../evil/`, `a\b`, and `sub/`.
- **`replaceModel` checks its content** (`apps/app-api/src/models/model-import.ts`): every object names a class of the metamodel, as a restore checks (the check moved to `models/model-classes.ts`, shared with the operations), the model has its folders, a model that the checker cannot visit is `InvalidObject`, and an image path must be text without characters that XML does not allow (`UnsupportedImage`); the bytes need no known format, as the restore of `addImage` puts back what an imported model held. Test: three malformed bodies answer 400.
- **OpenAPI:** the export names the CSV zip; the thumbnail route describes what is stored (the web draws at most 512 pixels, an added file's thumbnails are taken as they are, as Archi takes them); the client is generated again.
- **A 500 of a template in `POST /api/models` is logged.**
- **The template manager** (`apps/web/src/templates/TemplateManagerDialog.tsx`): Add Template... stores the file at once, so that it shows its manifest's name and description as Archi reads them, and Cancel deletes it again; an OK that fails part of the way keeps what it applied (a delete that finds the template gone counts as done), so OK again applies only the rest. Tests: the added file's name kept and deleted on Cancel; a retry after a failed rename without a second delete.
- **Enter in the gallery** creates from the template that has the focus. Test added.
- **Cancel during an export** waits for it, as the imports do (`ExportExchangeDialog.tsx`, `ExportCsvDialog.tsx`).
- **An unreadable file** in the import into a model and the CSV import shows the failure instead of leaving the dialog busy.
- **Copy to Clipboard** in the Status Log is disabled, with a hint, outside a secure context, where the browser has no clipboard for the page.
- **Tests:** `exchange.spec.ts` compares the stored models before and after the exports; a web test checks that the chosen key view is thumbnail 1 and the others follow in their order (the thumbnails mocked as their view's ID).

## Not fixed, with the reason

- **The validator reports every error** (`validate.ts`): kept, and recorded as a deviation in its header. Archi's validator stops at the first error, so after a tolerated wildcard error it validates nothing more; refusing such a file is the safer behaviour and affects only files with an element of an unknown namespace in the metadata.
- **Templates through the model write routes:** documented in ADR-0007 instead of refused: the model routes read, edit, and delete a template's model by its ID; the web reaches templates through the template routes only, as the model list leaves them out. Refusing them would touch every operation for a case that no client reaches.
- **The 512-pixel limit is not enforced** on stored thumbnails: Archi takes a template file's thumbnails as they are, and the web draws at most 512 pixels; the OpenAPI text now says so.
- **The Playwright flow of Save As Template** still checks the numbers only; the key view is checked by the new web test, which can tell the views apart.

## Validation

- **`pnpm check`:** passed, 2203 tests and the 10 performance tests; a first run found seven lint errors in the new code, fixed before this commit.
- **Smoke and GUI suites:** passed on a clean smoke stack with HealthyData `main` `a7c0f3a`: 98 of 98 smoke steps and 103 of 103 GUI tests, the golden images among them.
- **Preview:** rolled out after the commit with `pnpm stack:preview:update`, which keeps its data.

## Known limitations and follow-up

- The comparison with Archi 5.5's command line still waits for the user's reference exports; the namespace order and the ANSI encoding found here would otherwise have shown up there.
